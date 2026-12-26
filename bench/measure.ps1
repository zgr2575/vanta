# Windows PowerShell 5.1+. Run from the repository root, for example
# .\bench\measure.ps1 -Program node -Arguments @('dist/src/cli.js','render','examples/swell.ts','-o','out/measure-demo.mp4') -OutputFile out/measure-demo.json
# For powershell.exe -File from a non-PowerShell caller, pass -ArgumentsJson
# with a JSON array of strings. OutputFile is relative to the caller's directory.
[CmdletBinding(DefaultParameterSetName='Array')]
param(
    [Parameter(Mandatory)][string]$Program,
    [Parameter(ParameterSetName='Array')][string[]]$Arguments = @(),
    [Parameter(Mandatory, ParameterSetName='Json')][string]$ArgumentsJson,
    [string]$WorkingDirectory = '.',
    [Parameter(Mandatory)][string]$OutputFile,
    [ValidateRange(0, 128)][int]$GpuIndex = 0
)
$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'Json') {
    if ($ArgumentsJson.TrimStart()[0] -ne '[') { throw 'Expected a JSON array of arguments.' }
    $items = ConvertFrom-Json -InputObject $ArgumentsJson
    foreach ($item in $items) {
        if ($item -isnot [string]) { throw 'Expected a JSON array of strings.' }
    }
    $Arguments = [string[]]$items
    if ($null -eq $Arguments) { $Arguments = @() }
}
$exe = (Get-Command -Name $Program -CommandType Application | Select-Object -First 1).Source
$smi = (Get-Command nvidia-smi.exe -CommandType Application | Select-Object -First 1).Source
$cwd = (Get-Item -LiteralPath $WorkingDirectory).FullName
$path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFile)
[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))

