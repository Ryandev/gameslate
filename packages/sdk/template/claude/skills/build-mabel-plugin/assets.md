# Assets: extractors and the sandbox

Read when the plugin has `assets.ts` or committed map data: extractors, pictures, game text, the sandbox's limits, the theme.

- optional `inputs[]`, only for asset extractors: a `label`, the `folders` under `~` where the
  player's files usually are, and `subfolders` whose files count too, such as a port's `mods/`.
  Mark a location `partial: true` when it builds only some of the game's assets: a complete
  build from any other location drops what it didn't build, so a cartridge source that makes
  only icons would wipe the maps a port's archive made (caught in review, 2026-12-10).
  A folder a `partial` location lists is never asked about when the game runs from it, while one no
  location lists is: so never list, as `partial`, a folder players are likely to use (Freedoom in
  `~/Games/Freedoom`, 2026-12-29).
  The PC builds from a `partial` location by itself, and asks to, only when its `files` are all among
  a complete location's (the core's MAP-662): give Freedoom's the same `*.wad` as Steam's, and a ROM
  for icons its own.
  Name the exact files a build opens. `*.wad` also matched the port's own `dsda-doom.wad`, so a player was
  asked, said yes, and got a failed build. A location without `files` never gets the running game's
  folder offered. Run `yarn validate` after any change of folders, and test that a folder with only the
  port's own files or a mod matches **no** location, not just the first.
  A pattern reaches one folder down, so a disc whose files sit in several folders needs a location
  and a build for each until core #401 lands. Mark the others `partial`, build the maps first (any
  other build first counts the game as built, so its start builds no maps), and say in the README
  the order and that rebuilding the maps drops the rest (Demon's Souls, 2026-12-24).
  Only game folders may be offered (SETTINGS-40..43 in the core, #17, sdk 0.4.9): a game's
  folder in a Steam library (`<library>/steamapps/common/<game>`), ChimeraOS content
  (`~/.local/share/chimera/content`), or a folder under `~/Games`, `~/ROMs`, `~/roms`,
  `~/Emulation` or `~/retrodeck`, or Ship of Harkinian's own `~/.local/share/soh` (sdk 0.41.0: list its
  files by name), with no hidden folder below those. The manifest schema refuses
  anything else, and the core refuses the plugin at install and at every load when a folder
  leads (through a link) to the home folder, Steam's `userdata` or `config`, keys and keyrings,
  a browser profile, Mabel's own folders, or a Wine/Proton prefix's `drive_c/users` or
  `drive_c/Program Files…/Steam` (so name a game's folder inside a Lutris prefix, never the
  prefix). A folder that leads elsewhere (an SD card) is only left out of the build folders. An emulator's own config folder
  (`~/.config/retroarch`, a flatpak's `~/.var/app/...`) isn't offered either: one may hold
  logins, so a plugin that needs a file from one asks the core for a narrower rule first.
  Every game your assets module extracts needs them: the app offers Build only for a game with
  input folders. Super Mario 64, Diddy Kong Racing, Banjo-Kazooie, Conker and Donkey Kong 64 had
  extractors but no inputs, so players couldn't build their maps (2026-12-06). The template's
  `plugin/manifest.test.ts` walks `assets.extractors` and catches it.
  Give an input the file types it takes (`extensions`, sdk 0.4.3; a core older than that refuses
  the key): a folder holding none of them (an emulator front-end's placeholder folder) isn't
  offered while another folder holds some, and only a location that declares them gets files
  over 4 GiB (up to 64 GiB: a port's HD texture pack; a 22.6 GiB pack refused a whole Majora's
  Mask build, 2026-12-16). List every type the extractor reads, its settings file too
  (`.json`): an undeclared type never reaches it. Read each file once per sandbox and keep what
  you parse: a sandbox reads a file at most 3 times its size plus 64 MB (SETTINGS-64). Per
  console:

  | Console | Folders | `extensions` |
  |---|---|---|
  | N64 | mabelguide-n64's list: `~/ROMs/n64`, `~/roms/n64`, `~/Emulation/roms/n64`, `~/retrodeck/roms/n64`, `~/.local/share/chimera/content/n64` (ChimeraOS) | `['.z64', '.v64', '.n64']` |
  | Dreamcast | mabelguide-dreamcast's list: `~/.local/share/chimera/content/dreamcast` (ChimeraOS), `~/ROMs/dc`, `~/roms/dc`, `~/Emulation/roms/dc`, their `dreamcast` spellings, `~/retrodeck/roms/dreamcast` | `['.gdi', '.bin', '.raw']`: the `.gdi` and its tracks, matched to it by name in its own folder. A disc kept in a folder of its own (the usual way: every disc's tracks share their names) isn't offered yet (core #135): say so in Limitations |
  | PS1 | the same front-ends' PS1 folders; check ChimeraOS's PS1 content folder's name on the PC before shipping it (no plugin lists one yet) | the types your extractor reads (a `.bin` track, an `.iso`, a `.cue` it follows to its track) |

  Since sdk 0.15.0 a location may say exactly which files it reads, `files` (`*.z64`,
  `shipofharkinian.json`, `mods/*.o2r`: one folder level, `*` the only wildcard), in place of
  `subfolders` and `extensions`. The player is shown these lines before a build reads anything
  (FILES-06..09, decided by the maintainer 2026-12-17, #38: "the plugin should declare which
  files it will read"), so name the narrowest set the extractor needs: a settings file by its
  name, never `*.json` or `*`. A manifest using `files` declares `minSdk: "0.15.0"`; wait to
  switch until a Mabel with sdk 0.15.0 has shipped to the players.

  What the player allowed is kept as folder-and-pattern pairs, compared word for word
  (FILES-10). A release that adds a folder or a pattern, or rewrites one (`*.json` to
  `shipofharkinian.json`, `mods/*.otr` to `mods/*.o2r`), holds every player's automatic update
  until they allow it, and its next build asks again. Moving to `files` keeps the pairs a
  location already makes when it writes the same patterns: `extensions: ['.z64']` is `*.z64`,
  `subfolders: ['mods']` with it adds `mods/*.z64`, and none at all is `*`.

  `extensions` is what your extractor reads, not what launches the game: the core identifies a
  running PS1 game from the disc image on the emulator's command line (`.cue`, `.m3u`, `.bin`,
  `.img`, `.iso`), a separate list.

## 5. Assets (optional): maps, icons, meshes from the player's files

`assets.ts` exports an extractor per game:

- `listAssets(inputs, pick)` must be cheap: name what can be built. An asset you know can't
  build from these inputs (what it needs isn't in the files) is left off the list, with a note
  naming it and why, never listed to fail: the core records a build's asset code only when the
  whole run is done with nothing failed (SETTINGS-46), so one asset that always fails keeps the
  cog's "built with an older version" notice up after every Build. Decide it with the build's
  own read (a predicate sharing the walk that throws), not a copy, and keep the build throwing.
  Why: on 2026-12-15 The Wind Waker listed a cave's textured map whose light runs past its stage
  file's end; every Build failed on it and the notice never cleared.
  Decide it per room, not per place: where only some rooms run off (Bird's Peak Rock Cave's 3 to
  6), list the place, draw the rest textured, give those rooms' ground the vector floor colour
  and name them in a note. Before calling bytes past a file's end unknowable, find what the game
  has loaded there: JKRMemArchive holds a whole archive, so past one file lies the archive's next;
  only past its last file is it the heap (2026-12-16).
  An empty list leaves an earlier build alone; any other list, from a location that isn't
  `partial`, replaces it. So before offering a new asset where nothing was listed, check the maps
  are listed there too, or it deletes them (TimeSplitters 2's pictures, 2026-12-24).
- `buildAsset(id, inputs)` runs in a fresh sandbox (each builder thread its own) that never ran
  `listAssets`, and isn't told the pick: work out from the inputs and the id alone what to read,
  and read a file as your format only once its header says so. A picked folder holds more than
  game files (a re-release's zips, DLLs, logs). Why: on 2026-12-16 every Doom asset failed on the
  PC with "Common.kpf: not a WAD": a builder defaulted to "files picked one by one" and opened the
  KEX folder's every file as a WAD; the tests passed because they listed first in one instance.
- `buildAsset(id, inputs)` returns outputs in the SDK's shapes: floorplan, location, nav, mesh
  (GS3D: return `indexMesh(vertexList)` for `data`, each distinct vertex stored once, about a third
  smaller; a plain version 1 vertex list is still read. A plugin that returns `indexMesh` output
  sets `minSdk` to the sdk version that ships it (the README names it): an older core refuses a
  version 2 mesh and the player gets no 3D map. To keep a map that hides cells in 3D, return
  `meshWithCells(mesh, cells)`, one cell id or `undefined` per triangle, and set `minSdk` to 0.31.0), image, notes (the text of one JSON object, written as `notes/<id>.json` for a
  pack's `localSource`, e.g. `{ file: 'notes/check-notes.json', key: 'collectibleSets.gs' }`),
  and labels (below). A notes file the catalogue names as `pinNotes: { file }` is the map's pin
  notes: its `locations` give each location's notes by pin id, `{ <pinId>: { name, needs? } }`
  (`name` is the spot card's whole title; `needs`, alternatives of requirements). So a pin the
  notes describe needs an id both builders can compute from the game's own data (SoH:
  `chest_<flag>`, `gs_<byte>_<mask>`), not an index into an actor list (sdk 0.4.0).
**Mission titles that are the game's text** (sdk 0.3.31). Commit the catalogue's missions with
numbered titles (`{ id: 'bob.1', title: 'Star 1', … }`) and have one asset return the real names
read from the player's files:

```ts
{ kind: 'labels', id: 'star-names', missions: { 'bob.1': '…', 'bob.2': '…' } }
```

Keys are the catalogue's mission ids, or (sdk 0.24.0, MISSIONS-29) a mission step's id, whose
label is then that step's whole text; each is one line of 1 to 200 characters, at most 5000 per
output. The core writes `labels/<id>.json`, and the daemon puts the labels over the titles and
steps it serves, so the Missions panel shows them after a build with no change to the pack. A
plugin that labels a step sets `minSdk` to `0.24.0`: an older core refuses the whole labels file.

- **For the AI**, name a mission with the context's `missionTitle(id)` (the label, else the
  committed title), and a step with `stepText(missionId, stepId)`, never from a table of names of
  your own (a labels id may be a step's, MISSIONS-29). The core always passes the
  context; your own tests may not, so default it:
  `describeState: (state, context = noLabelsContext(catalogue)) => [...]`.
- **Build label ids and catalogue ids from one table.** Labels naming a mission the pack doesn't
  have are never applied: the pack serves its committed titles and the app shows a banner naming
  the labels file and asking for a rebuild.
- **Renaming or dropping a mission id needs players to rebuild** the game's assets (the cog's
  Build button). Until they do, their old labels are refused as above. Say so in the release
  notes.
- **Labels need a core with sdk 0.3.31 or later** (core 2.3.0 doesn't have them). An older core
  refuses the whole result of an asset that returns one, maps included, so return labels from
  an asset of their own, never one that also builds maps or locations.
- **A game table's value for a goal (a target time, a par) goes in the step that asks it** when
  it can't be committed (data-licensing.md: "ids commit, values don't"). Read the table on the
  player's PC and return a `labels` output keyed by the step's id ("A: Clear it in under m:ss."),
  so the player reads it where the goal is; the mission keeps its committed title. The committed
  step keeps words that read right without the value ("the stage's target time"), shown before a
  build. A collectible's Where line isn't labellable yet, so it keeps those words too.
  - A step's label replaces its whole text, so build it with the function that builds the
    committed text (Sonic Adventure's `gradeStepText`, the "A: " included), and build the label's
    key with the function that builds the step's id.
  - The AI reads the step through `stepText`, not the labels map: one line for every grade,
    labelled or not, worded as Missions shows it. Where the AI line drops part of the text (the
    "A: " prefix), drop it with a function that guards the part is there.
  - Have the extractor refuse a table whose zeros don't fall where the pack's own data puts them
    (a time only where the character has that stage's emblems). A wrong address then fails the
    build, not the screen.
  - An example in a comment, spec or README is a placeholder (`m:ss`) or a made-up value. A
    "typical" value written from memory can be the real cell: a first draft here wrote one.
  - A test of a hook that looks a label up by id gives it decoys listed first: another
    character's mission on the stage, and the same character's on another stage. With one label,
    `Object.values(labels)[0]` passed in place of the lookup.

  Sonic Adventure's `mission_times`, 2026-12-21.
- Objective labels of a registry location aren't missions: return them as the `objectives` of a
  `location` output, which merges over the registry's numbered ones (it replaces the whole list,
  so carry each objective's difficulty fields too).

Images have a `purpose` (`atlas`, `map`, `icon`, `actor`, which picks the folder) and an `encoding`:

- PNG;
- `{ format: 'webp', lossless: true }`;
- `{ format: 'webp', quality: 88 }`.

Every image of a game uses one format (no `encoding` is PNG), and it stays: the core records it
in the game's asset index and refuses another on the player's later runs. A test builds every
asset in the sandbox and checks every image's format: mabelguide-idtech1's pictures were WebP and
its atlases PNG, and the PC's build failed on the first picture (2026-12-18, #9).

A mesh may link to an atlas another asset builds (one atlas per campaign): the core writes the
mesh once the atlas is written, whatever order the builder threads finish in. Test a first build into an empty out-dir: `extract-assets` exits 1 if any asset
failed, so a race or a missing atlas can't pass as a partial success. With no `--input` it builds only the first
folder the plugin offers: for a game in several, name each (Demon's Souls, 2026-12-27).

In the sandbox:

- **No `TextDecoder`, `TextEncoder` or `Buffer`.** Decode Latin-1 and ASCII with `new
  Bytes(data).toString('latin1', start, end)` (sdk >= 0.3.26 is fast at any length), and UTF-8 by
  hand.
- **One asset per unit of work** (per map, per actor): each gets its own time budget (10 minutes)
  and its own up-to-date stamp, and jobs build assets across several threads.
  A slow picture is an asset of its own, after the line plan. The picture keeps the old asset's id
  and the plan takes the new one, or a picture that fails on a rebuild loses the one built before.
  Never read the whole disc before the first map (Symphony of the Night's went from 81 s to 1.4 s,
  Legend of Mana's from 30 to 3; 2026-12-24).
- **One asset writes at most 256 MB, counted raw** (RGBA before encoding): a 1200 px render is
  about 5.5 MB and a 2048 px atlas up to 16 MB, so a place of dozens of layers passes it. Multiply
  rooms by picture bytes before writing the painter, and split it into an asset per layer, small
  enough to hold in memory too (The Wind Waker's Savage Labyrinth builds a textured asset a room,
  2026-12-15: "this asset is over its output quota").
- **A layer's atlas, mesh and render share the layer's id; write the atlas first.** The writer
  takes the first image of a mesh's atlas id as the atlas and refuses a `map` image there ("its
  atlas X is an map image"): output `atlas`, `mesh`, then `map`, as OoT's `buildLayer` does
  (every Wind Waker textured map failed on its first PC run, 2026-12-15).
- **No spread of a long array** (`out.push(...tris)`, `Math.max(...xs)`): the build refuses it,
  as the sandbox can't call with more than 65535 arguments. Append in a loop, or take `Math.max`
  of named values.
- **Measure the sandbox on the PC, not in vitest.** `MABEL_PLUGINS_DIR=<dist parent>
  MABEL_LOCAL_ASSETS_DIR=<scratch> mabel extract-assets <game> --input <file>` runs a
  local build in QuickJS without touching the player's assets (The Wind Waker's whole set of textured maps
  took minutes in all, against under a second each in V8).
- Inputs are named relative to the folder the player picked (`mods/pack.o2r`). The core also hands
  in the game's registry manifest as `registry/manifest.json` when there is one, so renders line up
  with the registry's maps, and each download as `downloads/<id>`. Code that reads every picked
  file leaves those out with `isCoreInput(name)` (sdk 0.3.26): idtech1 read the registry manifest
  as a WAD, so every build from picked WADs failed until 2026-12-06.
- **Data from the web is a download, never a fetch.** Plugin code has no network and nothing
  runs outside the sandbox (`extract.ts` fails the build). Declare the file in the game's
  manifest entry, `downloads: [{ id, url, sha256 }]` with an exact https URL (a release asset, a
  commit's tarball), and read it as the input `downloads/<id>`. The core fetches it when a build
  starts (at most 64 MB), checks the hash and caches it; the player sees it as a permission, and
  changing the URL or hash asks them again. A tarball is fine to unpack in the sandbox: SoH's
  11 MB `.tar.gz` (97 MB of tar) gunzips with `fflate/browser`'s streaming `Gunzip` in about 10 s.
  Read the input in chunks and keep only the members you need. A plugin with no assets code can't
  declare downloads.
- **Data licensing:** ship the extractor, never its output. Textures, models and renders are
  built on the player's machine and never committed.

### WebAssembly for hot loops (sdk 0.3.22)

QuickJS interprets: a tight pixel or decompression loop runs 20–150× slower than in V8 (the
core's palette-to-RGBA demonstration: 1330 ms against 10 ms for 16 M pixels). When a build is
slow, move the loop into a WebAssembly module the plugin bundles. **Only asset code runs one.** Live code is
refused (`validate` says so): work the thing out in the asset code and keep it as an asset, or do it in the live code itself.

- **Build it in the plugin repo, with a toolchain the repo owns,** into `plugin/wasm/<name>.wasm`
  (a `yarn build:wasm` script, run before `yarn build`). Commit the source; git-ignore
  `plugin/wasm/` and have CI and the release build it, so the shipped binary is the one the
  source makes. The folder holds built modules only: anything else fails the build. `mabel-plugin build` copies every `wasm/*.wasm`
  beside `live.js`, refuses one that isn't valid WebAssembly, and lists each in the manifest's
  `wasm` with its sha256. Up to 4 modules, 8 MB each.
- **Imports: `env.memory` and the sandbox's capabilities only.** The core refuses a module that
  imports anything else (WASI, `env.abort`, a global or a table) or defines its own memory. Link
  so the memory is imported:
  - Rust: `--target wasm32-unknown-unknown`, `-C link-arg=--import-memory`, no `std` I/O; import
    capabilities in an `extern "C"` block under `#[link(wasm_import_module = "mabel")]`
    (`fn input_read(handle: i32, offset: i64, length: i32, ptr: i32);`).
  - C (clang): `--target=wasm32 -nostdlib -Wl,--no-entry -Wl,--export-dynamic
    -Wl,--import-memory`; declare `__attribute__((import_module("mabel"),
    import_name("input_read")))`.
  - AssemblyScript: `--importMemory --runtime stub --use abort=` (its default `env.abort` import
    is refused); `@external("mabel", "input_read") declare function input_read(...)`.
- **Capabilities:** asset code's modules may import `mabel.input_read(handle: i32, offset:
  i64, length: i32, ptr: i32)`, which reads an input range (64 MB at most) straight into the
  module's memory; the handle is `InputFile.handle`. Live code's modules import nothing. A module
  importing from `mabel` needs `"minSdk": "0.54.0"` or later in `plugin/manifest.json`, so an older
  app says it is too old instead of refusing the module; `validate` fails without it.
- **Memory:** the core creates it with a maximum of 1 GB, or
  the module's own smaller maximum. `memory.grow` past it returns -1. Declare a starting size
  (`--initial-memory`) big enough for your buffers, or grow it yourself.
- **Calling it:** `wasmModule('<name>.wasm')` from `@mabelguide/sdk/plugin` gives `call(fn,
  ...numbers)`, `write(ptr, bytes)`, `read(ptr, length)` (at most 64 MB) and
  `memoryBytes()`. Only numbers cross
  (i32/f32/f64 arguments; an i64 result comes back as a number). Each call costs about 0.5 ms (a
  watchdog guards it), so call once per buffer or per asset, never per pixel: thousands of small calls were 2.5 times slower than
  no module at all. Big inputs: let the module read them with `input_read` instead of `write`-ing them through the interpreter, and keep in
  it what several rooms share: copying textures out and in again cost more than the work on them (Metroid Prime 2, 70 s to 21, 2026-12-30).
- **Budget:** a call shares the guest call's time budget; a module still running at the deadline
  is stopped mid-loop and the sandbox switches off (the asset fails, the next gets a fresh one).
- **Licence:** the module's source is code like any other: port only MIT/BSD/CC0 code into it
  (see "Read the decomp's licence" under Pitfalls). Compilers drop the `/*! Derived from … */`
  header, so the notice that ships is the repo's `THIRD_PARTY_NOTICES.md` (copied into every
  build): list the ported source and every crate or C library linked into the module there
  (`cargo about` can generate it). A game's own native library (a proprietary
  decompressor DLL) can't be loaded this way.

### Registry data: what the plugin commits

A plugin carries its games' committed map data in `plugin/registry/games/<gameId>/` (sdk 0.3.17):
`manifest.json` (`GameManifestSchema`), optional `hints.json` (`HintGraphSchema`) and
`maps/*.svg`, which a layer names as `games/<gameId>/maps/<file>.svg`. The build copies the folder
into the bundle, and the core serves it at `/registry/games/<gameId>/…`. `mabel-plugin
validate` and the core's loader refuse a plugin whose registry carries a game its manifest doesn't
list, a file outside that layout, a file failing its schema, a layer naming a missing SVG, or an
SVG with anything but `svg g path polygon polyline rect circle line text title`. Of two plugins
carrying the same game (id or alias), the second is refused. Every refused plugin is listed in
the cog as "Not loaded: <id> <version>: <reason>": look there first when a deployed plugin is
missing. A game whose plugin has asset code tells the player, on a place without a map, that its
maps aren't built yet and to press "Build maps" in the cog, until an extraction has run.

Commit only simplified data you produced: schematic SVGs, pins, affines, location and item names,
your own hint prose. Game text (objective and dialogue strings from the game's language files) is
the publisher's: generate it on the player's PC with an asset extractor (a local
`local-assets/<id>/manifest.json` merges over the registry). When you can't tell which side a
file is on (floorplans traced from the game's collision, spawn positions read from its level
files), git-ignore `plugin/registry/` with a note saying why, and ask before committing it; tests
that need it fail loudly on a fresh clone rather than skipping.

The build also writes `THIRD_PARTY_LICENSES.txt` (the licence of every npm package the code
bundles; a package without a licence file fails the build) and copies the repo's
`THIRD_PARTY_NOTICES.md` into the plugin, so a release carries the notices of what it ships.

20. **A theme from the game's own screens.** Run its attract demos (`mabel drive attract`)
   and sample the screens' main colours; a game whose demo shows only a pak prompt gets the
   series' colours, said so in its comment. Give a game four seeds (a dark base, an accent, its
   pages' top and bottom) and derive the rest in one helper (mabelguide-n64's `n64-theme.ts`), with
   a test holding every text pair to 4.5:1: a page that runs from light to mid-tone has no
   lettering that reads at both ends, so keep each page in one tone range (nine games failed
   that first). Never red or green as the accent: danger and done.
   The sdk carries the helper and the checks (sdk 0.4.5): `themeFromSeeds({ base, accent, page:
   [top, bottom] })` derives a theme, and the template's `plugin/theme.test.ts` runs
   `themeProblems` (every text pair at 4.5:1, a dark base, luminance below 0.03, no done-green
   accent, hue 115-170 with chroma over 25, and from sdk 0.4.6 the current tab's plate, 13% of
   `pageTop` (a page frame, or none set) or `trim` over `appBg`, standing 1.08-1.35:1 off the
   bar's `panelBg`) and
   `themesTooClose` (two games' seeds at least ΔE 12 apart in CIELAB, so a player can tell the
   games apart at a glance) over every pack. A dim page with light lettering can't lift the plate
   by its top alone (lighter, and the lettering drops under 4.5:1): set `panelBg` to the base, so
   the bar sits flush, as idtech1's Doom does (0.7.1).
   **Give the header its logo** (`theme.logo`, an icon id the icons asset builds): the game's own
   title-screen logo, cut from the file the title stage loads. Find the title code's draw calls
   (their texture page, clut and size), read those pages with that clut, clear the colour the
   console draws as nothing, crop to what's drawn, and test that the theme's id is one the
   icons build. A game left without one is noticed: SotN shipped with tab icons and no logo until
   the maintainer asked (2026-12-17; mabelguide-ps1 SOTN-35, `BIN/F_TITLE0.BIN`, four 8-bit pages
   `title.c` draws at tpages 0x8C..0x8F).
   **Look at the pictures on their slots.** Slots are the theme's `surface`, as dark as the base,
   so a game whose pictures are dark (Doom 64's sprites average a luminance of 0.022, 1.1:1 on
   it) loses them. Measure the pictures' mean luminance over their opaque pixels from the built
   icons (a ROM-gated test, the figure pinned in a constant) and hold
   `slotIconContrast(theme, luminance)` to `MIN_ICON_CONTRAST` (3:1); when it falls short, give
   the slots their own lighter `slotBg` and dark `slotInk` (sdk 0.4.7, a core on it to load; the
   bar then puts the game's own tab icons on a chip of `slotBg`, so measure a dark tab icon too):
   `themeProblems` then holds the names on them, a missing item's greyed one too, at 4.5:1.
   A game whose pack sets `equipped` on a slot grid gets a rim in its accent; on a page frame the
   gold accent is lost on the gold page, so set `equippedRim` (3:1 against the slot and the page,
   `themeProblems` says when it isn't) or the app draws the text colour.
   A PS1 game seeds from its attract demos' `screen.png` too (`drive attract`, RetroArch's shot of
   the frame: its screen can't be drawn from RAM as the N64's is).

## Pitfalls seen in real plugins: Assets: extractors and the sandbox

- **An input folder has no space in its name.** Settings shows it in monospace, which the core's
  `ui:demo` allows only for a path with no space (THEME-06): mabelguide-xbox360 0.2.5's
  `~/Games/Xbox 360` passed the plugin's own check and failed the core's demo on the pin
  (2026-12-20). The template's `manifest.test.ts` doesn't check it; mabelguide-xbox360's does.
- **The sandbox refuses `Object.assign({}, ...arr)`** (`live.test.ts`); fold with `reduce`.
- **Write JSON whose key order matters as text, not as an object.** JavaScript objects list
  number-like keys (`"3"`, `"12"`) first and in ascending order, whatever order they were added
  in, so `JSON.stringify`, `JSON.parse` and every trip across the sandbox boundary reorder them.
  SoH's check notes key chests and Gold Skulltulas by flag in Python's insertion order: they're
  built as `Map`s and serialised by hand, then returned as a `notes` output's `json` text, which
  the core writes unchanged (2026-12-05).
- **The 65535-argument limit.** The core's QuickJS sandbox refuses a call of more than 65535
  arguments; Node allows far more, so `Math.min(...xs)`, `out.push(...items)` and
  `String.fromCharCode(...bytes)` over map-sized data pass vitest and throw in the sandbox (DK64's
  Frantic Factory, 2026-12-06). `mabel-plugin build` (sdk >= 0.3.25) reads your own code (what
  `live.ts` and `assets.ts` bundle, not `node_modules`) and refuses, naming file:line, a spread
  argument to any call or `new`, and `x.apply(t, list)`, `x['apply'](t, list)`,
  `Function.prototype.apply.call(f, t, list)`, `Reflect.apply` and `Reflect.construct` unless the
  list is an array literal without spreads; a file it can't parse fails too. Fold with
  `extent(values, 'corner xs')` (it throws on no values or a non-finite one, so a bad frame fails
  loud) and append with `append(into, items)`, both from `@mabelguide/sdk`. When the length is fixed,
  prefer plain arguments (`f(p[0], p[1], p[2])`). Otherwise put `/* spread-ok: <why it stays small>
  */` on the line directly above the statement (a function, class, `export default` or class
  property counts); it covers only calls that start on that statement's first line, never a loop
  body or a multi-line arrow's body below, and the build refuses an empty reason or a marker that
  marks nothing. Decode text with `Bytes#toString`. Before marking a spread "small", find what
  bounds it (a 4-byte field, a 3-vertex triangle, a format's u8 count): a string that only looks
  short (a name, a path) is bounded by nothing. Test a fix with at least 300k items (Node starts
  throwing at about 150k); a test that size also catches a loop that went quadratic. Name
  `extent`'s `what` as a plural (`'vertex xs'`): its errors read "no vertex xs". Dependencies
  aren't checked: if one handles map-sized arrays, test a big input in the sandbox
  (`@mabelguide/sdk/host`). After a change that grows the geometry, run `mabel extract-assets
  <game> --input <rom> --out-dir <scratch>` (the core's `dist/mabel.mjs` with
  `MABEL_PLUGINS_DIR=<plugin>/dist`).
- **`at += readThatMovesAt()` loses the call's own advance:** JavaScript reads `at` before the
  call runs. Assign the result first.
- **Game text is read from the ROM, never committed.** Act, objective and menu names live in the
  ROM: read them on the player's PC from the game's own table and charset (SM64's
  `seg2_act_name_table`), number them in committed code ("Star 4"), use made-up names in tests,
  and let a ROM test check counts only (the maintainer's call, 2026-12-06).
- **Labels from the same ROM as the maps want a lazy cache per table.** SM64's `star-names` asset
  built the level table too until each table was read on first use: a labels-only asset parsed
  every level script, and a test ROM holding only the act-name table couldn't be built.
- **Never build a long string with `+=` a piece at a time.** QuickJS copies the whole string on
  every `+=`, so it is quadratic where Node is linear: a 1 MB string a byte at a time took 147 s
  in the sandbox (the sdk's own `Bytes#toString` did this until 0.3.26). Push the pieces into an
  array and `join('')`, and run a multi-MB input through the sandbox with `runInSandbox(code,
  dir, budgetMs)` from `@mabelguide/sdk/build` (sdk 0.3.27), not only vitest.
- **Big inputs:** files over 256 MiB are identified by size and modification time, not hashed.
  Don't rely on a byte change inside a huge file being noticed unless its size or mtime changes too.
- **Keep game text out of committed tables.** A builder that copies objective labels from the
  game's language files into a committed table or manifest commits the publisher's text. Commit
  ids only ("Objective 1", or the bank and entry number), and join the real labels by id from a
  file on the player's PC or an asset extractor (a `labels` output for mission titles, a
  `location` output's `objectives` for a place's objectives: §5). Then grep your hint prose for quoted game strings:
  Perfect Dark's hints quoted an objective verbatim, and MM's objective labels carried the boss
  title cards (2026-12-05).
- **Read archives by range, and know inputs by their contents.** A pak's names and directory may
  sit at its end (TS2's P8CK): read the header and that tail, then only the entries you build
  from, so `listAssets` stays cheap on a 20 MB pak. Match a file by its magic and the entries it
  holds, not by the name a dump tool gave it (`_gs_tmp_l_20_ST.pak` is `l_20_ST.pak`) (2026-12-05).
- **Files the game ships encrypted can't be inputs.** Homefront keeps TS2's level paks inside an
  encrypted `lsao_cached.pak`, so the extractor takes paks the player has extracted, and its
  "nothing found" note and the README say where they come from (2026-12-05).
- **Objective text may live in the executable, not the level files.** TS2's Story paks hold no
  strings; the labels are in `TimeSplitters2.exe`'s `.data` string table. Search the exe too
  before reporting the text missing (2026-12-05). To map the text to objective ids, find one
  label's bytes, then the pointer to them: its slot minus `id * 8` is the table, and the
  disassembly's most-loaded address near it (`objdump -d -M intel`, grep `# 0x…`) is the
  per-language table array the code indexes. Each objective record's text id then names its
  label; check every level's count against the registry, and an objective whose role you
  already know (TS2's crystal one) against its label. When the level files can't be had (they
  ship encrypted), the exe alone still gives every mission its labels: offer them as locations
  with no map rather than nothing (TS2 0.4.7, 2026-12-23).
- **An extractor is only offered from `plugin/assets.ts`.** The build looks for that file (default
  export: `{ id, extractors: new Map([[gameId, factory]]) }`); a game's `assets.ts` elsewhere is
  never bundled, and `validate` prints `assets: none`. Perfect Dark's objective-text extractor sat
  unoffered for a release, blamed on underscores in its ids, which were valid (2026-12-05).
- **Each part of a build gets its own list of files,** so a cache keyed on that list reads everything again
  and runs into the read limit. Key it on names and sizes (Hollow Knight, 2026-12-29).
- **Time one stage in the sandbox in the first hour,** then build the whole game once as the daemon does, before the rest is written: what took 2 to 5 s in
  Node took about 130 s there (Resident Evil 4), and one middling place timed well while the two largest ran past the ten minutes a part may
  take (Super Mario Sunshine). A build ends 0 with places failed, so read its "failed" count (2026-12-30).
  - **After that, compare whole games' builds in Node, file by file with the last one** (a hash of every output), and a few parts in the sandbox: a
    room took under a second in Node and 27 s there (Paper Mario, 2026-12-31). Time the whole build with four builders, as the daemon runs it:
    one builder's time divided by four is not it.
  - Judge a cure in the sandbox only, old code and new side by side and by processor time: on a loaded laptop one room took from 6 to 30 s, and a
    cure that helped in Node did nothing there. Profile first: the part blamed was a sixth of it.
  - Slow there: map keys above 31 bits, unpacking arrays in inner loops, a function call or a queue entry per byte or pixel. A timed log piped
    through `sed` needs `sed -u`, or its lines come late with wrong times.
  - Before a long build waits for its turn, start it once on a disc that isn't there: a core too old for the plugin, or no `node` on the path, cost 44 minutes in
    the queue (Final Fantasy VIII, 2026-12-31).
- **A game's disc must be copied where the player keeps their discs before its maps can build,** every disc of a set, as a file and not a symbolic link,
  which `extract-assets` doesn't follow. Do it before anyone is asked to look, and check that it is the region and dump the asset step accepts: Perfect
  Dark 0.5.9 took only the US ROM, and the PC has the European one (2026-12-31).
- **Count the reads of each file before the first real sandbox run,** where every read costs far more than in Node. Log the
  byte ranges read from a big disc once, and replay them locally (72 MB of
  7.8 GB, 2026-12-23). `extract-assets` saying "No plugin builds assets" can be the sandbox's time
  budget on a loaded machine: `DEBUG='mabel:*'` shows the real reason.
- **Whether maps need a rebuild:** compare the released `assets.js` with the pinned one. Any text
  that reaches it (a note's wording, an enemy's rule) changes it, so gather such fixes into one
  release rather than ask players to rebuild for each. Say what you found with
  `yarn release-plugins --maps <id>/<game>=changed|same`: only `changed` asks them to.
  Settle it by proof: build the maps with the released plugin and with yours and compare every file by hash
  (2026-12-26).
- **A number at the top of its field (32767) is the game's own mark, not an amount.** List every value at the
  limit and say in words what it means: an enemy's card read "HP 32767" for "can't be killed" (2026-12-27). The program may also swap a
  number as it reads it: Pikmin 2's heaviest treasure is 128 in the list and 1,000 in play, and tests that ask the disc agree with the disc. Search the
  code for each use of a field before showing it, and look twice at a list's largest and smallest (2026-12-31).
- **A picture cut to "all that isn't background" is as large as its farthest stray dot.** One pixel drew an enemy
  2.7 times too small, and 23 of Castlevania's 146 had such a dot, a thrown thing or a glow. Measure each picture's
  parts (size, gap to the body), then look at all of them: each finds what the other misses (2026-12-27).
- **A margin belongs to the frame that draws a picture, not to the picture:** the same file is the Map's small
  dot, which a margin would shrink (2026-12-27).
- **Look at every icon the build makes, on one sheet, beside its name.** Chrono Trigger's "star", "katana" and "item"
  icons were a "#", a ")" and a "x" of the menu's font: the cells were guessed, and the tests checked only that
  each had pixels (mabelguide-ps1, 2026-12-29).
- **Before saying a game has no picture of its things, look at its figures in the world too,** not only at its menus. EarthBound's record of a thing
  has no picture field and its menus are words, yet four things are drawn as figures that stand about, and "no picture of any" was nearly written
  down as a fact (2027-01-01).
- **Cut a thing's picture out of the game's screen:** its frame and plain background make a frame in a frame in the Inventory. Test that nearly all
  of the edge is clear for every picture: one of 96 had its frame a dot further in (Resident Evil 2, 2026-12-29).
