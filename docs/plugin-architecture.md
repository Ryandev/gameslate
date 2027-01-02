# Mabel plugins: a trusted core, sandboxed plugins

Status: **proposed** (2026-11-28). Builds on `docs/architecture-v3.md`: a v3 game pack becomes a
plugin that is installed at runtime instead of compiled in.

## Why

(Historical: when this was written, every game was compiled into the daemon and the web app
(`games/index.ts`, `games/node.ts`). Since 2026-12-05 every game lives in a plugin repo; see
Migration.)
Adding one means a new release of everything. Packs can't live in their own repos (for takedown
isolation, contributors, or per-family CI such as WAD tests on Freedoom), and the user can't add
a game we didn't ship.

**Goal:** a core (daemon and web app) that the user trusts, and plugins that the user does not have
to trust. A plugin from any URL must be unable to do more than its declared features need, and
never more than the core allows.

## Words

| Word | Meaning |
|---|---|
| **core** | The daemon and web app: attaching to games, memory reads, the sandbox, storage, UI. The only trusted code. |
| **plugin** | One or more game packs from one source, e.g. an idTech 1 plugin (Doom, Heretic, Hexen) or a Build plugin (Blood, Duke 3D). Code and data, installed from a manifest URL. |
| **feature** | Something a plugin offers for a game that the user can switch on or off: a schematic map, generated map assets, live position, inventory tracking, AI hints. |
| **capability** | A function the core gives the sandbox (`readMemory`, `readInput`, ...). Plugins have no other way to affect the machine. |
| **asset kind** | A typed asset the core knows how to validate, store and display: `floorplan`, `mesh`, `icon`, `actorToken`, `notes`. Defined in the sdk. |

## Trust model

- **The core is trusted.** It earns that by being open source, with minimal dependencies,
  reproducible builds, signed releases and a capability interface small enough to audit on one
  page.
- **Plugins are not trusted, including ours.** First-party plugins go through exactly the same
  manifest, sandbox and capabilities as anyone else's. They get no special privileges or code
  path.
- **Lint rules are not a security boundary.** They only bind code we write. Neither is Node's `vm`
  or permission model: Node documents the permission model as a seat belt, not protection
  against malicious code.

## The plugin manifest

A plugin is installed from a URL to its manifest. The core ships the manifests of our plugins as a
preset list, hard-coded in the app with their hashes pinned, so a fresh install offers them on
first boot. The user can remove presets and add any plugin by URL, third-party included, from day
one.

### What a plugin repo covers

**A plugin repo is the largest unit that shares code.** Name it after that unit:

- an **engine family** when the shared part is a data format: `mabelguide-idtech1` (Doom, Doom II,
  Final Doom, Heretic, Hexen, …: ~80% of the Doom pack is WAD and map handling that any of them
  reuses);
- a **port family** when the app is the shared engine: `mabelguide-shipofharkinian` (OoT and MM
  share libultraship and the decomp structures);
- an **emulator platform**: `mabelguide-gamecube`;
- or a **single game** when nothing else shares its code.

Inside, keep the three layers apart, because they generalise differently:

```
format/            data format: parsing, floorplans, meshes, route graphs, pins & links, extractor
games/<game>/      content: catalogue, thing/special tables, campaigns
ports/<port>/      live state: memory reader + offsets per verified build
```

The format layer works with the player's files whichever port they run (maps, 3D, routing even
without live state); a port layer can serve several games (dsda-doom plays Doom, Heretic and
Hexen), so game identity comes from what the process loaded (the IWAD), not the process, the same
two-level matching as emulators.

### Hosting on GitHub

Each plugin is its own repo. A plugin can cover an engine family (`mabelguide-idtech1`: Doom,
Doom II, ...), a port family (`mabelguide-shipofharkinian`: OoT and MM), an emulator
(`mabelguide-dolphin`: its games), or a single game. The manifest's `games` array covers any of
these. Releases carry the manifest and artefacts as release assets:

- **Pinned version:** `https://github.com/<owner>/mabelguide-idtech1/releases/download/v1.4.0/manifest.json`.
  Artefact URLs in that manifest point at the same release.
- **Update channel:** `…/releases/latest/download/manifest.json`. The core checks it, shows what
  changed (and any new permissions), and installs only with consent.
- **Hashes, not GitHub, are the guarantee.** A maintainer can replace a release asset, so the
  core trusts the SHA-256 in the manifest, never the URL alone.
- The daemon does the fetching, so browser CORS rules don't apply.
- The repo's GitHub Actions run the plugin's free-fixture tests (Freedoom for idTech 1) and build
  the release, so artefacts come from CI rather than a developer's machine.

```jsonc
{
  "id": "idtech1",
  "name": "Doom",
  "version": "1.4.0",
  "sdkApi": 4,                       // the core refuses plugins built for an API it doesn't speak
  "publisher": { "name": "Mabel", "key": "ed25519:…" },   // optional signature: "verified publisher"
  "artifacts": [
    { "role": "code", "url": "https://…/idtech1-1.4.0.js", "sha256": "…" },
    { "role": "data", "url": "https://…/idtech1-data-1.4.0.tar", "sha256": "…" }
  ],
  "games": [
    {
      "id": "doom",
      "title": "Doom",
      "match": { "processes": ["dsda-doom"], "buildIds": ["…"] },
      "features": [
        { "id": "map", "label": "Map", "kind": "map.schematic", "default": true, "needs": { "inputs": ["wad"] } },
        { "id": "map-assets", "label": "Generate map textures", "kind": "assets", "default": false,
          "needs": { "inputs": ["wad"], "assets": ["floorplan", "mesh"] }, "estimate": "about 40 MB, 1 minute" },
        { "id": "live", "label": "Live position", "kind": "state.position", "default": true, "needs": { "memory": true } },
        { "id": "inventory", "label": "Inventory", "kind": "state.inventory", "default": true, "needs": { "memory": true } }
      ],
      "inputs": [
        { "id": "wad", "label": "A Doom IWAD (.wad)", "accept": [".wad"], "discover": ["~/.local/share/doom/*.wad"] }
      ],
      "downloads": [                 // exact, hash-pinned files its asset code reads; fetched by the core
        { "id": "source", "url": "https://…/source.tar.gz", "sha256": "…" }
      ]
    }
  ]
}
```

Every artefact URL carries a SHA-256 hash, and the core refuses anything that doesn't match. A plugin
can't change its code without changing its manifest.

## Features, under the cog

The features a plugin declares are what the user turns on and off, in the Settings panel (the cog),
per game. It replaces today's scattered toggles (map layers, inventory, NPCs and enemies) with one
model.

- **Each feature names what it needs** (`needs`): memory reads, which inputs, which asset kinds,
  which downloads. **Permissions are granted per feature.** A feature that is off grants nothing:
  with "Generate map textures" off, the extractor never runs and never sees the WAD.
- **Turning a feature on asks for exactly what it needs**, in plain words: "Read your Doom WAD to
  draw maps. About 40 MB, 1 minute." Asset features show the size and time estimate, and offer
  **Generate now**, **Regenerate** and **Delete assets**.
- **Features degrade honestly.** A schematic map works without generated assets. If an asset
  feature is off, the map shows what it has and says assets aren't generated, per `fail-loud.md`.
- **An update that adds needs asks again.** New permissions are never granted silently.
- **Feature kinds come from a fixed list in the sdk** (`map.schematic`, `assets`,
  `state.position`, `state.inventory`, `missions`, `reference`, `ai.chips`, ...). The UI knows how
  to render each kind, so plugins never ship UI code.

## The sandbox

Plugin code is a JavaScript bundle, written in TypeScript against the sdk. It runs in QuickJS
compiled to WebAssembly (e.g. `quickjs-emscripten`), inside a worker thread.

- **No ambient authority.** The sandbox has no file system, network, process access, or
  `require`. It can only call the capabilities below. It does have JavaScript's own `Date`, to the
  millisecond (a plugin may stamp `provenance.asOf` with it); with no network to send a time on,
  a clock is no way out of the PC (security audit 2026-12-12, L4).
- **Limits.** Memory cap per instance and a time budget per call. An asset build's thread is also
  stopped if one asset runs past a wall-clock deadline (`BUILD_DEADLINE_MS`), which catches a hang
  the interpreter's budget can't see. Live calls run on the daemon's thread and rely on the budget.
- **One instance per plugin per job** (live decoding, or one extraction run). State lives only as
  long as the instance. A plugin's live code is one file, run whole as Mabel starts, so its load grows
  with every game. The change to a file for each game, opened when that game runs, is designed and not
  built: `docs/specs/plugin-games.md` (GAMECODE-01 to 24).
- **Heavy work** that is too slow in an interpreter (BSP or mesh building, pixel loops,
  decompression) can go in WebAssembly modules the plugin bundles (Rust, C, AssemblyScript),
  pinned by hash like its code. The host's V8 runs them, with no imports beyond the sandbox's
  capabilities, a memory the core caps, and the guest call's time budget ("Closing the sandbox"
  item 3).