if (-not ('VantaJob' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class VantaJob {
    [StructLayout(LayoutKind.Sequential)] struct Startup {
        public int cb;
        public IntPtr reserved, desktop, title;
        public uint x, y, width, height, columns, rows, fill, flags;
        public ushort show, reservedSize;
        public IntPtr reserved2, stdin, stdout, stderr;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {
        public IntPtr process, thread;
        public uint pid, tid;
    }
    [StructLayout(LayoutKind.Sequential)] struct Accounting {
        public long user, kernel, periodUser, periodKernel;
        public uint faults, total, active, terminated;
    }
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {
        public long processTime, jobTime;
        public uint flags;
        public UIntPtr minWorkingSet, maxWorkingSet;
        public uint activeLimit;
        public UIntPtr affinity;
        public uint priority, scheduling;
        public ulong reads, writes, other, bytesRead, bytesWritten, bytesOther;
        public UIntPtr processLimit, jobLimit, peakProcess, peakJob;
    }

    const string Kernel = "kernel32.dll";
    [DllImport(Kernel, SetLastError=true)] static extern IntPtr CreateJobObjectW(IntPtr security, IntPtr name);
    [DllImport(Kernel, SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcess(
        string exe, StringBuilder command, IntPtr ps, IntPtr ts, bool inherit, uint flags,
        IntPtr env, string cwd, ref Startup startup, out ProcessInfo info);
    [DllImport(Kernel, SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport(Kernel, SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting data, int size, IntPtr length);
    [DllImport(Kernel, SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out ExtendedLimits data, int size, IntPtr length);
    [DllImport(Kernel, SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport(Kernel, SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport(Kernel, SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport(Kernel)] static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport(Kernel)] static extern bool CloseHandle(IntPtr handle);

    // Win32 accepts one command line. Escape quotes and trailing backslashes
    // according to the Windows C runtime rules, without invoking a shell.
    static void AppendArgument(StringBuilder line, string arg) {
        line.Append(" \"");
        int slashes = 0;
        foreach (char c in arg) {
            if (c == '\\') { slashes++; continue; }
            line.Append('\\', c == '"' ? 2 * slashes + 1 : slashes).Append(c);
            slashes = 0;
        }
        line.Append('\\', slashes * 2).Append('"');
    }

    public class Result {
        public DateTime start;
        public double wallSeconds, userSeconds, kernelSeconds;
        public int exitCode;
        public uint processCount;
        public ulong peakJobMemoryBytes;
    }
    static void Check(bool ok) { if (!ok) throw new Win32Exception(); }

    public static Result Run(string exe, string[] args, string cwd) {
        var command = new StringBuilder("\"").Append(exe).Append('"');
        foreach (string arg in args) AppendArgument(command, arg);
        var si = new Startup { cb = Marshal.SizeOf(typeof(Startup)) };
        var pi = new ProcessInfo();
        var job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
        Check(job != IntPtr.Zero);
        try {
            var result = new Result { start = DateTime.Now };
            var watch = Stopwatch.StartNew();
            const uint CREATE_SUSPENDED = 4;
            Check(CreateProcess(exe, command, IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED,
                IntPtr.Zero, cwd, ref si, out pi));
            try {
                Check(AssignProcessToJobObject(job, pi.process));
                Check(ResumeThread(pi.thread) != uint.MaxValue);
            } catch {
                TerminateProcess(pi.process, 1); // Never strand a suspended child.
                throw;
            }
            Check(WaitForSingleObject(pi.process, uint.MaxValue) == 0);
            // A CLI can exit while its descendants are still working.
            Accounting cpu;
            for (;;) {
                Check(QueryInformationJobObject(job, 1, out cpu, Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero));
                if (cpu.active == 0) break;
                Thread.Sleep(1);
            }
            result.wallSeconds = watch.Elapsed.TotalSeconds;
            Check(GetExitCodeProcess(pi.process, out result.exitCode));
            ExtendedLimits limits;
            Check(QueryInformationJobObject(job, 9, out limits, Marshal.SizeOf(typeof(ExtendedLimits)), IntPtr.Zero));
            result.peakJobMemoryBytes = limits.peakJob.ToUInt64();
            result.processCount = cpu.total;
            result.userSeconds = cpu.user / 1e7;
            result.kernelSeconds = cpu.kernel / 1e7;
            return result;
        } finally {
            if (pi.thread != IntPtr.Zero) CloseHandle(pi.thread);
            if (pi.process != IntPtr.Zero) CloseHandle(pi.process);
            CloseHandle(job);
        }
    }
}
'@
}

# Keep the sampler outside the job. Use the driver's timestamps because
# redirected output can arrive in batches, especially for sub-second renders.
$monitor = [Diagnostics.Process]::new()
$monitor.StartInfo.FileName = $smi
$monitor.StartInfo.Arguments = "-i $GpuIndex --query-gpu=timestamp,name,utilization.gpu,power.draw.instant --format=csv,noheader,nounits -lms 100"
$monitor.StartInfo.UseShellExecute = $false
$monitor.StartInfo.CreateNoWindow = $true
$monitor.StartInfo.RedirectStandardOutput = $true
$capture = $null
try {
    [void]$monitor.Start()
    $capture = $monitor.StandardOutput.ReadToEndAsync()
    Start-Sleep -Milliseconds 1200
    if ($monitor.HasExited) { throw "nvidia-smi failed: $($capture.Result)" }
    $run = [VantaJob]::Run($exe, $Arguments, $cwd)
    Start-Sleep -Milliseconds 1200
    if ($monitor.HasExited) { throw 'nvidia-smi exited before the sampling window ended.' }
} finally {
    try {
        if ($capture) {
            if (-not $monitor.HasExited) { $monitor.Kill() }
            $csv = $capture.GetAwaiter().GetResult()
        }
    } finally {
        $monitor.Dispose()
    }
}

$culture = [Globalization.CultureInfo]::InvariantCulture
$samples = @(foreach ($line in ($csv -split '\r?\n')) {
    $fields = $line -split ',\s*'
    if ($fields.Count -ne 4) { continue }
    $time = [datetime]::ParseExact($fields[0], 'yyyy/MM/dd HH:mm:ss.fff', $culture)
    $offset = ($time - $run.start).TotalSeconds
    $phase = if ($offset -lt 0) { 'before' } elseif ($offset -lt $run.wallSeconds) { 'during' } else { 'after' }
    $gpuName = $fields[1]
    [pscustomobject]@{
        phase = $phase
        offsetSeconds = $offset
        utilizationPercent = [double]::Parse($fields[2], $culture)
        powerWatts = [double]::Parse($fields[3], $culture)
    }
})
if (-not $samples.Count) { throw 'nvidia-smi produced no GPU samples.' }
function Get-GpuSummary($phase) {
    $rows = @($samples | Where-Object phase -eq $phase)
    $load = $rows | Measure-Object utilizationPercent -Average -Maximum
    $power = $rows | Measure-Object powerWatts -Average -Maximum
    [ordered]@{
        sampleCount = $rows.Count
        meanUtilizationPercent = $load.Average
        peakUtilizationPercent = $load.Maximum
        meanPowerWatts = $power.Average
        peakPowerWatts = $power.Maximum
    }
}
$record = [ordered]@{
    program = $exe
    arguments = $Arguments
    workingDirectory = $cwd
    startedAt = $run.start.ToString('o')
    exitCode = $run.exitCode
    wallSeconds = $run.wallSeconds
    cpuSeconds = $run.userSeconds + $run.kernelSeconds
    userSeconds = $run.userSeconds
    kernelSeconds = $run.kernelSeconds
    peakJobMemoryBytes = $run.peakJobMemoryBytes
    memoryMetric = 'Windows Job Object peak committed memory across the process tree'
    processCount = $run.processCount
    gpu = [ordered]@{
        index = $GpuIndex
        name = $gpuName
        scope = 'Whole GPU including other workloads. Driver readings can lag and repeat.'
        powerMetric = 'nvidia-smi power.draw.instant (board watts)'
        requestedIntervalMs = 100
        before = Get-GpuSummary before
        during = Get-GpuSummary during
        after = Get-GpuSummary after
        samples = $samples
    }
}
[IO.File]::WriteAllText($path, ($record | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
Write-Host "Saved $path"
exit $run.exitCode
