- **NEXT** (SETTINGS-832, #1067): a core refuses a plugin built for contract 4, which it used to load
  with its emulated games read by header only. A build that says no kind is not a manifest at any
  contract, and the reason says the contract ("built for plugin contract 4, this core speaks 5").
  `PREVIOUS_SDK_API` and `HEADER_ONLY_REFUSED_FROM` are gone, `buildPin` no longer returns
  `{ kind: 'unsaid' }`, and `PermissionContext` no longer has `readByHeader`. Every plugin pinned
  in the core is contract 5; rebuild any other for contract 5, with `kind` (and `sha1` for images)
  on every build.
  `contractProblemOfRaw(raw)` reads a raw manifest's `sdkApi` before the schema, so the player reads that sentence whatever else the manifest holds.