### Capabilities

This table is the whole attack surface. Every call is logged per plugin, and the user can view the
log under the cog.

| Capability | Available to | What the core enforces |
|---|---|---|
| `readMemory(addr, len)` | Features with `needs.memory` | Only the game process the core attached to, matched by the manifest's process names and build ids. Read-only. At most 16 MB a read and 64 MB in any one second over all its sessions (`SANDBOX_LIMITS`); past the budget the plugin is switched off, even if it catches the error. The plugin never sees a process id and never calls ptrace. The command line it is handed holds each argument's last path segment only (no home folder), but a plugin reading a native process can still find argv and the environment on that process's own `[stack]`: the narrowing keeps paths out of what it is given, not out of reach. |
| `readMany(addrs, len)`, `mono.find(query)` | Live features, on a game's own process (`mono` never on a console's) | The same process as `readMemory`. `readMany`: the same read budget, at most 4,096 addresses and 16 MB, counted before the first read. `mono.find` looks a Unity game's classes and fields up by name: the query is checked by schema and bounded, one call stops at 2,000 reads or 50 ms (its own bound, not the read budget: what it reads never reaches the plugin), and it answers offsets, addresses or why not, and where this build of Unity keeps where an object stands and whether it can be seen, which the sdk's `readUnityPlaces` follows with `readMany` in the plugin (`docs/specs/unity-mono.md`). |
| `emitState(state)` | Live features | Validated against the `GameState` zod schema, bounded (`STATE_LIMITS`, each at least 4x the largest value measured from the pinned plugins on 2026-12-13): ids and labels 200 characters, actor and item lists 4,000 entries, records 4,000 keys, a flag set 8 KB, the whole poll's JSON 512 K characters. Views likewise: text 1,000 characters, 200 facts, 50 timelines of 1,000 entries, 64 K characters of JSON. Over a bound the state is dropped and logged with the field and the limit, never cut short. |
| `input.size(h)`, `input.read(h, offset, len)` | Features with `needs.inputs` | Handles exist only for inputs the manifest declares and the user picked or confirmed. Random access by range: no whole-file loads, no paths. A file is at most 4 GiB, or 64 GiB from a location that declares its `extensions` (SETTINGS-52); a read at most 64 MB, and one sandbox reads each file at most 3 times its size plus 64 MB (`ASSET_LIMITS.inputReadPasses`, SETTINGS-64): past that the asset fails and its sandbox is switched off, even if it catches the error. |
| `emitChunk(bytes)` | `buildAsset`, for large results | Write-only into the core-owned buffer for the asset being built. Counted against the asset's quota. |
| `log(msg)`, `progress(done, total)` | All | Rate-limited, length-limited, shown as text (never HTML). |
| `wasmModule(file)`: `call`, `read`, `write`, `memoryBytes` | Asset code of plugins whose manifest lists `wasm` (live code runs none: PLUGINLOAD-36) | Only modules the manifest pins by sha256, whose imports are `env.memory` and the sandbox's own capabilities (asset code: `mabel.input_read`, ranged like `input.read`, into the module's memory). Only numbers cross; byte ranges are copied and bounds-checked. Memory capped (1 GB), calls within the guest's time budget. |

There is no network capability. Downloads are declared in the manifest with their hashes, shown to
the user, fetched and checked by the core, and passed in as inputs (`downloads/<id>`, read with
`input.read` like a game file).

## Asset extraction

Plugins describe and build assets. The core does all the file handling.

```ts
interface AssetExtractor {
    /** What this plugin can build from these inputs: cheap, no heavy parsing. */
    listAssets(inputs: InputSet): AssetDescriptor[]; // [{ id: 'e1m1', kind: 'floorplan', label: 'Hangar' }, ...]
    /** Build one asset, returned as data in its kind's sdk schema (not as a file). */
    buildAsset(id: string, inputs: InputSet): AssetResult;
}
```

- **Plugins never write files.** The core picks every name and folder
  (`~/.local/share/mabel/local-assets/<plugin>/<game>/`), so there are no paths to gate.
