# GameSlate (v2 Design)

A cross-platform, open-source "second-screen" companion for PC & Couch Gaming.

GameSlate turns your phone into a live handheld slate (think Sheikah Slate / Pip-Boy / Codec) showing **where you are** (live 2D schematic floorplan & directional pin), **what you have** (live inventory & key items), **what you're doing** (objectives & session event log), and a **spoiler-safe hint chat** with one-tap context chips powered by your own Gemini, Claude, or OpenRouter API key.

> **Design Status:** **v2** — updated following the 2026-11-26 red-team review ([docs/adversarial-review.md](docs/adversarial-review.md)).

---

## Core Design Principles

1. **Two-Repo Split (`gameslate` Engine vs `gameslate-registry` Data):**
   - **`gameslate` (MIT):** 100% pure engine code — PC daemon, state-reader plugins, mobile web UI, and authoring tools. Zero game maps, icons, or guide prose.
   - **`gameslate-registry` (CC-BY-4.0):** Separate public repository holding game manifests, simplified schematic SVG floorplans, item metadata, and gated hint graphs.
   - The UI treats the Registry URL as a user-configurable list (like Homebrew taps / PopTracker packs), isolating the engine from content takedowns and enabling custom community packs. A known-good registry snapshot is also bundled with each daemon release as an offline fallback.
2. **Minimal, Auditable PC Daemon (Scoped Process Access, One Optional Outbound Call):**
   - Single headless Node.js process (`esbuild` bundle, zero GPU, negligible CPU).
   - **Optional server-side Claude proxy.** If `~/.config/gameslate/llm.json` exists (`{ provider: "anthropic", token, model? }`), the daemon holds that token and calls `api.anthropic.com` for the chat (`POST /api/llm/stream`, plus a quota pre-flight `GET /api/llm/quota`). Both endpoints require the same-origin pairing token. Without `llm.json` the daemon makes no outbound calls at all.
   - Attaches **only** to allowlisted executables verified by ELF/PE `build-id` (never heuristic `SteamAppId` matching, and never anti-cheat-protected titles), preferring ancestor-wrapper launch (`gameslate-run %command%`) or cooperative port sockets over weakening OS `ptrace_scope`.
3. **Smart Phone Browser with Hardened Boundaries:**
   - Alternatively (or with no `llm.json`), the user enters a spend-capped **Gemini**, **Claude**, or **OpenRouter** API key in the mobile UI (`localStorage`), and the browser calls the provider directly.
   - Untrusted registry assets are strictly sandboxed: maps render via `<img>` / `<canvas>` (never inline DOM `<svg>`), Markdown HTML is disabled, and the daemon serves a locked-down `Content-Security-Policy` (`connect-src` restricted to `self`, registry CDN, and chosen LLM endpoints).
   - **Spoiler-safe by construction:** Instead of handing full walkthroughs to an LLM and hoping it obeys instructions, the client pre-filters a **gated hint graph** against live game flags *before* constructing the LLM prompt.

---

## Workspace Layout

```text
gameslate/                          # Repo 1: MIT Engine Monorepo (Yarn 4 workspaces, TypeScript)
├── packages/
│   ├── sdk/                        # @gameslate/sdk on npm: schemas, plugin contract, the core's sandbox + checks, gameslate-plugin CLI
│   ├── daemon/                     # Headless Node.js service: build-id matcher, WS/HTTP, registry, local-assets, LLM proxy, CLI
│   ├── sources/                    # Ways to read games: ELF/PE parsing, /proc reader, N64-in-emulator RAM, signature scans
│   └── web/                        # Vite + React SPA: shell, panels, generic widgets, LLM client
├── games/<id>/                     # One pack per game: catalogue, decoder, offsets, AI chips, build tools (see .claude/rules/game-packs.md)
├── games/plugins/<id>/             # Plugins built here (live.js runs in a QuickJS sandbox); Doom lives in its own repo
├── plugins.lock.json               # Preset plugins installed from their releases (sha256-pinned), e.g. idtech1
├── tools/                          # Deploy, UI checks (`yarn ui:demo`), demo session
└── docs/                           # architecture-v3.md (current), architecture.md (v2 protocol/CSP), runbooks

gameslate-registry/                 # Repo 2: CC-BY-4.0 Community Data Repo (separate GitHub repo)
├── channels.json                   # Pinned release tags + SHA-256 manifest integrity hashes
├── providers.json                  # Updatable LLM provider model IDs & defaults
├── index.json                      # Canonical gameId directory + buildId / ROM ID cross-references
└── games/
    ├── perfect-dark/
    │   ├── manifest.json           # declares requiresStateSchema, room-to-layer maps, items, objectives
    │   ├── maps/                   # Simplified schematic architectural SVGs (linted XML subset)
    │   └── hints.json              # Flag-gated 3-tier hint graph (no raw spoilers)
    └── ship-of-harkinian/
        ├── manifest.json
        ├── maps/                   # Vanilla + Master Quest schematic dungeon layers
        └── hints.json
```

---

## Supported Games (`~/Games/` on ChimeraOS)

