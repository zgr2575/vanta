{
  "variables": {
    "sdk%": "<!(node -p \"require('path').resolve(process.env.VANTA_FFMPEG_ROOT || '.').replaceAll(String.fromCharCode(92), '/')\")"
  },
  "targets": [{
    "target_name": "vanta_encoder",
    "sources": ["encoder.cc"],
    "include_dirs": ["<(sdk)/include"],
    "conditions": [
      ["OS=='win'", {
        "libraries": [
          "<(sdk)/lib/avcodec.lib", "<(sdk)/lib/avformat.lib",
          "<(sdk)/lib/avutil.lib", "<(sdk)/lib/swscale.lib"
        ],
        "copies": [{
          "destination": "<(PRODUCT_DIR)",
          "files": ["<(sdk)/bin/avformat-62.dll", "<(sdk)/bin/avcodec-62.dll", "<(sdk)/bin/avutil-60.dll",
                    "<(sdk)/bin/swresample-6.dll", "<(sdk)/bin/swscale-9.dll"]
        }],
        "msvs_settings": { "VCCLCompilerTool": { "ExceptionHandling": 1, "AdditionalOptions": ["/std:c++20"] } }
      }, {
        "cflags_cc!": ["-fno-exceptions"],
        "cflags_cc": ["-std=c++17", "-fexceptions"],
        "xcode_settings": { "CLANG_CXX_LANGUAGE_STANDARD": "c++17", "GCC_ENABLE_CPP_EXCEPTIONS": "YES" },
        "libraries": ["-L<(sdk)/lib", "-lavformat", "-lavcodec", "-lswscale", "-lavutil"]
      }]
    ]
  }]
}