- **Plugins return data, not file formats.**
  - A floorplan is geometry (layers, room polygons, affine), and the core writes the SVG. A plugin
    can't smuggle markup. A location's layer names its floorplan's file, which the same asset or
    another asset of the game builds: the core writes the location once that floorplan is
    written or kept this run, and fails its asset when the run ends without it (MAP-21), as it
    does a mesh whose atlas another asset builds. A drawing may carry `heights` (the ground's
    triangles and the walls, binary, with a `reach`, checked by `heightsProblem`) and mark layers
    `ground` or `walls`: an app that knows them shades the ground by its height relative to the
    player in place of those layers, one that doesn't draws them (MAP-65 to MAP-77, #291).
  - An image is raw RGBA pixels plus size, and the core encodes the WebP.
  - A mesh is vertex and atlas data in the GS3D layout (version 1, a vertex list; version 2, each
    distinct vertex once and an index block: `indexMesh` in the sdk makes one from the other),
    checked by the core.
  - Notes are the text of one JSON object, written as `notes/<id>.json` for a pack's
    `localSource` to read (OoT's check notes). Text, not an object, so the order of number-like
    keys survives. A pack reads notes by name, so a complete run deletes the notes no current
    asset built or kept.
  - Labels are mission titles read from the player's files (`{ kind: 'labels', id, missions:
    { <missionId>: <title> } }`), written as `labels/<id>.json`. The daemon merges a game's labels
    files and puts them over the catalogue's committed titles, both in `/api/packs/<id>` and in the
    context the pack's `describeState` gets (`context.missionTitle(id)`), so the app and the AI
    agree. No labels yet keeps the committed titles. A broken file, two files labelling one
    mission, or labels for a mission the pack doesn't have (a plugin update renamed it) are never
    applied: the pack is served with its committed titles and a `missionLabelsProblem` naming the
    file and asking for a rebuild, which the app shows as a banner, and the daemon logs it under
    `[labels]`. Like notes, a complete run deletes the labels no current asset built or kept
    (`packages/sdk/src/mission-labels.ts`, `packages/daemon/src/pack/mission-labels.ts`). A core from
    before sdk 0.3.31 doesn't know the kind and refuses the whole asset's result, so a plugin
    returns labels from an asset of their own. (Letting an old core skip kinds it doesn't know
    would need the core to declare its kinds to the guest, a new protocol field, and the guest to
    drop the rest with a note; only cores from then on would benefit.)
- **The core validates each result** against its kind's schema and quota before storing it.
- **One asset is one unit of work:**
  - The UI shows progress ("37 of 120 floorplans") and Cancel stops between assets.
  - A crashed run resumes where it stopped.
  - A malformed map fails on its own and the run carries on.
- **Incremental.** *Done (2026-11-29).* Each built asset is stamped with a key over the plugin's
  asset code, the game, the input pick, every input file's name and sha256, and the core's output
  layout version (`packages/daemon/src/assets/stamps.ts`, kept as `.extract-stamps.json` beside
  the outputs). A rerun skips stamped assets ("Up to date" in the cog), retries failures and
  finishes a cancelled run. The core can't see which inputs one asset reads, so any changed file
  rebuilds every asset; finer keys need the plugin to declare per-asset inputs. Inputs over
  256 MiB are known by size, modification time, inode and change time instead of their hash.
  Each stamp also records the asset's index entries (2026-11-30). A complete run lists exactly the
  plugin's current assets: a skipped one is listed from its stamp, and a renamed or dropped one
  leaves the index. A failed rebuild keeps its last good build listed.
- **Parallel.** *Done (2026-11-29).* Stale assets are built across up to 4 builder threads, each
  with its own sandbox and a 10-minute budget per asset. One writer and one stamps file stay on
  the job's thread. A builder thread that dies leaves the queue, and if all of them die the rest
  fail instead of waiting. The cog names the assets in progress.
  Threads finish in any order, so an asset whose mesh links to an atlas another asset builds is
  held, built, until that atlas is written (2026-12-06: Freedoom 2's first build lost two maps
  to the race). Only an atlas this run wrote, or one an up-to-date asset keeps, counts: one merely
  left on disk may belong to an asset that is rebuilding or failing. If the atlas never comes
  (its asset failed or isn't listed, or the run was cancelled), the held asset fails, keeping its
  last good build listed, and the next run rebuilds it.
  Any failed asset fails the run: `extract-assets` exits 1 and the cog says Failed.
  Such a run drops nothing an earlier one built, listed or not; the next clean one does (ASSETS-78).
- **On demand, optionally.** The core can build an asset the first time the UI needs it, so
  extraction is a convenience rather than a required step.
- **The instance lives for the whole run.** A plugin can parse an archive directory once in
  `listAssets` and reuse it in every `buildAsset`.
- **The same calls run in CI.** Each plugin repo's GitHub Actions feeds in its free fixtures
  (Freedoom for idTech 1) and compares outputs with golden files. Commercial data and memory
  offsets still need a real PC.

## The UI and theming

**Plugin code only decodes.** Code runs in the sandbox only where nothing else will do: reading
game memory into `GameState`, and building assets. Everything else a plugin contributes is data,
validated against a schema by the core:

- **Catalogue data files:** items, missions, collectibles, pins, reference, AI chips.
- **Derived views as declarative data where possible.** A status strip is a template over
  counters ("{counter:clockTime}", progress = counter ÷ max); a timeline is entries with `when`
  conditions. Today's `statusStrip` / `timelines` / `describeState` functions move to this, or
  are emitted by the decoder as part of the state.
- **A theme in the manifest** (below).

**The UI is the core's.** Every game gets the same panels and options MM and OoT have today (map
with its options, inventory, missions, reference, AI chat, status strip); a game's features decide
which appear. A plugin can't design screens, add widgets or ship components. New widget kinds are
core releases.

**Decided (the maintainer, 2026-12-12): a plugin's build never drops information to shorten a
name; shortening for display happens in the UI.** A floor keeps its whole name in the plugin's
data ("Wine Cellar - East Wing"), and the map's floor buttons drop the part the place caption
already shows (MAP-15, `packages/web/src/map/floor-names.ts`). Once places can be ordered levels with
their own names (#18), the UI names a floor from those; the prefix stripping stays as the
fallback for data that has none.

**Theming: a little, so the app feels like an extension of the game.** Each game in the manifest
may carry a `theme`:

```jsonc
"theme": {
  "palette": { "accent": "#3b7d4f", "panel": "#f1efe4", "ink": "#1f241c" },   // a fixed set of token names
  "dark": { "accent": "#6fbf86", "panel": "#161a14", "ink": "#e8eee4" },
  "font": "serif-classic",                         // one of the fonts the core bundles
  "background": { "url": "https://…/parchment.webp", "sha256": "…" },
  "titleArt": { "url": "https://…/title.webp", "sha256": "…" },
  "labels": { "missions": "Quest Log", "reference": "Bombers' Notebook" },
  "map": { "floor": "#e4dccb", "wall": "#4a4336", "pin": "#3b7d4f" }
}
```

How the core keeps this safe:

- **Typed values only, never raw CSS.** Colours are parsed as colours, names come from a fixed
  token list, and labels are plain text. Free-form CSS could load URLs or hide UI, so it isn't
  accepted.
- **Contrast is enforced.** A palette whose text would be unreadable is rejected or corrected.
- **Images are fetched once, at install, by the core.** Each is checked against its hash, decoded
  and re-encoded by the core (stripping anything but pixels), size-limited, and served from the
  core. The browser never loads a plugin URL, so a URL can't change content later or track users.
- **Fonts come from a set the core bundles.** Font files are a historically risky parser surface,
  and a short curated list covers the look most games need.
- **The user can always switch to the generic look** under the cog, per game.
- **Licensing:** game logos, fonts and title art are copyrighted. A plugin repo may only carry
  original or licensed art; game art comes from local extraction, like other game data.

## Game state: declared, not assumed

The core assumes no fields. A game's state is open-ended keys and values, and the plugin declares
them in its manifest: each key's type (`number`, `string`, `boolean`, `vec3`, `list`, `bitset`) and,
for display, its label, icon and maximum. The core validates every emitted state against that
declaration.

Core features that need a particular value find it through **roles** the plugin assigns, never
through fixed field names:

```jsonc
"state": {
  "keys": { "scene": "string", "player.pos": "vec3", "player.heading": "number", "rupees": "number" },
  "roles": { "location": "scene", "position": "player.pos", "heading": "player.heading" }
}
```

The map feature needs the `location` and `position` roles; without them the game simply has no
live marker. Today's typed `GameState` fields (`position`, `locationId`, `inventory`, `phase`)
become roles in the migration.

### The path there (decided 2026-11-29, for review)

An audit of where the core still assumes one game's state found three things: the deprecated
`stats` bag (the web reads `health`, `magic`, `smallKeys`, `chestFlags`, `gsFlags*` from it), the
`variant` field (an enum of Zelda's `vanilla` / `master_quest` / `randomizer`, and hint and
objective logic checking for `'randomizer'`), and two Zelda-only pin fields (`chestFlag`,
`gsFlag`) the web decodes from `stats`. The typed fields (`locationId`, `position`, `inventory`,
`equipped`, `objectives`, `enemies`, `npcs`, `counters`, `flagSets`, `flags`) are already
game-agnostic and are the core's vocabulary: they stay typed rather than becoming roles, until a
game doesn't fit them.

1. **Roles on counters, declared variants** (contract 3, additive). *Done (2026-11-29, sdk
   0.3.5).* A counter may carry a `role` (`health`, `magic`, `armor`, `keys`) and a `format`
   (`percent`: the value as a share of `max`, or of 1 when there's no max). A catalogue declares
   its `variants` (`{ id, label, shuffled? }`), and `variant` in the state is a free string.
   `variantShuffling(state, catalogue)` is `shuffled`, `plain` or `unknown` (the pack hasn't
   loaded, or doesn't declare that variant): curated hints are withheld unless it's `plain`, and
   only `shuffled` stops held items completing objectives or tells the AI items are shuffled.
   When a pack declares variants, `checkCatalogue` refuses a `{ variant }` condition naming one it
   doesn't declare, and each pack's tests check its decoder only emits declared ones. The AI
   prompt and chips read health, magic and keys only through roles (`counterByRole`). Left over
   then and since done: the Inventory panel's key and collectible row (`counterRow`, sdk 0.3.36),
   mabelguide-idtech1's `role: 'health'`, and the Zelda pin fields (step 2). **Decided (the
   maintainer, 2026-12-12): no randomizer support in the shipofharkinian plugin**, so its
   `randomizer` variant and the checks on it (`zelda/chests.ts`) go rather than move to
   `shuffled`.
2. **Contract 4** (sdk 0.4.0, `sdkApi` 4; the maintainer, 2026-12-08: "get these improvements
   in"). `stats` goes; the Zelda pin fields become ordinary pin rules and the SoH check-notes are
   keyed by pin id. What changes:
   - **State.** `GameState.stats` is gone, and `{ counter }` no longer falls back to it. A
     plugin's `wrapperMayOmitStats` becomes `wrapperMayOmit: { counters?, flagSets?,
     flagSetPrefixes? }`: the counter and flag-set ids (or, for sets named per scene like MM's
     `chests:<scene>`, id prefixes) an older launch wrapper may not send, which the daemon fills
     from its own read.
   - **Pins.** `chestFlag` / `gsFlag` leave `LandmarkSchema`. A pin is tracked by `collectedBy`
     (or `requiresObjective`, or a pack pin rule), so the web and `isTrackedPin` decode nothing.
     OoT's chest pins read `chests` (scene*4 + flag>>3, the decoder's every-scene words with the
     live scene merged), its Gold Skulltula pins `gs`; MM, which reads only the current scene's
     chest word, streams it as `chests:<scene>` so a chest pin elsewhere is unknown, not read
     against the wrong scene (today's `stats.chestFlags` was).
   - **Check notes** (the file a catalogue names as `pinNotes: { file }`, until now guessed as
     the first collectible set's `localSource`; SoH's `notes/check-notes.json`) are
     `{ locations: { <locationId>: { <pinId>: { name, needs? } } } }`, and `name` is the whole
     title (the web no longer prefixes "Gold Skulltula ·"). SoH's map pins for chests and
     tokens get ids the notes builder can name (`chest_<flag>`, `gs_<index>_<mask>`). A file
     in the older shape is reported to the player to rebuild, like the maps.
   - **Built maps.** Nothing else a built manifest says changed meaning, so it stays schema
     version 1 and maps built before contract 4 still show (Doom's, Perfect Dark's): only one
     whose pins still carry `chestFlag` or `gsFlag` (SoH's and 2S2H's) is reported as built by
     an older plugin, to rebuild in the cog (`usesRetiredPinFields`), instead of its chests
     silently showing as unread. The rebuild itself needs no layout bump: an asset's stamp key
     covers the plugin's asset code, so the new release's maps build afresh.

   **Sequence**, so that no deployed core meets a plugin it can't read (the daemon loads only the
   releases `plugins.lock.json` pins, and refuses another `sdkApi`):
   1. The core's `contract4` branch: sdk 0.4.0 and the daemon and web on contract 4, checked
      offline against plugin builds made from the plugin branches (`MABEL_LOCAL_PLUGINS`).
      `main` and the deployed core stay on contract 3 meanwhile.
   2. Publish `@mabelguide/sdk` 0.4.0 from that branch.
   3. Each plugin repo (`n64`, `idtech1`, `perfectdark`, `timesplitters2`, `shipofharkinian`) on
      its `contract4` branch: `@mabelguide/sdk` ^0.4.0, `sdkApi` 4, no `stats`; then a release
      each. Only shipofharkinian changes behaviour (the pins, notes and flag sets above;
      perfectdark and timesplitters2 drop their `stats` copies of counters they already send).
      Until step 4 lands, those releases aren't pinned anywhere, so a contract-3 core never
      sees them; plugin fixes meanwhile go out from the branches.
   4. The core pins the five releases in `plugins.lock.json`, `yarn verify`, merges `contract4`
      to `main` and deploys. A launch wrapper still running contract-3 plugin code sends
      `counters` and `flagSets` already, so a game needn't be relaunched; the Zeldas' built maps
      show the rebuild notice until the player rebuilds.
3. **Open keys** as described above, if and when a game needs state the typed vocabulary can't
   hold.

## Platforms: native processes and emulated consoles

A game's memory layout belongs to the game, not to whatever runs it. A GameCube game uses the same
console addresses (main RAM at `0x80000000`, big-endian) in any emulator. So:

- **A plugin can target a console library** (`mabelguide-gamecube`) and read console addresses.
  Games are identified by what's in emulated memory (disc id and revision, e.g. `GALE01`), not by a
  process build id.
- **The core's platform shims map console addresses to the emulator's memory.** A shim knows how
  one emulator build lays out the console's RAM in its own process, finds it, and translates
  `readMemory` calls. Shims touch processes, so they're core code, trusted and reviewed. Adding an
  emulator is a core change; adding a game for an existing console isn't.
- **Native games** (ports such as SoH or dsda-doom) keep matching by process and build id.
- **Closed-source games: signature scans** (issue #14, sdk 0.3.6). `memory.scan({ pattern,
  offset, kind })` finds where a game keeps something by a byte pattern in its own executable
  (`48 8B 05 ?? ?? ?? ??`, then `rip32` / `abs32` / `abs64` / `match`), so a plugin survives
  patches and store versions instead of hard-coding addresses. The core validates the signature,
  scans only the executable's mapped image (size-capped), requires exactly one match, and caches
  the answer for the session. The plugin still never sees a pid or path. Optional on the
  contract: absent on older cores and for emulators.
- **N64, first shim** (`packages/sources/src/platforms/n64/`, 2026-11-29): RDRAM is found by the game's
  own code (ROM 0x1000, which the boot code copies to the header's entry point) stored as
  little-endian 32-bit words, so no emulator-specific offsets; it refuses to choose if the code
  shows up twice. The game is named by its ROM header (`CZLE.2` = OoT US 1.2), read from the ROM
  the emulator was started with. Checked live in Gopher64 with OoT US 1.2 (a 2 s scan; the
  documented boot globals `osTvType` and `osMemSize` read NTSC and 8 MB). Wired into both attach
  paths: the shipofharkinian plugin reads OoT US 1.2 (`CZLE.2`) and MM US (`NZSE.0`) with
  offsets from decompilations built byte-identical to those ROMs, sharing the ports' packs.
- **PSX, second shim** (`packages/sources/src/platforms/psx/`: `psx-disc.ts`, `psx.ts`,
  `psx-process.ts`, 2026-12-11): the game is named by its disc, read from the `.cue`, `.m3u`, `.bin`, `.img` or
  `.iso` the emulator was started with: `SYSTEM.CNF`'s boot executable gives the build id
  `<SERIAL>.<exe-crc32>` (`SLUS-01041.a1b2c3d4`), the CRC over the whole PS-X EXE so revisions
  sharing a serial differ. The 2 MB RAM is found by the boot EXE's own code (at its load address,
  then 4 KB further in), little-endian as the R3000A stores it; cached copies of the EXE file are
  rejected. Emulators that map RAM's four hardware mirrors `rw-s` from one `memfd` (Beetle PSX,
  PCSX-ReARMed) are collapsed by the mapping's `dev:inode` and file offset into one RAM; two
  private copies are told apart by which one changes. A plugin's `ramAnchor` keeps the sdk's
  `N64RamAnchor` shape, but for PSX its `romOffset` is an offset into the boot PS-X EXE file, and
  its address must lie in the 2 MB RAM. An `.m3u` is identified by its first entry only, so a
  multi-disc game keeps disc 1's build id after a disc swap. ChimeraOS's PS1 launcher runs
  through `deploy/ps1-mabel`.
- **Layout** (`docs/platforms.md`, 2026-12-11): each console is a folder under
  `packages/sources/src/platforms/` (`n64/`, `psx/`) behind the `Platform` interface
  (`platforms/platform.ts`, with the `PLATFORMS` list the daemon loops over); what more than one
  uses (the background RAM search, the live-copy picker, the `rw-s` alias collapse) sits in
  `platforms/common/`. `platform-contract.test.ts` holds every platform to the same checks, and
  ESLint keeps one platform from importing another's folder.

## Launching and memory access

ChimeraOS only lets a parent process read a game's memory, and since 2026-12-05 Mabel reads
only games launched through `mabel run --` anyway ("Closing the sandbox" item 4): adding the
wrapper to a game's launch options is the player's consent to read it. The wrapper reads its own
descendants and streams their state over the daemon's socket; the daemon reads a game itself
only when it descends from a wrapper connected now (`attach/launch-descent.ts`), to fill stats an older
wrapper leaves out. A game it would read but that runs outside a wrapper is shown as "Launch
<game> through Mabel to read it", with the Steam launch option. Plugins declare how their
games launch, so the core can set up the wrapper from the UI. A signed kernel-space reader was
considered and dropped (2026-11-28); so was `CAP_SYS_PTRACE` on the daemon, which would read
games the player never launched through Mabel.

**Decided (the maintainer, 2026-12-26): on Windows, Mabel may read the PC games on the core's
own list, once the player has said yes to that game.** There is no launcher on Windows, so the
wrapper rule above is Linux's: on Windows the list and the question stand in for it. The list is
the core's alone (plugins added by URL are left out), it names one build of one program with its
file's hash and the reviewed plugin code, and a plugin's manifest never adds to it. The first game
is Ship of Harkinian. The design is `docs/specs/windows-games.md` (WINGAME-01 to 20).

**Decided (the maintainer, 2026-12-12): Mabel never modifies, patches or re-signs a game to
read it.** Why: on macOS a launcher can't read a signed game it starts, and re-signing a copy with
`get-task-allow` was proposed (#22); "I wouldn't install an app that did this". On a system that
won't let Mabel read a game as it stands, the game is read through a channel it or its
emulator offers (RetroArch's command interface, #20, or a port's own state output), or not at all.

**Decided (the maintainer, 2026-12-18): Mabel supports Linux and Windows only; macOS is
ruled out.** No macOS build, installer, reader or startup fix is planned (#22 and #41 closed).
Why: a Mac can't read a game as it stands (above), and the route left (RetroArch's network
commands, #20) brings an unauthenticated port and a setup step for too few players.

Why a launcher doesn't help: being a game's parent gives no access on macOS. `task_for_pid` ignores
parentage and wants root, the debugger entitlement on the reader, or `get-task-allow` on the
target, and a hardened-runtime (notarized) game refuses even an entitled caller. Parentage still
finds the game (the PID from the spawn, children from `proc_listchildpids`), which is the smaller
half. The routes round the access were a re-signed copy (ruled out above) and the game handing over
its own task port (`DYLD_INSERT_LIBRARIES` is stripped from hardened apps, so it reaches only
self-built or ad-hoc-signed binaries).

## Tooling for plugin authors

- **Decided (the maintainer, 2026-12-12): the plugin template stays in the core**, in
  `packages/sdk/template`, scaffolded by `mabel-plugin init`; no separate template repo. Why:
  the template is part of the sdk: `template.test.ts` scaffolds it and builds it against the
  sdk's own source in the same commit, and several template files must stay byte-identical to
  core files (`check-and-commit`, `spec-trace`, the tracked-documents test), held by tests. A
  repo of its own would pin a published sdk, so an sdk change the template needs would ship in
  two steps, and those copies would need a cross-repo drift check. Existing plugin repos receive
  template changes by the sync (`yarn plugins:claude`), not by a template repo.
- **Local development:** the core loads a plugin from a folder and reloads it on change.
- **Done (sdk 0.3.4–0.3.7):** `mabel-plugin init` scaffolds a repository (example plugin,
  sandbox test with the pack contract check, CI) and puts two agent skills in `.claude/skills/`:
  `build-mabel-plugin` (state source, scaffold, memory addresses, tests, release) and
  `verify-mabel-plugin`. `mabel-plugin validate <builtDir>` runs the core's own checks,
  then, from sdk 0.3.28, the author's: registry pins in a category their pack's
  `catalogue.pinCategories` doesn't declare. The loader doesn't refuse those (the pins draw, just
  without a toggle), and an extraction writes such pins but reports each category
  (`extract-assets` exits 1 for pins the current asset code built, the daemon logs it), so the
  author hears and the player's map stands.
  `mabel-plugin verify <verify.json>` runs an emulator from a save state, then checks a local
  daemon's state and the emulator's own memory reads (RetroArch `READ_CORE_RAM`) against the
  file. RetroAchievements code notes are leads for N64 addresses (`docs/retroachievements-n64.md`).
- **`mabel plugin validate <folder|url>`:** checks the manifest against its schema, artefact
  hashes and the `sdkApi`; loads the bundle in the sandbox; checks features against the functions
  the bundle exports; validates fixture states against the declared keys; checks theme values,
  contrast and images; and runs the plugin's fixture tests. The core runs the same checks at
  install, and the CI template runs them on every release.

## Versions

- **`sdkApi`** is the contract version. A mismatch is refused: the plugin can't work. Contract 4
  loaded beside 5 from 2026-12-13, its emulated games read by header only; it is refused since
  2026-12-29 (SETTINGS-832, #1067): a build that says no kind has a permission key its name
  alone, which a contract-5 name can imitate.
- **`minSdk`** (optional, sdk 0.14.0, #19) is the oldest core sdk whose features the plugin uses,
  set by its author only for a feature added in that version, never below 0.14.0 (the schema refuses it). A core refuses a plugin whose
  `minSdk` is newer than its own sdk, at install and at every load, and the cog says to update
  Mabel. The builder never stamps it. Cores older than 0.14.0 can't check it, and refuse the
  key itself (the manifest schema is strict).
- **`testedWith`** lists the core versions the plugin was tested against. Outside that range the
  core still installs and runs it, with a warning that it may not work ("not tested with this
  version" in Settings → Plugins, shown only where the player can update Mabel to a listed
  newer core: SETTINGS-150). **Decided (the maintainer, 2026-12-19): exact versions**, so
  a 2.4.2 entry doesn't cover 2.4.3. A plugin a tester build pins lists that build's version
  before the build is released. Why it came up: in the 2.4.2 tester build every plugin listed
  only 2.3.0, so Settings marked them all.
- There is no going back a version (the maintainer, 2026-12-25, #547): an update keeps the
  working version only until the new one has loaded, and a new version that fails its checks or
  doesn't load is dropped and the working one kept (PLUGINS-09). A plugin that fails to load never
  stops the core starting.

## Threat model

| Threat | Mitigation |
|---|---|
| Plugin reads or writes files, uses the network, starts processes | No such capabilities exist in the sandbox. |
| Plugin reads another process's memory | Memory is read only from processes descended from a `mabel run` launch wrapper connected to the daemon (parent links in `/proc/<pid>/stat`, the wrapper pinned by its start time), so a plugin can't reach a program the player didn't launch through Mabel. Within that, only builds the manifest lists (each a permission naming the executable or ROM) are matched, every game a plugin reads must list them, and a game image must also match its listed sha1 ("Closing the sandbox" item 4). Through RetroArch's network commands (`docs/specs/netcmd.md`) no process is opened: the daemon reads only when the player names a disc, only from `127.0.0.1`, only the emulated console's RAM (each read bounded to it), and only once the disc's pin matches and its code is in that RAM, so a plugin reaches whichever RetroArch holds the port on this machine, but nothing of RetroArch beyond the console. |
| Asset code reads the player's files through a folder it is offered | Only game folders may be offered (Steam's `steamapps/common/<game>`, ChimeraOS content, `~/Games`, `~/ROMs`, `~/roms`, `~/Emulation`, `~/retrodeck`, and Ship of Harkinian's `~/.local/share/soh` alone since 2026-12-24, #341, SETTINGS-142), never the home folder, Steam's settings, keys, keyrings, browser profiles, Mabel's own folders or a Wine prefix's users and Steam folders; checked on the real path (links and `..` followed) at install, every load and each map build, and a folder's files open with `O_NOFOLLOW` (SETTINGS-40..43; `docs/architecture.md`, decided 2026-12-12). On Windows the player's Documents, Desktop, Downloads, Pictures, Music and Videos are refused where Windows says they are (moved, or backed up to OneDrive), asked of Windows' own PowerShell, and no folder is offered until it has answered; Steam is refused wherever the registry or its own files say it is (FILES-17..21). Within a folder, asset code gets only the files its manifest declares, which the player is shown and accepts before any build reads them (`docs/specs/plugin-files.md`, FILES-01..16). **Widened on purpose (2026-12-23, #310, `docs/specs/game-folder.md`, GAMEDIR-01..18):** the folder a running game's program lives in (or, for an AppImage, the folder holding the AppImage, or the folder the program's own environment holds under the variable name the plugin declares) may be offered too, but only when it comes from the PC's own process table (never plugin or request text), resolves (links and `..` followed) to a place its own rule allows (`judgeRunningFolder`: a place games are kept, never the home folder, a drive or filesystem root, a system folder, Documents/Downloads/Desktop and the like, a hidden folder in the home folder, a never-readable place, Mabel's own folders or a parent of any of them), holds a file the plugin names (never `*`), is shown to the player, and is remembered only after they agree, for that plugin and game; it is judged again at each listing and build, with every subfolder a pattern reaches judged as the folder itself is. The one text a plugin supplies there, the variable's name, may never be `HOME`, `USER`, `PATH`, `XDG_*`, `TMP*` or a name saying it holds a secret (the manifest schema refuses it, GAMEDIR-14). |
| Plugin writes outside its folder, or drops executable or hostile files | Plugins don't write. The core names, type-checks and quota-limits every output. SVGs are generated by the core. |
| Tampered download or update | Every artefact is pinned by SHA-256 in the manifest. Optional publisher signatures. New permissions need fresh consent. |
| Plugin hangs or exhausts memory | Per-call budgets and memory caps. Asset builds also have a wall-clock deadline per asset (the sandbox's budget plus a margin): past it the builder thread is stopped, which also catches a hang outside the interpreter. A WebAssembly module's memory is created by the core with a maximum (a module defining its own memory is refused), and each call runs under a `vm` watchdog that stops V8 mid-loop at the guest's deadline, then switches the sandbox off. |
| Plugin WebAssembly reaches the host (WASI, Node, imported JS) | A module may import only `env.memory` and the sandbox's capabilities, from one of the names in `WASM_HOST_MODULES` (`packages/sdk/src/host/wasm-core.ts`), never two, checked with `WebAssembly.Module.imports` at load and again at instantiation. Exports are called by name with numbers only, and a non-number result (a function reference) is refused, so no host object reaches the guest. |
| Hostile text (script in labels, prompt injection) | Text is rendered as text. In the system prompt, pack, registry, state and note text sits in `<game_data>` sections, JSON-encoded with `<`, `>` and `&` escaped so no string can close one, after a fixed instruction that their text is game data, never instructions; the reply's action rules stay outside them (`packages/web/src/prompt/prompt-data.ts`, CHAT-09). A question Mabel writes for the player (a chip, a list entry's Ask, a follow-up, Ask AI on a pin) goes as its own `<game_data>` section after a fixed core sentence, never as the player's words; the chat shows it as tapped, and history re-sends it the same way (`userTurnText`, CHAT-10). |
| Sandbox escape (a QuickJS or V8 bug, now including V8's WebAssembly compiler for plugin modules) | Pinned, updated engine versions. Defence in depth: the worker could also run in a separate OS-sandboxed process (bubblewrap or Landlock on Linux). |

**Residual risks to state plainly in the UI:**

- **Game memory can hold sensitive data** (a game process might hold Steam session data). A plugin
  with memory access could copy what it reads into state strings, which reach the web app and,
  with AI enabled, the LLM provider. Bounded strings and no network keep this small, but not zero.
- **On Windows the daemon has no systemd hardening** (`ProtectHome`, `InaccessiblePaths`, the
  system-call filter): a sandbox escape there has the player's files and network. Accepted for
  the first tester (#21); a Windows sandbox for the daemon is later work. There the folder rule
  (`docs/specs/windows.md`, WINDOWS-01..09: Windows' own resolution, case folded, a Windows
  never-readable list) and the declared files (FILES-01..21) are the only boundary for asset
  code.
- **The files a plugin declares are handed over as declared** (`docs/specs/plugin-files.md`,
  #38; decided 2026-12-17: general rules, the fix is visibility). What remains:
  - a plugin declaring broad patterns gets what they match: `*` in a folder holding a portable
    emulator's settings (`retroarch.cfg` with a RetroAchievements token) hands that file over.
    The player sees "every file" for that folder, listed first, before any build reads it;
  - an emulator's memory holds the same tokens its settings file does, and a plugin reading a
    live game's memory isn't bounded by any of this (the memory line above);
  - a hard link the player makes into a game folder is a plain file there (SETTINGS-52);
  - on Windows, a file hidden by its attribute rather than by a name starting with `.` is
    handed over when a pattern matches it;
  - Linux's moved folders (XDG's `user-dirs.dirs`: a Documents moved under `~/Games`) aren't on
    the never-readable list (#38's D4, not decided);
  - a program running as the player can edit the registry and move folders, so Windows' answer
    (FILES-18) is only as good as the player's account; the defaults stay listed, so it can add
    places and never take one away;
  - a managed laptop that blocks PowerShell (Constrained Language Mode, AppLocker) builds no
    maps there: the lookup fails closed and the cog says why (FILES-19);
  - a Steam install is recognised by its files only in a folder that would be read (FILES-21),
    and only by `config/loginusers.vdf`, `config/config.vdf`, or Steam's program beside a
    `config` folder: a copy holding only `userdata` isn't recognised;
  - a plugin that still declares only `subfolders` and `extensions` is read as the patterns they
    mean (FILES-12): every file in its folders when it names no types, every file of a type
    when it does (a port's `*.json` takes its settings file whole). Moving each plugin repo to
    the narrowest `files` list is follow-up work, listed in `plugin-files.md`'s "Not in this
    spec".
- **RetroArch's command port**, which the netcmd route needs on, listens on every network in
  RetroArch 1.22.2 with no authentication (`docs/adversarial-review.md` M11). Windows no longer
  uses the route (WINMEM-12), and macOS, where it was the planned way in, is ruled out
  (2026-12-18).
- **A problem report can carry a few chosen bits** (`docs/specs/reports.md`, #27, #37). A report
  holds only core-made fields, but a plugin chooses how it fails: its kind, its game among its
  manifest's, the hook it trips, an invalid state's shape and the line it throws from, under 40
  bits a record, at most 3 records per plugin per core version, plus a few bits through page
  errors its state provokes and, for a plugin that updates itself, which release failed. Each report is shown in full and sent only by the tester's tap.
- **The core's validators and capabilities are now the security boundary.** Bugs there matter, so
  they need tests and review like any other boundary code.

## Closing the sandbox (plan, 2026-12-05)

Two places didn't match the design above. First, a plugin's `extract.mjs` (`afterAssets`) ran
as plain Node, outside the sandbox. Only Ship of Harkinian had one: it downloaded SoH's source to
build `check-notes.json`, which gives OoT's chest and Gold Skulltula pins their names and "Needs:"
line (closed by items 1 and 2). Second, the threat model's "the plugin never chooses a process" wasn't true: a plugin's
`supportedBuildIds` chose which process is read, while the permission only named the game
(closed by item 4). This
plan closes both, then adds what later games will need. Every item is declared in the manifest,
shown as a permission, and asks for consent again when it changes.

1. **URL installs can't run code outside the sandbox.** *Done (2026-12-05).* A plugin added by
   URL that had an `extract` module was refused; item 2 then removed `extract` altogether.
2. **Fixed downloads.** *Done (2026-12-05, sdk 0.3.19).* A game in the manifest lists
   `downloads: [{ id, url, sha256 }]`: exact https URLs, no
   prefixes or templates, so a plugin can't put data in a query string. The core fetches them
   (GET only, each redirect re-checked, no loopback, link-local or private addresses, size cap),
   checks the hash, caches them, and hands them to the asset builder as inputs, like a game file.
   Each URL is a permission ("downloads codeload.github.com/HarbourMasters/Shipwright"). SoH's
   check-notes step then moves into its sandboxed `assets.js`, and `extract` is removed from the
   contract for every plugin. Check first that SoH's tarball fits the sandbox's limits; if not, the
   core unpacks it and passes only the files the plugin names. The README then lists this download
   among the daemon's network calls.
   As built: `extract` is out of the manifest schema, which is strict, so a manifest naming one
   fails it, and `mabel-plugin build` refuses an `extract.ts`. **A bundled preset gets no
   exemption:** presets go through the same schema and loader. The core fetches a game's
   downloads only when an asset job for that game starts (`packages/daemon/src/assets/downloads.ts`:
   at most 64 MB, the redirect checks of plugin installs, the sha256 checked, cached under
   `~/.local/share/mabel/downloads/<sha256>`) and hands each in as the input
   `downloads/<id>` (a picked file of the same name fails the job, so the checked bytes are the
   ones read; a game's unknown key, a misspelt `download`, fails the schema). A download is a
   permission keyed by its URL and hash, so changing either asks again. Cancelling stops between
   downloads. SoH's tarball fits the sandbox: 11.3 MB gzipped, 97 MB of tar, gunzipped in
   QuickJS with fflate in about 7–11 s at under 220 MB, against a 10-minute, 1 GB budget per
   asset, so the core unpacks nothing. SoH's check notes are an asset (`check-notes`) whose
   output is a new `notes` kind (§ Asset extraction).
3. **WebAssembly in plugins.** *Done (2026-12-05, sdk 0.3.22).* A plugin may bundle its own
   `.wasm` modules, pinned by hash like its JavaScript. The core runs them with no imports beyond
   the plugin's capabilities. This is for speed: QuickJS runs Doom's extraction about 10× slower
   than Node, and large archives and renders will hit the budgets. The plugin repo owns the
   module's source and its licence (`data-licensing.md`); a game's own native libraries (for
   example a proprietary decompressor DLL) can't be loaded this way.
   As built (`packages/sdk/src/host/wasm-host.ts`): `mabel-plugin build` copies the plugin's
   `wasm/*.wasm` into the build and lists each in the manifest's `wasm: [{ file, sha256 }]` (at
   most 4, 8 MB each). The loader checks each hash, `WebAssembly.validate`s it, and refuses a
   module whose imports (`WebAssembly.Module.imports`) aren't `env.memory` and functions the
   sandbox offers from one of `WASM_HOST_MODULES` (BRAND-09), one that defines its own memory, or one with shared or 64-bit
   memory; the check runs again when a sandbox instantiates it, with that sandbox's list.
   - **Who runs it:** the host's V8, in the thread of the sandbox that calls it, not QuickJS
     (which has no WebAssembly). The guest calls `wasmModule(file)` (sdk `plugin`), backed by
     `__gsWasm`: `call(fn, ...numbers)`, `read(ptr, len)`, `write(ptr, bytes)`, `memoryBytes()`.
     Modules are instantiated on first use.
   - **Imports:** asset code's modules may import `mabel.input_read(handle, offset: i64,
     length, ptr)`, which reads an input range (the same 64 MB limit as `inputRead`) straight
     into the module's memory with `fs.readSync`. Live code runs no module since 2027-01-01
     (PLUGINLOAD-36): it runs on the daemon's own thread, where no watch is sure to end one. Outputs, log and progress
     stay with the QuickJS code too (there is no asset `log` or `progress` capability yet, so
     there was nothing to bridge).
   - **Memory caps:** the core creates the imported memory with a maximum: 1 GB per module
     (beside the interpreter's 1 GB), or the module's own smaller maximum. `memory.grow` past it returns -1.
   - **Time budgets:** every call (and the instantiation, which runs any start function) runs as
     a `vm.Script` with a timeout of what is left of the guest call's budget. Node's watchdog
     calls V8's `TerminateExecution`, which stops a WebAssembly loop with no calls in it; the
     error unwinds only the module's frames, so the QuickJS runtime stays sound. The module is
     never called again and the guest is switched off (even if its code catches the error), so
     the asset fails and `renewingSandbox` gives the next one a fresh sandbox. This works on any
     thread, including the daemon's main thread for live code, so no worker kill is needed.
     Each call pays for the watchdog thread: about 0.5 ms.
   - **Big buffers:** nothing copies a whole memory. Inputs go from the file into the module's
     memory without touching QuickJS (`input_read`). Between QuickJS and a module, `read` and
     `write` copy exactly the range asked for (bounds-checked; a `read` at most 64 MB for asset code, 16 MB for live code, since its copy lands in the interpreter's heap): QuickJS's heap and the module's
     memory are two separate WebAssembly memories, so one copy per crossing is the floor.
   - **Measured** (`wasm-plugin.test.ts`, a built plugin through the real `AssetSandbox`, palette
     indices to RGBA written in hand-assembled WebAssembly, on the dev machine): 1 M pixels, the
     loop alone 130 ms in QuickJS against 0.9 ms in WebAssembly (145×); a whole asset 164 ms
     against 10 ms (16×, the rest being the copies out through QuickJS and `emitBinary`). 16 M
     pixels: loop 1329 ms against 9.9 ms (134×); loading, expanding and reading back 1343 ms
     against 67 ms (20×).
4. **Memory reads only from games Mabel launched.** *Done (2026-12-05, sdk 0.3.21).* The
   daemon reads only processes descended from a `mabel run` wrapper it knows about, so adding
   the wrapper to a game's launch options is the player's consent for that game. A plugin can
   then never reach a process the player didn't launch that way (a browser, a password manager).
   Cost: games started outside the wrapper are no longer read (until then `DirectAttach` read
   them, including Wine/Proton games, which allow any tracer). The permission also names the
   executable or ROM, and a change to a plugin's build ids counts as a new permission.
   As built: each wrapper sends `bridge:hello` with its pid on every connection to the daemon's
   socket (owner-only; plugins have no sockets), and the daemon pins it by its start time from
   `/proc/<pid>/stat`. A process is read only if its chain of parent links there reaches a
   wrapper connected now, with the same start time (`packages/daemon/src/attach/launch-descent.ts`), so a
   wrapper that exited, or a pid reused after it, proves nothing; the daemon's own read checks
   again on every poll. The wrapper's own reads already covered only its descendants. Wine's
   double fork reparents a new Windows process to the nearest subreaper, which for a Proton game
   is pressure-vessel's `pv-adverb` inside the wrapper (Steam's `reaper` is above it); a Proton
   build run without the Steam Linux Runtime would reparent to `reaper` and not be read. That is
   reported to the player, not guessed around. The pid in a hello is taken as sent: only the
   player's own processes can reach the socket, and plugins have none, but a wrapper in another
   pid namespace (a Flatpak Steam) would send a pid that means another process on the host, so
   such a setup isn't supported. A wrapper from core 2.3.0 or older sends no hello: while one is
   connected the daemon claims nothing about which games are outside a wrapper, and fills none
   of its game's stats until the game is relaunched. A game's manifest entry lists
   `builds: [{ id, name, kind, sha1? }]` (the build id its source matches, and the executable's
   file name or the ROM's title); each is a permission keyed by id, name and pin (`@program`,
   `@image:<sha1>`), so another image or another kind asks again
   ("Read the memory of
   pd.pal.x86_64 (Perfect Dark, build 0925a5f6…)", or for an image "Read Ocarina of Time running
   in an emulator (THE LEGEND OF ZELDA, CZLE.2, sha1 1a2b3c4d…)"), and the core refuses live code
   that matches a build its manifest doesn't list. **Decided (the maintainer, 2026-12-13): "no
   plugin gets carte blanche access, it must list what it will access".** So (SETTINGS-47..48;
   security audit 2026-12-12, M3):
   - A game whose live code has a memory source must list its builds, at every contract version:
     the plugin is refused at install, at every load and by `mabel-plugin validate` (the
     template's check) otherwise, with the reason in Settings → Plugins. A game no code reads
     (its pack alone) may list none, and asks for no memory permission.
   - Each build says its `kind` (contract 5): a `program`, matched by its ELF or PE build id, or
     an `image`, a game read inside an emulator, matched by its header id **and** its `sha1`: an
     N64 ROM's of its big-endian (`.z64`) bytes whichever order the player's dump is in, a PS1
     disc's of its data track (`docs/platforms.md`). Which emulators count stays the core's
     console code. The core hashes the image the emulator loaded (`ConsoleImage.sha1`, streamed,
     off the hot path: while it hashes the player reads "checking that <file> is the image its
     plugin reads…" and the next scan asks again), keeps the hash by path, size, mtime and ctime in `~/.local/share/mabel/image-hashes.json` so a relaunch doesn't
     hash a 700 MB disc again (`packages/daemon/src/pack/image-hashes.ts`), and refuses a header match
     whose sha1 differs, or an image it can't hash, with the reason shown to the player (the file
     by its name; the full path to the journal), never the header alone; a hash that failed is
     tried again on the next scan. Two plugins may pin one header id: the image goes to the one
     whose sha1 it has. `mabel drive sha1 <file>` prints the id and sha1 a manifest pins. A program build seen inside an emulator, or an image build run natively,
     is refused too (`attach/process-match.ts`). The hash file is trusted as the player's own: anything
     that can write it could write the ROM.
   - **Contract 4 is refused** (SETTINGS-832, #1067; it loaded from 2026-12-13 with its emulated
     games read by header only). Its builds say no kind, so a permission's key was its name alone,
     and a contract-5 image named `SH` with sha1 A keys as `#SH@image:A`, as does a contract-4
     build named `SH@image:A`: an update from the first to the second asked nothing and read any
     image with that header. A manifest whose build says no kind is not a manifest, and its
     reason says the contract: "built for plugin contract 4, this core speaks 5".

   `mabel-plugin verify` starts its emulator through the wrapper by default. Executable hints and
   `unsupportedExecutables` stay out of the permission: they only name a build Mabel won't
   read, and never open memory.
5. **Later, when a plugin needs it: web data that isn't one fixed file.** URL templates whose blanks
   only the core fills (a build id, a ROM hash), and APIs that need the player's own key
   (RetroAchievements, speedrun.com), with the key held by the core and attached by it. Discuss the
   permission and approval design when the first plugin needs it.
6. **Later, as games need them: new live sources.** Log folders (Elite Dangerous's journal), local
   HTTP push (CS2 and Dota game-state integration), save files. These are core sources
   (`packages/sources`) a plugin declares, not plugin code. As with item 5, design the permission
   and the player's approval when the first game needs one.

Not needed: decryption (TS2's pak) is computation and fits the sandbox; its obstacle is the key's
licence. Large disc images already work through ranged reads.

Decided (2026-12-05): no plugin code runs outside the sandbox; downloads are exact, hash-pinned
URLs fetched by the core; plugins may bundle WebAssembly, run by the host's V8 behind an import
allow-list, a core-owned capped memory and a watchdog per call; memory is read only from processes
Mabel launched. Order: 1 with the plugin-install security fixes, then 2 (restores SoH's check
notes without `extract`), then 3 and 4; 5 and 6 when a game needs them.

## Migration

The boundary is made real inside this repo first, then repos are split:

1. **Plugin manifest and loader.** *Done (2026-11-28).* The daemon loads plugins at runtime from
   plugin folders (`packages/daemon/src/plugins/loader.ts`): `PluginManifestSchema` in the sdk,
   `games/plugins/<id>/` as the future repos' entry points, bundled by `scripts/bundle-plugins.mjs`
   into `dist/plugins/<id>/` and synced by the deploy. Folders searched: the
   install's `plugins/`, then `MABEL_PLUGINS_DIR` (later wins); never the folder beside the bundle (PLUGINS-70).
2. **Web app stops importing `games/`.** *Done (2026-11-28).* Plugins export their packs; the
   daemon serves each pack's data at `/api/packs/<gameId>` (`PackDataSchema`) and runs the pack's
   code over the live state, streaming `pack:views` (AI facts, status strip, timelines) when they
   change. The Bombers' Notebook timeline survived as a daemon-computed view. Until the sandbox,
   the views are still arbitrary pack code (in the daemon now, not the browser).
3. **Features under the cog.** *First cut done (2026-11-28).* The cog's Plugins section lists
   each plugin with two switches, "read the live game" and "build maps from your game files"
   (`<configDir>/plugins.json`, honoured by the daemon at once and by the launch wrapper at the
   next launch). Finer features (position, inventory, …) wait for declared state keys (#5).
4. **Sandbox and capabilities.** *Live code done (2026-11-28).* Each plugin's `live.js` (packs
   and memory sources, built behind `exposeToHost`) runs in its own QuickJS runtime
   (`packages/daemon/src/sandbox.ts`): 32 MB cap (the real plugins use about 3.5 MB), 250 ms of work per
   call (a poll 1 s, REPORTS-65), 16 MB per read, and its only capabilities are memory reads on games the core attached
   to. States, views and the plugin's description are validated before use. A plugin that runs
   out of memory, is interrupted or overruns its budget is switched off, and gets a fresh runtime
   when it may restart (REPORTS-53 to 55). The real
   bundles decode identically to native (`tests/sandbox-plugins.test.ts`). Two gaps remain:
   - Calls run on the daemon's thread, not a worker (a poll is well under 1 ms). A crafted
     allocation pattern can stall the daemon for about 4 s before the cap stops it, and one that
     catches its own out-of-memory errors held it for 18 to 58 s in a probe (2026-12-28), each
     time it is restarted: 3 times an hour for calls over 2 s (REPORTS-55). Extraction jobs (step 5) need a worker anyway; live calls can move there too.
   - ~~Extractors (`extract.mjs`) still run unsandboxed with Node until step 5.~~ None do since
     sdk 0.3.19 ("Closing the sandbox", item 2).
5. **Extractor jobs.** *Core and Doom done (2026-11-28); UI and Zelda to do.* A plugin's
   `assets.js` (built behind `exposeAssetsToHost`) runs in its own QuickJS sandbox in a worker
   thread (`packages/daemon/src/assets/`): 1 GB cap, 600 s per asset (`ASSET_LIMITS.callMs`, with a wall-clock deadline past it, `BUILD_DEADLINE_MS`), ranged reads of the files
   the core opened (no paths), and outputs as data: a floorplan is a drawing the core writes as
   SVG (`floorplanToSvg`), an image is RGBA the core encodes as PNG, meshes are checked as GS3D,
   route graphs and locations against their schemas. The core picks every file name and merges
   the index files. A failed asset doesn't stop the run; cancel stops between assets. Doom's
   extractor runs this way and writes byte-identical output to the old native extractor
   (Freedoom 2: all 131 files), at about 10× the time (41 s vs 3.9 s for the whole IWAD; the
   atlas alone takes 10 s). Still to do:
   - ~~the jobs UI under the cog~~: done. Each game's manifest names where its files usually
     are (`games[].inputs`, folders under `~`); the cog offers the ones that exist, starts the
     job, shows progress and the result, and cancels. The phone never browses the PC.
   - outputs keyed by input hash for incremental reruns;
   - ~~the Python Zelda renderer, ported to TypeScript~~: done (2026-11-29). It's the
     shipofharkinian plugin's asset code, with one asset per icon set, actor and map layer; jobs
     build across builder threads, and the core hands it the game's registry manifest. SoH's
     check notes were an unsandboxed after-assets step (`extract.mjs`, `afterAssets`) until
     2026-12-05; they are now an asset reading a declared download ("Closing the sandbox").
6. **Pilot repo.** *Done (2026-11-28/29).* `@mabelguide/sdk` is on npm (the contract, schemas and the
   `mabel-plugin` builder). Doom moved to
   [mabelguide-idtech1](https://github.com/mabelguide/mabelguide-idtech1): CI runs its tests and a
   Freedoom 2 golden extraction; a `vX.Y.Z` tag releases `idtech1-X.Y.Z.zip`. The core installs
   presets from `plugins.lock.json` (pinned version + sha256, `scripts/fetch-presets.mjs`), and
   `ui:demo` covers Doom through that release. Still to do: sandbox-vs-native checks in plugin
   repos (the sdk needs a sandbox host for that).
   *Installing by URL: done (2026-12-05, sdk 0.3.18).* The cog's "Add plugin" takes a published
   manifest's URL (`mabel-plugin build --release` writes it beside the zip, with
   `bundle: { url, sha256 }`; a relative `url` resolves against the URL the player gave, since
   GitHub redirects a release asset on to a CDN URL the zip isn't beside) or a plain zip's (its `.zip.sha256` used when present; no update checks). The daemon
   refuses a manifest the schema refuses (an `extract` module among them: "Closing the sandbox"),
   shows the plugin's games and permissions (`pluginPermissions`: each game's memory, the
   folders its asset code reads and the files it downloads), then downloads the zip,
   refuses a hash mismatch or a zip whose own manifest isn't the published one, checks it as the
   loader would (and undoes the install if the reloaded core still refuses it), and unpacks it into `~/.local/share/mabel/installed/plugins/<id>/` (a loader
   folder after the presets), keeping the version it replaces in `working/<id>/` only until the new
   one has loaded, with a mark in `installed.json` that a restart finds and puts the working copy back
   from (PLUGINS-09).
   The zip reader refuses symlinks, absolute and `..` names, encryption, zip64, and more than
   5,000 entries, 32 MiB per file or 128 MiB in all (`packages/daemon/src/install/`). Each manifest
   URL is re-read a minute after start, then when a day has passed since the last check (looked at hourly), and when the cog opens under the same rule (PLUGINS-100); a newer version asking for
   the same or fewer permissions installs itself once none of its games is running (per-plugin
   switch, on by default), and one asking for more waits for consent to exactly that version (the
   confirmation carries its zip's sha256). A version whose zip passed its hash and then failed
   its checks or didn't load isn't retried by itself until a newer one appears; one that failed
   for any other reason (a dropped connection, a full disk) is tried again. Presets can be hidden, not removed. A reload keeps the loaded
   code of every plugin whose folder and manifest didn't change. Every fetch is https to a public
   address: each redirect is followed by the daemon and checked again, and names resolving to
   loopback, link-local or private addresses are refused (`install/public-host.ts`). The cog's
   plugin routes, the asset jobs and the WebSocket's changes (pins, custom pins, spotlight,
   trail) are refused to another site's page (the `Origin` check). Since 2026-12-28 (`docs/specs/only-paired.md`, PAIRING-69), every route and the WebSocket are
   refused to a device the PC hasn't paired, plugin installs, updates and removals, map builds
   and Mabel's updates with them, and pins and notes too (`docs/architecture.md`, "Honest
   Trust Model"). The daemon answers only to its own names and addresses (`network/host-allowlist.ts`, plus
   `MABEL_ALLOWED_HOSTS`), against DNS rebinding.
7. **The rest,** grouped by engine family. *Done (2026-12-05).* mabelguide-n64 holds the N64
   games; Perfect Dark, TimeSplitters 2 and the two Zelda ports moved to mabelguide-perfectdark,
   mabelguide-timesplitters2 and mabelguide-shipofharkinian. The core has no `games/` folder and no
   game code: its tests use hand-made games, and `MABEL_LOCAL_PLUGINS` adds unreleased plugin
   builds to `dist/plugins/`.
8. **Registry retired.** *Done (2026-12-05).* Each plugin carries its games' registry data in
   `registry/games/<gameId>/` (manifest, hints, schematic SVGs), checked by the sdk
   (`inspectPluginRegistry`: schemas, an SVG tag allowlist, every layer's SVG present) and served
   by the daemon at `/registry/games/<gameId>/` from the plugin that claims the game. The
   `mabelguide-registry` repo, `MABEL_REGISTRY_DIR`, the deploy's registry copy and the
   registry URL setting are gone; so are `index.json`, `channels.json` and `providers.json`,
   which nothing read. Game text (objective labels) is never committed; data traced from a
   game's own files stays git-ignored in its plugin repo until it's ruled on.

Steps 1–5 are worth doing even if no repo is ever split.

## Spike results (2026-11-28)

The Doom pack's **unchanged** decoder (`games/doom/source.ts`) and floorplan extractor
(`games/doom/tools/`) were bundled with esbuild into one 108 KB file and run in QuickJS
(`quickjs-emscripten` 0.31, WebAssembly) behind the capabilities above. The same bundle also ran
natively for comparison. Inputs: the fake dsda-doom process from `source.test.ts`, and
`freedoom2.wad` (Freedoom 0.13.0, BSD; 32 maps, 29 MB).

| Check | Result |
|---|---|
| Live decoding, 3,000 polls | Identical to native except `provenance.asOf` (the plugin calls `Date.now()`). |
| Floorplans and locations | **32 of 32 identical** to the repo extractor's output (`extract-cli.ts`, native `Buffer`). |
| Poll cost | 0.26 ms sandboxed vs 0.05 ms native (4.8×), worst 7.6 ms. At 10 Hz that's under 0.3% of one core. |
| Extraction, whole IWAD | 3.1 s sandboxed vs 0.24 s native (12.6×). The slowest single map was 0.3 s. |
| Bundle load | 19 ms. |
| `require`, `process`, `fetch`, `std`/`os` | Not defined. |
| `import('fs')` | Rejected: no module loader. |
| `Function("return process")()` | `process` is not defined: no escape through the constructor. |
| `readMemory` 1 GB | Refused by the core's size limit. Unmapped addresses return nothing. |
| Infinite loop | Interrupted at its 200 ms budget. |
| Memory bomb | Stopped at the 256 MB cap (after 3.6 s; caps should be lower). |
| After the attacks | The same instance still polls correctly. |

**Verdict: go.** Live decoding is cheap. Extraction is 12.6× slower than native, missing the 5×
target, but 3 s for a whole IWAD in a background job is fine, and per-map times allow on-demand
builds. The heavier Zelda mesh extraction should be measured before it's ported. If it's too
slow, its extractor can be compiled to WebAssembly directly (Rust or AssemblyScript) against the
same capabilities.

**What the sdk needs, found by the spike:**

- **No Node `Buffer` in plugin code.** Doom's decoder and WAD parser use it. The spike bundled a
  polyfill (`buffer` 6.0.3); the sdk should give plugins `Uint8Array` / `DataView` helpers instead.
- **Split `@mabelguide/sources`.** Its pure helpers (`seqlockSample`, the `MemoryReader` type) are
  exported alongside Node-only readers that import `node:fs`. Plugins need the pure part alone.
- **The core provides time.** `asOf` should be stamped by the core when the poll runs, or read
  through a clock capability, not by `Date.now()` in the plugin.
- **Ranged input reads.** `readWad` takes the whole file, so the spike copied all 29 MB into the
  sandbox in one `inputRead`. The WAD directory makes per-lump reads easy.
- **Run each sandbox in a worker thread.** The spike ran QuickJS on the main thread; a long
  `buildAsset` would block the daemon.
- **The extractor wrapper was trivial.** `listAssets` / `buildAsset` took about 15 lines around the
  existing code; only the file writing in `extract.ts` was dropped.

## Open questions

- **UI extensions beyond theming:** undecided until more games show what they need. Candidates: a
  richer declarative widget (e.g. a schedule), or opt-in sandboxed iframe panels (contained, but a
  browser can't stop an iframe leaking the state it's given via self-navigation or WebRTC).
- **The plugin index:** do we host a browsable list of third-party plugins, or only accept URLs?

Decided (2026-11-28): no assumed state fields (keys plus roles); console-library plugins with
platform shims in the core; plugins declare how their games launch; the registry repo is retired
and its data moves into plugin repos; plugin text is marked as data in AI prompts; a template
repo, local plugin loading and a validator tool; `testedWith` warns rather than refuses.

Parked (2026-11-28): MM's Bombers' Notebook timeline is dropped in the plugin refactor and
comes back later as a nice-to-have, in whatever shape UI extensions take.

Decided (2026-11-28): third-party plugins from day one; the preset list is hard-coded in the app,
and the user can remove presets and add plugins by URL; plugins are GitHub repos with releases.