| Game | Target Binary / Format | What It Proves |
|---|---|---|
| **Perfect Dark** (PC Port) | `pd.pal.x86_64` / `pd.x86_64` | Build-ID-keyed C-struct RAM decoding (`g_Vars`, `g_Objectives`), PAL vs NTSC struct table generation, room-first multi-floor map layers, difficulty-gated objectives. |
| **Ship of Harkinian** (*Ocarina of Time*) | `soh.appimage` (`/proc/<pid>/exe` inner ELF) | AppImage inner-ELF attachment, live `gSaveContext` + `gPlayState` RAM decoding, Child/Adult era + Randomizer/Master Quest detection, and non-linear gated hint graphs. |
| **2 Ship 2 Harkinian** (*Majora's Mask*) | `2ship.appimage` (`/proc/<pid>/exe` inner ELF) | 3-Day cycle + Transformation Mask (`Deku`/`Goron`/`Zora`/`Fierce Deity`) tracking, 24 Masks + Stray Fairies, and Clock Town / Termina multi-floor maps. |
| **Doom / Doom II** (dsda-doom) | `dsda-doom` + the player's WADs | Plugin in its own repo ([`gameslate-idtech1`](https://github.com/Ryandev/gameslate-idtech1)), built against `@gameslate/sdk` and installed from its release; maps, meshes and walk graphs extracted from the player's WADs in the sandbox (Freedoom-tested in CI; ZDoom extended nodes too). |
| **TimeSplitters 2** (*TS2 Redux v0.2.7*) | `TimeSplitters2.exe` (PE64 under Proton 11.0) | Pure-TS PE32+ CodeView `RSDS` GUID matching (`8a9aa6d976cb69489e87c4330cf86369`), Wine `/proc/<pid>/maps` attachment, 10 Story multi-floor `.xbr` maps, and Easy/Normal/Hard objective & item gating. |

---

## v2.3.0 Highlights & Known Issues Fixed

- **Printed Field Manual UI (v3 Standalone Panels):** Clean separation into standalone **Map**, **Inventory**, **Missions**, **Ref** (Quick Reference — Zelda games only) and **Chat** views (configurable per screen via QR presets), C1-safe native `<svg>` floorplan rendering with `vector-effect="non-scaling-stroke"` for razor-sharpzoom up to `6×`, manual pin completion sync across connected screens, and progressive objective counters (`current/target · N left`).
- **Live + Static Entity Tracking:** Map toggles for both **NPCs** and **Enemies** (combining registry spawn metadata with live RAM actor pools such as TimeSplitters 2's 70-slot `chr_arr` and Zelda `gPlayState` actor lists).
- **Contextual Chat Action Chips:** AI replies emit one-tap `Set waypoint` (plots route onto Map across connected screens) and contextual follow-up buttons (`More info on X`, `Step-by-step guide`).
- **Claude Thinking-Token & Empty-Stream Resilience:**
  - **Root cause:** Newer Claude Sonnet/Opus 5.5 models can exhaust default `max_tokens` inside internal thinking blocks or fail early if prior chat history contains interrupted `…`, `(Empty response)`, or `Error:` turns.
  - **Fix:** Server and browser streams sanitize turn history (`cleanPersistedTurns` + `sanitizeChatHistoryForLlm`), pass `thinking: { type: "between_tools" }` with `max_tokens: 2048` on Claude 5.5 models, and automatically retry once on `claude-haiku-4-5` if the primary stream emits `0` visible characters.
- **Fast AI Mode, Pre-Flight Quota Guard & Local Session Telemetry:** Map **Nudge** uses `claude-haiku-4-5` by default for sub-second first-token latency; pre-flight quota tracking (`/api/llm/quota`) detects Anthropic rolling usage windows early and returns a helpful countdown + offline Field Manual hint without firing wasted requests.
- **DMCA-Clean Local 4K Icon & Orthographic 3D Map Renderer (`gameslate extract-assets`):** Zero copyrighted textures or renders are stored in git. Instead, the Zelda plugin's sandboxed asset code (`node dist/gameslate.mjs extract-assets [mm|oot]`, or the cog's build button) runs locally on the player's PC against their own `mm.o2r` / `oot.o2r` + active HD texture mods (`mods/*.o2r`, preferring loaded mods and falling back to original textures) to generate LAN-only WebP 4K icons, a 6×4 Majora's Mask Pause Subscreen, Ocarina Songbook, persistent Moonfall clock strip, and multi-floor orthographic top-down 3D scene renders (`/local-assets/2ship2harkinian/`).

- **Ocarina of Time parity:** Quest Status subscreen (stones & medallions, hearts, wallet/quiver/bomb/seed capacity), OoT side quests (House of Skulltula, Biggoron trade, Happy Mask Shop, Great Fairy spells), a Warps & Age reference page, and OoT local-asset extraction (`extract-assets oot`).
- **Offline UI regression check:** `yarn ui:demo` drives the MM and OoT demo sessions in headless Chromium — no gaming PC required. `tools/ui-check.mjs` remains the live-PC check.
- **Plugins:** games are plugins, sandboxed in QuickJS, built against [`@gameslate/sdk`](https://www.npmjs.com/package/@gameslate/sdk) (`yarn dlx -p @gameslate/sdk gameslate-plugin init` scaffolds one). The core loads, checks and runs them; see [docs/plugin-architecture.md](docs/plugin-architecture.md).
- **Before a deploy:** `yarn verify` (check, build, `ui:demo`); `yarn deploy:chimeraos` refuses a tree or build it didn't pass.

---

## Documentation Index

- [System Architecture & Protocol (v2)](docs/architecture.md)
- [State Extraction & Map Pipeline (v2)](docs/extraction-and-maps.md)
- [Verification, Spikes & Runbooks (v2)](docs/verification-and-runbooks.md)
- [Adversarial Design Review](docs/adversarial-review.md)
- [Game Roadmap: Doom, Quake, Quake II, Black Mesa, Hammerwatch feasibility & todo](docs/game-roadmap.md)
