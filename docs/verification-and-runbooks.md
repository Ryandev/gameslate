# Verification, Pre-Code Spikes & Runbooks (v2)

> **Since 2026-12-05:** every game lives in a plugin repo (`gameslate-n64`, `-idtech1`,
> `-perfectdark`, `-timesplitters2`, `-shipofharkinian`), and each plugin carries its registry data
> (`plugin/registry/games/<id>/`), which the daemon serves at `/registry/games/<id>/`. The
> `gameslate-registry` repo and the in-core `games/` folder are retired; see
> `docs/plugin-architecture.md` (Migration). Where this document says otherwise, it describes
> the design at the time.

> Updated to address findings `C8`, `H8–H10`, `M7–M9`, and `L2` from [adversarial-review.md](adversarial-review.md).

---

## 1. Pre-Code Hardware Verification Spikes (`chimeraos` — Executed 2026-11-26)

Empirical results captured live on `chimeraos` (`$GAMESLATE_PC`):

- [x] **Spike 1 — Ancestor `ptrace` check (`C5`) — PASSED:**
  - `/home` btrfs subvol is mounted `rw,noatime` (**no `nosuid`**).
  - Under default `kernel.yama.ptrace_scope = 1`, an ancestor wrapper (`gameslate-run -> /bin/sh -c -> game`) read `/proc/<grandchild>/mem` cleanly with **zero `sudo`, zero `setcap`, and zero sysctl changes**.
- [x] **Spike 2 — Perfect Dark ELF & Struct Offsets (`H1`) — PASSED:**
  - Both binaries are `ET_DYN` (PIE) with distinct GNU Build IDs:
    - `pd.pal.x86_64`: `0925a5f6e0de10051c35266dac91f2e6771078bd` (`g_Vars` @ `+0x34d9e0`, size `0x600`; `g_Objectives` @ `+0x2c0a40`, size `0x50`; `g_StageNum` @ `+0x2845f0`; `g_StageIndex` @ `+0x24e1e0`).
    - `pd.x86_64` (NTSC): `78eeb068a6707049c30a08e925e643cc3cab9e6c` (`g_Vars` @ `+0x34c000`, size `0x600`).
  - Disassembly of `chrGetDistanceToCurrentPlayer` + `propGetDistanceToProp` confirmed exact pointer chain: `*(g_Vars + 0x298)` (`currentplayer`) → `*(player + 0xd8)` (`prop`) → `prop + 0x10` (`pos.{x, y, z}` `float32[3]`).
- [x] **Spike 3 — Ship of Harkinian AppImage & Saves (`C6`, `H5`) — PASSED (Caught 2 Review Predictions):**
  - Save path is `~/Games/ShipOfHarkinan/Save/file1.sav` (capital **`Save/`**, plain JSON with top-level keys `['sections', 'version']` and `sections: ['base', 'itemTrackerData', 'sohStats', 'trackerData']`). Autosave is **not** enabled by default in `shipofharkinian.json`.
  - Inner binary inside `soh.appimage` is `usr/bin/soh.elf` (`ET_DYN` PIE, `Build ID: 0cd3fd52dd8834afa2fee593e555cb3ea893fab2`). Although `.symtab` is stripped, SoH compiles with `-rdynamic` (`.dynsym` exports **33,821 symbols**), directly exposing **both** `gSaveContext` (`+0x2971da0`, size `0x21c00`) and `gPlayState` (`+0x2999048`, size `0x8`)!
