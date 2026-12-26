{
  "targets": [{
    "target_name": "vanta_decoder",
    "sources": ["decoder.cc"],
    "conditions": [
      ["OS=='win'", {
        "variables": {
          "ffmpeg": "<!(node -p \"require('path').resolve(process.env.VANTA_FFMPEG_ROOT).split(require('path').sep).join('/')\")"
        },
        "include_dirs": ["<(ffmpeg)/include"],
        "libraries": [
          "<(ffmpeg)/lib/avformat.lib", "<(ffmpeg)/lib/avcodec.lib",
          "<(ffmpeg)/lib/avfilter.lib", "<(ffmpeg)/lib/avutil.lib"
        ],
        "copies": [{
          "destination": "<(PRODUCT_DIR)",
          "files": [
            "<(ffmpeg)/bin/avformat-62.dll", "<(ffmpeg)/bin/avcodec-62.dll",
            "<(ffmpeg)/bin/avfilter-11.dll", "<(ffmpeg)/bin/avutil-60.dll",
            "<(ffmpeg)/bin/swscale-9.dll", "<(ffmpeg)/bin/swresample-6.dll"
          ]
        }],
        "msvs_settings": {"VCCLCompilerTool": {"AdditionalOptions": ["/std:c++20"]}}
      }, {
        "include_dirs": ["<!@(pkg-config --cflags-only-I libavformat libavcodec libavfilter libavutil | sed 's/-I//g')"],
        "libraries": ["<!@(pkg-config --libs libavformat libavcodec libavfilter libavutil)"],
        "cflags_cc": ["-std=c++20"],
        "xcode_settings": {"CLANG_CXX_LANGUAGE_STANDARD": "c++20"}
      }]
    ]
  }]
}
