import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const usage = 'node delivery.mjs board.json final.mp4 --out <fresh dir> [--height N] [--fps N] [--poster frame] [--silent]'
const positive = n => Number.isSafeInteger(n) && n > 0

function plan(board, options) {
  const { width, height, duration, fps, sections } = board
  if (![width, height, duration].every(positive) || Math.max(width, height) > 16384 ||
      duration > 2147483647 || !Number.isFinite(fps) || fps <= 0 || fps > 240 ||
      !Array.isArray(sections) || !sections.length || sections.length > 60) {
    throw new Error('Expected a Vanta board with dimensions, duration, fps and 1 to 60 sections')
  }
  // Match outputProject's even-pixel rounding and whole frame-rate multiples.
  const h = Number(options.height ?? height)
  const rate = Number(options.fps ?? fps)
  const multiple = Math.round(rate / fps)
  const w = h === height ? width : 2 * Math.ceil(width * (h / height) / 2 - 1e-9)
  if (!positive(h) || h % 2 || w % 2 || Math.max(w, h) > 16384) throw new Error('Expected an even MP4 size up to 16384 pixels per side')
  if (!positive(multiple) || rate > 240 || Math.abs(rate - multiple * fps) > 1e-8 || duration * multiple > 2147483647) {
    throw new Error('Expected a whole multiple of the board fps up to 240')
  }
  let start = 0
  const ids = new Set()
  const frames = new Set([0, duration * multiple - 1])
  const representative = s => s.representativeFrame === undefined ? Math.floor((s.start + s.end) / 2) : s.representativeFrame
  for (const section of sections) {
    if (typeof section?.id !== 'string' || !section.id.trim() || ids.has(section.id) ||
        section.start !== start || !positive(section.end) || section.end <= start) {
      throw new Error('Give each section a unique id and cover the timeline in order from frame zero')
    }
    const frame = representative(section)
    if (!Number.isSafeInteger(frame) || frame < start || frame >= section.end) throw new Error(`Invalid representativeFrame in ${section.id}`)
    frames.add(frame * multiple)
    ids.add(section.id)
    start = section.end
  }
  if (start !== duration) throw new Error('Sections must cover the entire board duration')
  const proof = board.campaign?.proof ?? board.hook?.payoff
  const hero = proof ? sections.find(s => s.id === proof) : sections[Math.floor(sections.length / 2)]
  if (!hero) throw new Error('The proof or payoff must name a section')
  const poster = options.poster === undefined ? representative(hero) : Number(options.poster.trim() || NaN)
  if (!Number.isSafeInteger(poster) || poster < 0 || poster >= duration) throw new Error(`--poster must be a board frame from 0 to ${duration - 1}`)
  frames.add(poster * multiple)
  const cells = [...frames].sort((a, b) => a - b).map((frame, i) => ({
    cell: i + 1, frame, boardFrame: Math.floor(frame / multiple),
    section: sections.find(s => frame < s.end * multiple).id,
  }))
  return {
    expected: { width: w, height: h, fps: rate, frames: duration * multiple, seconds: duration / fps, silent: !!options.silent },
    sheet: { file: 'sheet.png', columns: Math.ceil(Math.sqrt(cells.length)), cells },
    poster: { file: 'poster.png', ...cells.find(c => c.frame === poster * multiple) },
  }
}

