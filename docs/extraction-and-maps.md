# State Extraction & Renderable Map Pipelines (v2)

> **Since 2026-12-05:** every game lives in a plugin repo (`gameslate-n64`, `-idtech1`,
> `-perfectdark`, `-timesplitters2`, `-shipofharkinian`), and each plugin carries its registry data
> (`plugin/registry/games/<id>/`), which the daemon serves at `/registry/games/<id>/`. The
> `gameslate-registry` repo and the in-core `games/` folder are retired; see
> `docs/plugin-architecture.md` (Migration). Where this document says otherwise, it describes
> the design at the time.

> Updated to address findings `C5`, `C6`, `C9`, `H1–H6`, `H12`, `M2`, `M5`, `M6`, and `M11` from [adversarial-review.md](adversarial-review.md).

---

## Part 1: Safe, Build-Verified State Extraction

### 1. Process Privilege & Anti-Cheat Safety (`C5`, `H2`, `H12`)

GameSlate **never** recommends lowering system-wide `kernel.yama.ptrace_scope = 0` on a machine running a logged-in Steam client, and **never** opens handles to unverified or anti-cheat-protected processes.

Extraction channels in priority order:

1. **Cooperative Telemetry Socket (Zero-Ptrace Gold Standard for Open-Source Ports — `H2`):**
   - Both *Perfect Dark* and *Ship of Harkinian* are open-source ports (and SoH already includes external control/Sail infrastructure). Where an existing local socket exists — or via a tiny opt-in `--state-socket` patch — the game emits frame-synchronized JSON/msgpack directly with zero `ptrace` and zero struct offset fragility.
2. **Ancestor Launcher (`gameslate-run %command%`) Under Default `ptrace_scope=1` (`C5`):**
   - Under Linux Yama `ptrace_scope=1`, a parent/ancestor process is permitted by the kernel to read `/proc/<descendant>/mem` without root, `setcap`, or global sysctl changes.
   - Configured via Steam `LaunchOptions` / Chimera `params` (preserving the exact shortcut `cmd` string so Chimera/Steam shortcut CRC AppIDs and artwork are never orphaned!).
3. **Strict `build-id` Identification & Anti-Cheat Denylist (`H5`, `H12`):**
   - Processes are matched by resolving `/proc/<pid>/exe` (which pierces AppImage FUSE mounts like `/tmp/.mount_*/usr/bin/soh.elf`) and reading the ELF `.note.gnu.build-id` (or PE checksum/SHA-256 on Windows).
   - **Never match by `SteamAppId` alone** (e.g., *TimeSplitters 2 Redux* runs inside *Homefront* `223100`).
   - On Windows (as built, `docs/specs/windows-memory.md`): processes are listed from a Toolhelp snapshot, which opens none, and only a known emulator (RetroArch, DuckStation), or a PC game on the core's own list once the player has said yes to that game (`docs/specs/windows-games.md`), is opened, with `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`. The plan was: discovery uses `PROCESS_QUERY_LIMITED_INFORMATION` only; `ReadProcessMemory` (`koffi` side-by-side in a signed zip/installer, never packed into an unsigned trainer-like SEA binary — `M2`) only runs against explicit `build-id`-matched single-player binaries and refuses a maintained anti-cheat denylist (EAC, BattlEye, Vanguard, VAC titles).
4. **Emulator Localhost IPC (`M11`):**
   - Guest console RAM is read strictly via localhost-bound (`127.0.0.1`) RetroArch UDP (`READ_CORE_MEMORY` only — write commands structurally disallowed in client code) or PCSX2/RPCS3 PINE sockets.

---

### 2. Defeating Struct Drift, Torn Reads & Stale Saves (`C6`, `H1`, `H3`, `H4`)

#### Build-ID Offset Tables (`H1`)
ELF `.symtab` symbols (`g_Vars`, `gSaveContext`) give a struct's *base address*, not field offsets inside `struct player` across rolling `ci-dev-build` releases or `PAL` vs `NTSC` `#ifdef` builds:
- Plugins store field offset tables keyed by `(buildId, region)` (e.g. `pd-pal-514bf7a.json`), generated automatically in CI using `offsetof()` against upstream port headers.
- If a user runs an unrecognized `build-id`, the plugin reports `unsupported_build` cleanly instead of emitting silent garbage coordinates.

