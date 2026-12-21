{
  "targets": [
    {
      "target_name": "oracle_win_process_control",
      "sources": [
        "src/win_process_control.cc"
      ],
      "defines": [
        "NAPI_VERSION=8",
        "NAPI_DISABLE_CPP_EXCEPTIONS"
      ],
      "conditions": [
        [
          "OS=='win'",
          {
            "defines": [
              "UNICODE",
              "_UNICODE",
              "WIN32_LEAN_AND_MEAN",
              "NOMINMAX"
            ],
            "libraries": [
              "-luser32.lib",
              "-lkernel32.lib"
            ],
            "msvs_settings": {
              "VCCLCompilerTool": {
                "ExceptionHandling": 0,
                "AdditionalOptions": [
                  "/std:c++17",
                  "/W4"
                ]
              }
            }
          }
        ]
      ]
    }
  ]
}