function run(binary, args) {
  const result = spawnSync(binary, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
  if (result.error?.code === 'ENOENT') throw new Error(`Install ${binary} on PATH for delivery checks`)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${binary} failed: ${result.stderr.trim().slice(-1200) || result.status}`)
  return result
}

function verify(report, out) {
  const { movie, expected, sheet, poster } = report
  const input = ['-protocol_whitelist', 'file', '-f', 'mov', '-i', movie]
  const { streams } = JSON.parse(run('ffprobe', ['-v', 'error', '-of', 'json', '-show_entries',
    'stream=index,codec_type,codec_name,width,height,start_time,duration,avg_frame_rate,sample_aspect_ratio,sample_rate:stream_disposition=attached_pic:stream_side_data=rotation',
    ...input]).stdout)
  const v = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = streams.find(s => s.codec_type === 'audio')
  if (!v) throw new Error('No picture stream in the MP4')
  const [num, den] = v.avg_frame_rate.split('/').map(Number)
  const video = report.video = { codec: v.codec_name, width: v.width, height: v.height, fps: num / den, seconds: Number(v.duration) }
  if (v.width !== expected.width || v.height !== expected.height ||
      (v.sample_aspect_ratio && v.sample_aspect_ratio !== '1:1') || v.side_data_list?.some(s => s.rotation)) {
    throw new Error(`Expected ${expected.width}×${expected.height} with square pixels, got ${v.width}×${v.height}. Check --height, aspect and rotation.`)
  }
  if (!Number.isFinite(video.fps) || Math.abs(video.fps - expected.fps) > 0.0001) {
    throw new Error(`Expected ${expected.fps} fps, got ${video.fps}. Match the render's --fps setting.`)
  }
  if (!a && !expected.silent) throw new Error('Missing audio. Mix the score or use --silent for an intentionally silent deliverable.')
  // Decode the entire picture once. Count the original frames on the first
  // (null) output, then sample both images from that same decoded stream.
  const select = sheet.cells.map(c => `eq(n,${c.frame})`).join('+')
  const { columns, cells } = sheet
  const tile = `tile=${columns}x${Math.ceil(cells.length / columns)}:nb_frames=${cells.length}:padding=4`
  const size = v.width < v.height ? '270:480' : '480:270'
  const grid = `select='${select}',scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2,${tile}`
  const image = (filter, name) => ['-map', `0:${v.index}`, '-vf', filter, '-frames:v', '1', '-update', '1', join(out, name)]
  const audio = a ? ['-map', `0:${a.index}`, '-af', 'astats=measure_perchannel=none:measure_overall=Peak_level+Number_of_samples'] : []
  const { stdout, stderr } = run('ffmpeg', [
    '-nostdin', '-hide_banner', '-nostats', '-n', '-xerror', '-progress', 'pipe:1', ...input,
    '-map', `0:${v.index}`, ...audio, '-fps_mode', 'passthrough', '-f', 'null', '-',
    ...image(grid, sheet.file), ...image(`select='eq(n,${poster.frame})'`, poster.file),
  ])
  video.frames = Number([...stdout.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1])
  if (video.frames !== expected.frames) throw new Error(`Expected ${expected.frames} frames, decoded ${video.frames}`)
  if (!Number.isFinite(video.seconds) || Math.abs(video.seconds - expected.seconds) > 0.5 / expected.fps) {
    throw new Error(`Expected ${expected.seconds} s of video, found ${video.seconds} s`)
  }
  for (const { file } of [sheet, poster]) {
    if (!statSync(join(out, file), { throwIfNoEntry: false })?.size) throw new Error(`Failed to extract ${file}`)
  }
  if (!a) return
  const samples = Number(/^\[Parsed_astats[^\]]+\] Number of samples:\s*(\d+)/m.exec(stderr)?.[1])
  const peakText = /^\[Parsed_astats[^\]]+\] Peak level dB:\s*(-?inf|-?[\d.]+)/m.exec(stderr)?.[1]
  const peak = peakText === '-inf' ? -Infinity : Number(peakText)
  const decoded = samples / Number(a.sample_rate)
  const seconds = Number(a.duration)
  const offset = Number(a.start_time) - Number(v.start_time)
  const silent = peak < -70
  report.audio = { codec: a.codec_name, seconds, decodedSeconds: decoded, offsetSeconds: offset, peakDbfs: peak, silent }
  if (!samples || Number.isNaN(peak) || ![decoded, seconds, offset].every(Number.isFinite)) throw new Error('Could not measure the decoded audio')
  // AAC can add padding to the last packet. Allow a packet or one frame,
  // capped at 50 ms for slow frame rates. Check both ends independently.
  const tolerance = Math.max(1024 / Number(a.sample_rate) + 0.001, Math.min(0.05, 1 / expected.fps))
  if ([offset, offset + seconds - video.seconds, decoded - video.seconds].some(delta => Math.abs(delta) > tolerance)) {
    throw new Error(`Audio timing mismatch. Offset ${offset} s, decoded ${decoded.toFixed(3)} s, video ${video.seconds} s.`)
  }
  if (silent !== expected.silent) throw new Error(silent ? 'Silent audio. Check the mix or use --silent.' : 'Expected silence but found audio signal.')
}

function main() {
  const string = { type: 'string' }
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    out: string, height: string, fps: string, poster: string, silent: { type: 'boolean' }, help: { type: 'boolean' },
  } })
  if (values.help) return console.log(usage)
  if (!values.out || positionals.length !== 2) throw new Error(usage)
  const [board, movie] = positionals.map(path => resolve(path))
  const report = { board, movie, ...plan(JSON.parse(readFileSync(board, 'utf8').replace(/^\uFEFF/, '')), values) }
  if (!statSync(movie).isFile()) throw new Error('Expected a local MP4 file')
  const out = resolve(values.out)
  mkdirSync(dirname(out), { recursive: true })
  try {
    mkdirSync(out)
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Choose a new --out directory to preserve existing files')
    throw error
  }
  const path = join(out, 'report.json')
  try {
    verify(report, out)
  } catch (error) {
    report.error = error.message
    throw error
  } finally {
    writeFileSync(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
    console.log(JSON.stringify({ report: path, ok: !report.error }))
  }
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