#### Phase Gating, Pointer Bounds & Seqlock Reads (`H3`, `H4`)
During boot, menus, cutscenes, and stage transitions, pointers like `g_Vars.currentplayer->prop` can be `NULL` or point into recycled pool memory:
1. **Explicit Phase Model:** Plugins decode global phase (`title | menu | loading | cutscene | in_stage | paused`) first. Player/objective pointers are dereferenced **only** when `phase === "in_stage"` after 3 consecutive ticks of monotonic frame counter progression.
2. **Pointer Range Validation:** Every pointer is checked against `/proc/<pid>/maps` readable ranges (using `bigint` addresses) before `pread`.
3. **Seqlock Double-Read:** Read `frameCounter` → read struct payload → re-read `frameCounter`. Discard sample if the frame ticked mid-read; require 2 consecutive identical samples before emitting discrete inventory/objective changes.
4. **Plausibility Gate:** Reject NaN/infinite floats, coordinates outside stage world bounds, or unknown enum IDs.

#### Live RAM vs Save-File Provenance (`C6`)
- *Ship of Harkinian* only writes `.sav` files on explicit saves/game-overs (not on live item pickups).
- **RAM (`gSaveContext` + `gPlayState`) is the primary live source** for inventory, flags, current scene/room, and coordinates.
- Directory-watched `.sav` files (debounced 250 ms with retry on partial write) are used only for cold-start "last saved state" bootstrap and explicitly tagged `{ source: "save", asOf: mtime }` in the UI.

---

## Part 2: Schematic Maps, Room-First Layers & Alignment (`C9`, `H6`, `M5`, `M6`)

### 1. Simplified Schematic SVGs in Separate `gameslate-registry` Repo (`C9`)
Rather than dumping raw ROM vertex/display-list meshes verbatim into the engine repo:
- Maps live in the separate **`gameslate-registry`** repository as **simplified architectural schematic SVGs** (clean room polygons, corridors, and doorway ticks — 3–15 KB per layer), authored using collision/walk-trace references + Ramer–Douglas–Peucker polygon simplification (`tools/map-author`).
- Separate variants are keyed by `(gameId, variant, locationId)` so *Ocarina of Time* **Vanilla** and **Master Quest** dungeons have distinct maps and hint graphs.

### 2. Room-ID-First Layer Selection (Not Naive Y-Slicing — `H6`, `M6`)
Global `Y`-band slicing breaks on ramps, spiral towers (*Water Temple*, *dataDyne Central*), and split-level rooms:
- Both *Perfect Dark* (player `prop->rooms`) and *OoT* (`roomCtx.curRoom.num`) expose the authoritative **current `roomId`** at runtime.
- Floor layers in `manifest.json` map **`rooms: number[]` first**, using `yRange` only as a tiebreaker inside multi-level single rooms, with **500 ms hysteresis** so stairs never flicker:
  ```json
  {
    "id": "chicago-streets",
    "name": "Streets & Alleys",
    "rooms": [1, 2, 3, 4, 7, 8],
    "yRange": [-400, 300],
    "svg": "maps/chicago-streets.svg",
    "affine": [0.125, 0.0, 512.0, 0.0, -0.125, 512.0],
    "headingOffsetDeg": 180,
    "headingSign": -1
  }
  ```
- **`headingSign: 1 | -1`:** Explicitly corrects handedness inversion between 3D world yaw and 2D y-down SVG coordinates so right turns never rotate the map arrow left.

### 3. Least-Squares Multi-Point Calibration (`M5`)
For community maps aligned via the built-in Dev Calibrator:
- Requires **N ≥ 4 non-collinear landmarks** (instead of 3), computing a least-squares 2D affine fit and displaying **per-point RMS pixel error** + collinearity warnings so distorted/non-scale artistic maps are caught immediately (falling back to discrete **Room-Node Pinning** or the **Live Breadcrumb Canvas**).
