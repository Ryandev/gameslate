# Issues to open on GitHub

**Opened 2026-11-28:** Ryandev/gameslate #1–#13 and Ryandev/gameslate-idtech1 #1–#7. Track them
there; this file is the original draft.

Drafted 2026-11-28, for when the repos exist (`ryandev/gameslate` for the core;
`ryandev/gameslate-idtech1` for the Doom plugin once it's split out). Each heading is an issue
title; the text under it is the body. Labels in brackets.

## Before the repos go public

### Ship the font licences [chore, licensing]
`packages/web/public/fonts/` bundles IBM Plex Mono, Newsreader and Plus Jakarta Sans. All three are
under the SIL Open Font License 1.1, which requires the licence text (and each font's copyright
notice) to travel with the files. Add `packages/web/public/fonts/OFL.txt` with the official text
and a short list of fonts and copyright holders.

### Decide on the Claude Code identity line in the LLM proxy [decision, ai]
For subscription (OAuth) tokens, `packages/daemon/src/llm-proxy.ts` added Claude Code's identity
line to the system prompt (`systemBlocksFor`), because Anthropic answered main-model requests on
those tokens 429 without it. That likely conflicted with Anthropic's terms for subscription
tokens, and a public repo makes it visible.

**Decided (the maintainer, 2026-12-12):** the proxy is gone (chat runs in the browser only,
`docs/architecture.md`) and there is no subscription option at all: Anthropic's terms don't allow
third-party apps to use Pro/Max credentials (code.claude.com/docs/en/legal-and-compliance). The
identity line went with the proxy. A subscription token saved on a device isn't carried over;
Settings asks for an API key (SETTINGS-18). Close the issue.

## Plugin migration (core repo)

Tracking issues for `docs/plugin-architecture.md`'s migration; Doom is the pilot.

### Plugin manifest and loader [plugins]
The daemon loads packs at runtime from a plugin folder instead of the static `games/node.ts` list,
from a manifest (schema in the sdk) with hashed artefacts. Preset list hard-coded in the app.

### Web app stops importing `games/` [plugins, web]
Pack data (catalogue, pin categories, theme) and computed views come from the daemon over the
WebSocket. `describeState` / `statusStrip` become declarative or decoder output; the Bombers'
Notebook timeline is dropped for now.

### Declared state keys and roles [plugins, sdk]
No assumed `GameState` fields: plugins declare keys and types; core features find values through
roles (`position`, `location`, …).

### Run plugins in the QuickJS sandbox [plugins, security]
Per the spike: worker thread, memory and time limits, capabilities only (`readMemory`, `emitState`,
`input.read`, `emitChunk`). Split `@gameslate/sources` into the pure plugin-facing part and the
Node-only readers.

### Extractor jobs from the UI [plugins, web]
`listAssets` / `buildAsset`, a job runner with progress and cancel, and the core writing files
(PNG/WebP encoding, SVG from geometry). Port the Doom extractor (Node `fs`/`zlib`, earcut) and the
Python Zelda renderer.

### Features under the cog [plugins, web]
Per-feature on/off and permissions (map, generated assets, live position, inventory, …) in the
settings panel.

### `gameslate plugin validate` and the plugin template (in the sdk, decided 2026-12-12) [plugins, tooling]

## Core

### `yarn verify`: one command that gates commits and deploys [tooling]
Run check, build and `ui:demo`, stop on the first failure, and have `deploy:chimeraos` refuse
without it. (Twice a deploy went out after a failed `ui:demo` because a shell chain read grep's
output instead of the exit code.)

### Finish splitting MapPanel [refactor, web]
`MapPanel` is still ~780 lines (3 capped lint warnings): popover state and tap handling remain.

### Fewer pins at overview zoom [web, map]
Draw secrets and keys above other pins; group nearby pins into a count bubble until zoomed in.

### Routing for the Zelda ports [map, routing]
No walkable data yet: start with room-to-room routing over doors; a navmesh from collision
geometry later. A generic grid fallback from floorplan shapes is possible for flat maps.

## Doom (`gameslate-idtech1`)

### Map names for Doom, Doom II, TNT and Plutonia [doom]
The re-release WADs carry no level names (they're in the engine), so maps show `E1M1` rather than
`E1M1: Hangar`. Read the current level's name from dsda-doom's memory (offset verified with the
probe) rather than committing id's text. Legacy of Rust already has names (UMAPINFO).

### Level tracker in Missions [doom, missions]
Per campaign: each map's best kills / items / secrets, recorded at intermission, so the player
can see what's 100% and what's left.

### Live door and switch state [doom, map]
Doors open or closed, one-time switches used, from memory (sector heights, line specials), so pins
reflect it and routes know a door is already open.

### Legacy of Rust MAP13: extended nodes (XNOD) [doom, extractor]
The extractor skips maps with ZDoom extended nodes, so MAP13 has no floorplan, mesh or route
graph.

### Pick any campaign from the couch [doom, launching]
Steam's DOOM + DOOM II entry launches Doom 1 in dsda-doom (`~/Games/Doom/play.sh doom`). Either one
Steam shortcut per campaign or a campaign picker on the phone.

### Confirm item pins clear when picked up [doom, verify]
Implemented (items seen this level and then gone read as collected); needs a play-through check.

### Mesh and route-graph size [doom, extractor]
All nine re-release campaigns: 157 MB of meshes and 33 MB of route graphs. An index buffer and
WebP atlases (once the core can encode WebP) would cut that a lot.