- [x] **Spike 4 — Headless Gamescope (`H9`) — PASSED:**
  - `gamescope` `3.16.9+` supports `--backend headless -W 1280 -H 720` natively on the RX 7600 (RADV Vulkan), spinning up an isolated `gamescope-1` compositor + Xwayland `:2` completely off-screen without touching the TV.
  - Launching `./pd.pal.x86_64 --no-sound --skip-intro --boot-stage 34` booted straight into **Chicago (`StageNum=0x22`, `StageIdx=14`)**, injected `xdotool` `W`-key movement on `:2`, and confirmed live `currentplayer->prop` coordinate changes in `/proc/<pid>/mem`. *(Note: invalid stage IDs like `23` trigger PD's crash dialog cleanly, caught immediately via frame capture.)*
- [x] **Spike 5 — Frame Capture Fidelity (`H8`) — PASSED (Confirmed `x11grab` Black-Frame Trap):**
  - `ffmpeg -f x11grab` against Gamescope's Xwayland `:2` indeed returned a **solid black frame** (`6.4 KB`), proving `H8`.
  - Capturing from Gamescope's **PipeWire output node** (`gst-launch-1.0 pipewiresrc path=<node_id> num-buffers=1 ! videoconvert ! videoscale ! jpegenc`) returned crisp, real OpenGL frames (`960×540` JPEG, `~15 KB`) showing Joanna's Chicago alley view, Falcon 2 (Scope) HUD, and movement right up to the wall.
- [ ] **Spike 6 — Mobile Browser Check (`C2`, `C3`):** Verify `.local` mDNS resolution, HTTP interstitial behavior, and `NoSleep` muted-video wake lock once the minimal `packages/web` shell is running.

---

## 2. The 3-Layer Verification Pyramid

### Layer 1: Sanitized Snapshot Fixtures in CI (`vitest` — <1s, Zero ROMs) (`M9`)
- `gameslate capture` exports minimal struct slices with **raw pointers zeroed out**, size-capped (<16 KB), and scrubbed of any ROM text tables or randomizer spoiler seeds, paired with expected `golden.json` `GameState` outputs.
- CI runs `vitest` across all plugin decoders + validates `gameslate-registry` manifests, SVG XML tag allowlists (`C1`), and `requiresStateSchema` compatibility (`H11`).

### Layer 2: Orientation-Aware Map & Landmark Checks (`M7`)
- Every map layer in `manifest.json` declares **≥3 non-collinear landmarks** (`spawn`, `door_a`, `door_b`) plus a `turn_right` heading fixture.
- CI asserts:
  1. All projected landmarks land within the SVG `viewBox` and target room polygon.
  2. **Signed triangle area** in SVG space matches expected handedness (catching mirrored axes and 180° flips that 2-point checks miss).
  3. Clockwise in-game rotation produces clockwise SVG arrow rotation (`headingSign`).

### Layer 3: Safety-Interlocked Closed-Loop Harness (`tools/verify-loop`) (`C8`, `H8–H10`, `M8`)

Because `/dev/uinput` is global across the Linux kernel and the primary Gamescope display is wired to the TV, `tools/verify-loop` enforces **mandatory safety interlocks**:

1. **Pre-Flight Abort Interlocks (`C8`):**
   - Refuses to start if `bluetoothctl devices Connected` is non-empty, any physical `/dev/input/js*` is present, any non-harness game process is running, or home automation reports the TV active — unless explicitly overridden.
   - Verifies active seat `uaccess` ACL on `/dev/uinput` (`H10`) and cleans up only its own spawned PGID via `trap`.
2. **Isolated Execution (`H9`, `H10`):**
   - Runs the game inside an isolated **nested headless Gamescope** instance (`gamescope --backend headless -W 1280 -H 720 -- ...`) outside Steam.
   - Prefers display-scoped keyboard/mouse input (`xdotool` against the nested Xwayland display); when virtual gamepad input is needed, assigns a dedicated custom VID/PID paired with `SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT`.
   - Accounts for 50 Hz PAL vs 60 Hz NTSC tick rates by asserting directional deltas and frame counts (`lvframenum`) rather than wall-clock distances.
3. **Deterministic Gates + Advisory Visual Composites (`M8`):**
   - Automated pass/fail gates rely strictly on **deterministic assertions** (memory state deltas, signed heading change, and OCR on HUD stage/objective text).
   - Downscaled side-by-side JPEG composites (`[Live Game Frame] | [Rendered Map + Arrow]`) are saved (auto-rotated to protect disk space) as human/agent review artifacts, never as flaky LLM CI gates.

---

## 3. Contributor & Agent Runbooks

### Runbook 1: Decomp / Open-Source Port (`Perfect Dark`, `Ship of Harkinian`)
1. Resolve `/proc/<pid>/exe` → record `build-id` and `ET_EXEC` vs `ET_DYN`.
2. Generate `(buildId, region)` struct offset JSON from upstream C/C++ headers (`offsetof()` probe) or connect to cooperative state socket.
3. Implement `phase` detector + seqlock frame-counter read + plausibility bounds check.
4. Author simplified schematic room SVGs + `rooms[]` layer mapping + ≥3 non-collinear landmarks in `gameslate-registry`.
5. Run `tools/verify-loop` (headless), verify deterministic assertions + composite JPEGs, and commit sanitized Layer-1 fixtures.
6. Author flag-gated 3-tier hint nodes in `hints.json`.

### Runbook 2: Emulator Game (`RetroArch`, `PCSX2`, `RPCS3`)
1. Confirm emulator IPC is bound strictly to `127.0.0.1` (`M11`).
2. Map ROM serial/hash (`romIds`) and adapt guest-RAM offsets from RetroAchievements Rich Presence definitions.
3. Add room-first schematic map (or ≥4-point least-squares calibrated map with RMS check), verify via `verify-loop`, and export fixtures.

### Runbook 3: Closed-Source Single-Player PC Game
1. Verify game has **zero** kernel/user-mode anti-cheat (consult denylist first).
2. Prefer save/log diffing (`fs.watch` on directory with debounce) tagged `{ source: "save", asOf }`; if live RAM is required, match strictly by PE/ELF `build-id` + AoB signature with plausibility gates.
