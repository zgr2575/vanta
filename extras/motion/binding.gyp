{
  "targets": [
    {
      "target_name": "vanta_motion",
      "sources": ["motion.cc"],
      "conditions": [
        ["OS=='win'", { "libraries": ["<(module_root_dir)/build/tracks.obj"] },
                       { "libraries": ["<(module_root_dir)/build/tracks.o"] }]
      ]
    }
  ]
}
