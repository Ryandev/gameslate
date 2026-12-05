# @gameslate/sdk

Build plugins for **GameSlate**, a second-screen companion for PC games: a daemon on the gaming
PC reads the game and streams it to a web app on phones and tablets (map, inventory, missions,
AI hints).

A plugin teaches GameSlate one family of games. It only **decodes**: the core attaches to the game,
runs the plugin in a QuickJS sandbox, validates everything it returns, and owns the UI.

## What's in the package

| Import | For |
|---|---|
| `@gameslate/sdk` | Game state, catalogue (items, missions, collectibles, pins), conditions, map and asset schemas, `Bytes` |
| `@gameslate/sdk/plugin` | The plugin contract (`GamePlugin`, `GameMemory`, `AssetExtractor`, `PluginModule`), `seqlockSample`, and the sandbox adapters |
| `@gameslate/sdk/host` | (Node) the core's own sandbox and checks, for testing a built plugin the way the core runs it |
| `gameslate-plugin init` | Scaffolds a new plugin repository: an example plugin, a test in the core's sandbox, CI |
| `gameslate-plugin build` | Builds a plugin folder into what the core loads |
| `gameslate-plugin validate` | Checks a built plugin exactly as the core does: manifest, contract, hashes, and its code loaded in the sandbox |
| `gameslate-plugin verify` | Runs the game to a known moment (an emulator save state) and checks what a local GameSlate daemon reports, plus the emulator's own memory reads, against a `verify.json` |
| `gameslate-plugin addresses` | A game's address table from its decompilation: globals from its symbol maps (less a revision delta when it builds another revision), struct offsets, sizes and constants from a clang probe of its headers |

New plugin repos also get two agent skills in `.claude/skills/`: `build-gameslate-plugin` (from
choosing a state source to release) and `verify-gameslate-plugin`.

## Start a plugin

```bash
npx --package @gameslate/sdk gameslate-plugin init gameslate-mygame --id mygame --name "My Game"
cd gameslate-mygame && yarn install && yarn check
```

## A plugin folder

```text
manifest.json   id, name, version, sdkApi, games (and where their files usually are)
live.ts         default export: { id, packs, sources }: game data and memory readers
assets.ts       optional, default export: { id, extractors }: maps and meshes from the player's files
```

```bash
gameslate-plugin build ./my-plugin --out ./dist/my-plugin --tested-with 2.3.0
gameslate-plugin validate ./dist/my-plugin
```

For a release, `--release <dir>` also writes `<id>-<version>.zip`, its `.sha256`, and the published
`manifest.json` naming the zip and its sha256 (`bundle`). Upload all three: players add the plugin in
GameSlate's settings by the manifest's URL (for GitHub,
`https://github.com/<owner>/<repo>/releases/latest/download/manifest.json`), and GameSlate checks it
for updates. An update asking for new permissions (another game's memory, another folder) waits for
the player's consent; any other installs itself. A plugin with an `extract` module (code outside the
sandbox) can't be added by URL: GameSlate refuses it.

For closed-source games, `memory.scan({ pattern: '48 8B 05 ?? ?? ?? ??', offset: 3, kind: 'rip32' })`
finds an address by a byte pattern in the game's own code (once per session, exactly one match),
so the plugin survives patches. It is optional: check `memory.scan` exists (cores before 0.3.6,
and emulators, don't have it).

Catalogue counters can declare a `role` (`health`, `magic`, `armor`, `keys`) and `format:
'percent'` so the core's AI and chips find them; declare your `variants` (`{ id, label,
shuffled? }`) for every `variant` your decoder emits.

`live.js` and `assets.js` run in the core's sandbox, built for a neutral platform: no Node APIs,
no file system, no network. Read the game through `GameMemory`, the player's files through
`InputFile`, and bytes with `Bytes`. Return data (states, drawings, pixels, meshes); the core
validates it and writes every file.

## Versions

`0.3.x` speaks plugin contract (`sdkApi`) 3: new 0.3 versions add tools, never change the contract. The core refuses a plugin built for another contract.

- **Next** (not yet published): `gameslate-plugin addresses` takes `statics`, file-static
  variables placed at their object's section base in the ld map plus the offset their accessor
  shows (IDO keeps statics out of the map), each with its `evidence`.
- **0.3.9** (not yet published): `gameslate-plugin addresses` takes `expectSizes` and fails
  when the probe disagrees with a size the decomp states. `verify.json`'s `expect` also checks the inventory (`has`,
  `lacks`, `exactly`), the equipped item (`null` for nothing) and flags; a flag the state doesn't
  report is a mismatch, not false.
- **0.3.8:** `verify.json` `steps` drive an emulator to its moment through GameSlate's
  `gameslate drive`, with any `emulator` command:
  - `press` once, until a check matches, or taking turns between keys;
  - `waitFor` a check;
  - `waitMs`;
  - `frame`.

  A check is a peeked value or the plugin's own state, and `times` requires that many matching
  reads in a row.

  Also in 0.3.8:
  - `gameslate-plugin addresses <spec.json>`: a decomp's addresses, offsets and sizes as a
    TypeScript table that names its sources;
  - `verify.json`'s `ui` screenshots each of the app's tabs (Map, Inventory, Missions, Ref) at a
    phone's width, or the tabs you list;
  - a live plugin that broke a sandbox limit gets a fresh runtime for its next session (at most
    3 times an hour);
  - `new PluginSandbox(quickJs, code, name, { log })` now takes its log in an options object.
    The plugin contract is unchanged.
- **0.3.7:**
  - image outputs carry a `purpose` (atlas, map, icon, actor) and an `encoding` (PNG or WebP);
  - asset extractors can be up to 10 minutes per asset, and run across builder threads;
  - manifest games take `aliases`, and inputs take `subfolders` (a port's `mods/`), named
    relative to the picked folder;
  - offered folders can't be hidden folders except where games live (`~/.var/app`,
    `~/.local/share`, `~/.steam`);
  - `afterAssets` steps replace `pythonExtract` (deprecated);
  - `raToGuest` / `guestToRa` translate RetroAchievements' N64 addresses;
  - `gameslate-plugin verify`, and the two agent skills in the template;
  - a plugin's sandbox refuses a build none of its sources verified, instead of using the first
    source.

MIT licensed.
