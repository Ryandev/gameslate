# Driving an emulator for verification

Status: proven live on 2026-11-30 (Mario Kart 64, Star Fox 64, Majora's Mask in Gopher64), and
shipped as `mabel drive`.

```sh
mabel drive peek <pid> 0x800dc50c:4 0x800dc5a0:2   # guest values, read with the game frozen
mabel drive frame <pid> screen.png                 # what the game drew, from RDRAM
mabel drive press Return 120 Shift_L 9000          # keys (with hold times) into the focused window
mabel drive freeze <pid> / thaw <pid>
```

Its first real run found a bug a save state wouldn't have: at the start of a race Mario Kart's
lap counter reads -1, and the plugin said lap 0 under a HUD showing LAP 1/3.

## Why

A plugin's reads are verified when a known moment of the game reads correctly. Last night's
`verify-mabel-plugin` skill assumed a person makes a save state at that moment. An agent has
to reach the moment itself:

1. pause the game;
2. read what the plugin reports;
3. read what's on screen;
4. compare;
5. resume, press buttons, wait;
6. repeat.

## What works

| Step | How | Notes |
|---|---|---|
| **Pause / resume** | `SIGSTOP` / `SIGCONT` on the emulator process | Exact and emulator-independent. Memory stays readable through `/proc` while it's stopped. |
| **Read the plugin's state** | A local daemon (`MABEL_PLUGINS_DIR=<plugin>/dist`) and its WebSocket | The real attach path, unchanged. |
| **Read the screen** | The frame the game drew, from RDRAM | libultra's `__osViCurr` points at the video context, whose `framep` (+4) is the framebuffer (RGBA5551, 320×240). It works whatever the emulator's window does: a WSLg grab of a GPU surface comes back black. Before libultra sets up video (Mario Party's first frames) there is no context: the snapshot then has no `screen.png`, and BizHawk's own `bizhawk.png` stands in. |
| **Find `__osViCurr` without symbols** | Scan the first 4 MB for two adjacent words pointing at contexts 0x30 apart, just before them, each holding a framebuffer pointer | One unique hit in all three games. It matched the MK64 symbol map, and found SF64 and MM, which have no usable map. |
| **Press buttons** | XTEST key events into Gopher64's window (its keys are SDL scancodes: Start = Return, A = Left Shift, B = Left Ctrl, Z = `z`, stick = arrows, d-pad = `w` `a` `s` `d`, C buttons = `i` `j` `k` `l`; from `~/.config/gopher64/config.json`. Some menus read only the d-pad: Kirby 64's ignore the stick) | Drove MK64 from the title to a Grand Prix race, and SF64 from the title to Corneria. |

**Keys go to whichever window has the keyboard.** On 2026-11-30 a person alt-tabbing away from
the emulator during a run received Return, arrow and Shift presses in their own window, and the
route then misread the game's menus. `drive press --pid` now checks, before every key goes down
and every 200 ms while one is held, that the focused window is the emulator's (or inside it). If
it isn't, a press waits up to 30 s ("click it"), and a held key is let go at once and the run
stops. Under WSLg a Windows app in front leaves X with no focused window, and the emulator can't
take focus back by itself, so click the emulator once when it opens and leave it in front.

### Press buttons without focus

An unattended WSLg run never gives the emulator the keyboard, so XTEST routes stop at the first
key. RetroArch's network RetroPad takes buttons over UDP instead: start RetroArch with an appended
config of `network_remote_enable = "true"`, `network_remote_enable_user_p1 = "true"` and
`pause_nonactive = "false"`, and press `pad:<BUTTON>` keys (`pad:START 120 pad:B 6000`;
`packages/drive/src/common/retroarch-pad.ts`). With mupen64plus-next, RetroPad B is the N64's A.
On 2026-12-01 this took Mario Kart 64 and F-Zero X from the title to a Grand Prix race with
nobody at the machine. Sticks go the same way: `pad:LSTICK:<x>,<y>` (and `RSTICK`), each -1..1,
sent as RETRO_DEVICE_ANALOG messages (input_remote.c stores them as int16 per axis).

The first proof used a git-ignored harness and a Python `ctypes` key presser. Both are replaced
by `mabel drive`.

## Replaying a TAS to known moments

Tried on 2026-12-01 with Yoshi's Story (US) and Bobmario511's 100% work-in-progress `.bk2` from
TASVideos (BizHawk 1.8.1, Mupen64Plus core), in RetroArch 1.22.2 + mupen64plus-next
(`stable-cores`), unattended. **The tool works; that movie doesn't stay in sync.** Every menu
choice lands (Story Mode, page 1 "Treasure Hunt", the Lucky Fruit roll stopped on the melon,
green Yoshi), but in 1-1 Yoshi dawdles, takes hits (petals 8 → 2) and has 4 fruit by frame
8310, which no 100% run does. The stick is the likely cause: the movie holds it at ±127/−128
on 993 of those frames, this core can send ±119 at most, and the game reads the raw value
(below). A run made with a different clamp (±79) diverged again, differently. So: use the
replay's snapshots to find addresses by diffing real events, never as "frame N is event X".

```sh
mabel drive tas <movie.bk2> <rom.z64> 2440,4000,6000 \
    --retroarch ~/Apps/emulators/RetroArch-Linux-x86_64/RetroArch-Linux-x86_64.AppImage \
    --core ~/Apps/emulators/stable-cores/mupen64plus_next_libretro.so [--port 55361]
mabel drive ra --port 55361 READ_CORE_MEMORY 800f9390 4   # while one is paused
```

Each frame gets a snapshot in `~/.cache/mabel/snapshots/<rom sha1>/<movie>/<frame>/`:
`core.state` (RetroArch's state file), `save.srm` (EEPROM), `rdram.bin` (8 MB, big-endian,
offset = guest address − 0x80000000) and `screen.png` (drawn from RDRAM). Snapshot X is the
game after movie frames 0..X−1. A later run starts from the nearest usable snapshot, so "replay
to X once, then X to Y" costs only X to Y (resumed runs matched a straight run from power-on
byte for byte outside the framebuffers). Diff two `rdram.bin` files around an event to find
what changed. The movie and the snapshots are other people's work and game data: fetch the
movie on demand, keep both out of every repo.

How it works, and the traps found on the way:

- **Input is a RetroArch replay**, not the network RetroPad. 1.22.2's RetroPad takes one UDP
  message per frame (one button or axis), so a frame changing three controls can't be sent. A
  replay (`bsvmovie.c`) answers every input call of a frame from a table, so the conversion
  (`drive/retroarch-replay.ts`) is exact for buttons: the RetroPad mask and each button (the
  stable core asks button by button: with only the mask no press arrived, and the "TAS" was
  really the attract-mode demo). mupen64plus-next runs with `alt-map` ("Independent C-button
  Controls"), so each C button is a RetroPad button of its own (R, L, A, X; N64 R and L move to
  R2 and Select) and a frame can hold C Left with C Right, as Pokémon Stadium's 5014S does on 5
  frames; parallel-n64 keeps them on the right stick, one way per axis, so a movie holding
  opposite C buttons is refused there before launch, naming the frames, unless `--opposite-c
  allow` sends them as neither (input the movie never recorded: prove sync past them). Checked
  on 2026-12-08: 5014S replayed with alt-map to frame 76000, past its opposite C frames, and
  its 123 snapshots from 900 to 74000 against the default map's: 38 identical byte for byte,
  the rest 26 to 1286 bytes apart, all in what read as 16-bit pixel buffers (0x8025D000-0x80262FFF,
  0x8032B000-0x8033FFFF, 0x8039B000-0x803A8FFF, 0x803C1000-0x803F3FFF), and back to identical
  from 27500 to 39000 and 42000 to 55000, so no desync. The stick goes as
  `round(v × 32768 / 120)`, exact for |v| ≤ 119 with core options `astick-deadzone = 0` and
  `astick-sensitivity = 150` (its maximum); further out is clamped and counted. That matters:
  Yoshi's Story saturates its steering at 67 (`pad_correct_stick`) but sums each frame's raw
  change into its `press` stick (0x80074A68), and replaying one stretch at 67 instead of 79
  left Yoshi elsewhere. A snapshot whose play clamped the stick or sent opposite C buttons as
  neither carries `inexact.json` (`{ clamped, oppositeC, firstFrames }`, counted from power-on and
  carried into snapshots resumed from it), and a later run that returns it from the cache logs it again.
- **parallel-n64 sends the stick exactly, but its timing is off.** `--core
  …/parallel_n64_libretro.so` (also in `stable-cores`) has 200% sensitivity, so −128..127 all
  arrive unchanged: replayed to frame 1560, the pad struct at 0x800F9390 reads stick 0x7F (127)
  and, a frame after the movie's single 45, 0x2D. Zero frames clamped in the whole movie
  (mupen64plus-next: 21319). But it boots slower: the game's own frame counter (0x800F7F78)
  is 27 game frames behind mupen64plus-next's by movie frame 700 with glide64 and the HLE RSP
  (188 behind by frame 1640 with angrylion), so the movie's A at frame
  1614 (pick the level) doesn't take, and the run then picks the banana and light blue Yoshi
  (with angrylion and its LLE RSP) or the melon and a different Yoshi (with glide64 and the HLE
  RSP, matching BizHawk's settings; its frames don't reach RDRAM). It can't resume from a
  snapshot either (its state failed to load as a replay's start), so every run plays from
  power-on. Neither core replays this movie in sync.
- Old BizHawk movies also have "A Up/Down/Left/Right" columns: the
  stick at ±127.
- **Every stretch is a fresh RetroArch** launched with `-P <replay>`: a replay pauses RetroArch
  when it runs out, so the run stops on the exact frame. Starting a replay inside a running
  RetroArch (`PLAY_REPLAY_SLOT`) misread valid files and then crashed it. Resuming from a
  snapshot uses a version-2 replay, which carries the core state as its first checkpoint.
- **RetroArch 1.22 reads a version-1 replay's frames from byte 40, not 24** (found 2026-12-07,
  1.22.2 Git 69a4f0e; master unchanged that day). `bsv_movie_reset_playback` (input/bsv/bsvmovie.c)
  reads the 40-byte version-2 header for every version and seeks back to byte 24 only when a v1
  header carries a state, so a power-on replay (state size 0) lost its first 16 bytes. Movies
  idle at power-on lost four idle frames, silently: every input landed four frames early and the
  run stopped four frames short (Yoshi's Story's runs of 2026-12-01 included). Pokémon Stadium's
  5014S holds the stick from frame 0, so its 12-byte frames were read mid-frame and RetroArch
  stopped on "[Replay] Invalid replay token 0x0". `encodeReplay` now pads the v1 header with 16
  zeros to byte 40; a RetroArch that reads from 24 would meet a 0 token, and `drive tas` stops
  with a message naming this. Snapshots made before the fix sit under another directory
  (`SNAPSHOT_GENERATION` in tas-run.ts), so no run resumes from them. With the padding, 5014S
  played 0..1569 from power-on and 1570..1599 resumed, with no replay error.
- **RetroArch runs one frame with no input before a replay takes over.** From power-on that's
  harmless (the game reads no pad for its first ~400 frames); resuming, it stands in for the
  movie's next frame, so a run resumes only from snapshots at frames the movie leaves idle (a run
  to a frame that holds input stops at the last idle one on the way).
- **Resets are not replayed yet**: `planTasRun` refuses to cross one. RESET needs
  `quit_press_twice = "false"` (otherwise one network RESET silently does nothing); then a state
  taken in the frames after it hung the core when resumed (the console's NMI was still pending),
  and after one FRAMEADVANCE RetroArch ignored SAVE_STATE, so there was no exact way to step past
  the reset and keep a snapshot. The CPU's Count register advances 811092 a frame in Yoshi's
  Story, a frame clock, but a soft reset moves it.
- **The screen**: GLideN64 never copied frames to RDRAM and RetroArch's own screenshots came back
  black under WSLg, so the tool sets **angrylion** (software, draws into RDRAM): the frame is in
  every state. RetroArch's `READ_CORE_MEMORY` reads RDRAM while it's paused (words come back
  little-endian, `drive/src/n64/core-memory.ts` swaps them); avoid `GET_STATUS`, which crashed it.
- **The emulator setup is part of sync**: the movie's sync settings say Core 2 (dynarec), PakType
  1 (`NO_PAK` in BizHawk's enum), Rsp 0 (HLE), VideoPlugin 2 (Glide64mk2). The tool sets the
  dynarec and no pak; angrylion forces the LLE parallel RSP, and the 2014 mupen64plus and
  today's mupen64plus-next differ in ways no option reaches. Snapshots are kept per set of core
  options. The tool writes its own RetroArch config and core options in
  `~/.cache/mabel/retroarch/`, so the player's are untouched, and runs one RetroArch at a
  time there (two runs at once would share its files).

## Replaying a TAS in BizHawk (its own emulator)

Nearly every TASVideos N64 movie is a BizHawk `.bk2`; of the 105 published, 21 are on 2.9.1 or
later, and 8 of those name the Ares64 core in their header (`Core`), the rest Mupen64Plus.
Replaying in the movie's own emulator is the only way to stay in sync (RetroArch's cores drifted,
above). `mabel drive tas <movie.bk2> <rom> <frames> --emulator bizhawk` reads `emuVersion`
from the header, installs that BizHawk (official TASEmulators/BizHawk release) into
`%LOCALAPPDATA%\Mabel\emulators\BizHawk-<version>`, and runs it with `--movie` and a
generated `--lua` script that writes RDRAM, a state and a screenshot at each frame, then exits.
`--watch 0x8016e0a4:4,0x8016d6a4:4` also snapshots whenever one of those values changes (a
stage, a game state) and at the movie's end, so stage starts needn't be known in advance; the
script's log of every change is kept beside the snapshots (`bizhawk-log.txt`). `--bizhawk
<version>` runs another build when the movie's own can't run here.

A run (and `drive m64`'s pass) refuses to start while any EmuHawk is running, and names its PIDs:
two hung EmuHawks from earlier runs once kept WSL's interop timing out (`UtilAcceptVsock: accept4
failed 110`). It never stops one itself, as it may be the player's. If a failed run can't stop
its own BizHawk, the error adds the PID and the `Stop-Process` to end it to why the run stopped, and the snapshots it took are still kept.

A run that stops early (BizHawk closed, a stall, the two-hour limit) keeps the snapshots it took
and names the last one. `--resume <frame>` carries on from that snapshot's BizHawk state instead
of replaying the movie from frame 0. The script checks the state landed on that frame inside the
movie, and stops loud if not. Only frames after the kept one can be asked for (earlier ones are
refused, not skipped), and only on BizHawk. A stopped run files its log with its snapshots; a
resumed run's log goes beside it as `bizhawk-log-from-<frame>.txt`, and the snapshots it takes
replace those of the same frames. A rerun without `--resume` starts from the beginning.

Under load, WSL itself fails now and then (2026-12-07): a read of the run folder over the 9P
mount of C: returns EIO, or an interop call is lost. A read is retried on EIO or EAGAIN only
(five tries, a second apart); any other error stops the run as before. When the tool still can't
see the run (the retries ran out, or Windows can't be asked whether BizHawk lives), it stops
watching but leaves BizHawk playing: the error, and the line printed as BizHawk starts, name the
run id, its folder (`%LOCALAPPDATA%\Mabel\runs\<id>`), the PID and its `Stop-Process`. Once
`done.txt` is in that folder, the same command with `--collect <id>` files the run's snapshots.
The run's `run.json` records what it was started for (snapshot folder, `--resume` frame, PID), so
collect refuses another movie's run or a `--resume` it wasn't started with, names the log as the
run would have, and deletes the input copies only after filing and once that PID has exited. An
unfinished run files the snapshots taken so far and fails.

A movie made for Jabo (`VideoPlugin` 3 in its `SyncSettings.json`, common on BizHawk 1.x) is
refused: BizHawk 2.x has no Jabo and would stop at a dialog before the script ran. `--video
gliden64` (or `angrylion`) replays a copy using that plugin instead, with every other file of the
movie unchanged, and files its snapshots apart from the original's. The plugin only draws the
frames, but a different one can still cost sync, so check the counts still rise (below).

On Windows 11 24H2 the 1.x dynarec (`Core` 2) sits at frame 0: the script's log stops at
`frame 0` (5014S) or before it, the run stops after 10 minutes, and when its log never passed
frame 0 the error names the fix. `--cpu interpreter` replays a copy on `Core` 1, alone
or with `--video` (Banjo-Kazooie's 3260M and Pokémon Stadium's 5014S both needed both).

Run the bundled CLI, `node dist/mabel.mjs drive …` (after `yarn build`):
`packages/daemon/dist/cli.js` imports the sdk's TypeScript sources and stops at
`ERR_MODULE_NOT_FOUND`. Movies from BizHawk 2.10+ list the stick as `#P1 Y Axis|P1 X Axis`
(Kirby 64, TASVideos 7288M); the reader takes each axis by its LogKey name.

**Proven on 2026-12-01: Star Fox 64 "Main Game" (TASVideos 7190, BizHawk 2.9.1)** replays in
sync end to end, minimized, in about 30 minutes: `--watch 0x8016e0a4:4,0x8016d6a4:4` (stage,
game state) snapshotted each stage start; BizHawk's mission cards read Mission No. 1-6 in the
published route (Corneria, Meteo, Katina, Sector X, Sector Z, Area 6, then Venom 2 and
Andross), our sf64 decoder's stage counter matched them, and at the movie's last frame (the
escape, 202512) the HUD and the decoder both read ×3 lives and 14 hits. Loading the Katina
snapshot's state during playback and playing to the next stage start gave RDRAM identical to
the full run's (0 bytes differ).

**Tried on 2026-12-03: Donkey Kong 64 "no levels early" (TASVideos 7165S, BizHawk 1.12.1).**
- **Two controllers.** The movie connects P2 and presses Start on it, so the reader takes player 1 and
  counts the frames other controllers are used (175). The RetroArch replay drives only player 1, so it
  refuses such a movie; BizHawk plays the movie itself.
- **The dynarec stalls.** On 2.9.1 the movie's own `Core` 2 sat at frame 0 for an hour. The script's
  heartbeat logged "frame 0" on every advance (1.1 million lines), so the log grew and the stall
  watchdog never fired; it now logs once per frame count. A copy with `Core` 1 ran at about 6300
  frames a minute and stayed in sync through the Training Grounds and its barrels, then
  lost a life and reached the game over at frame 10031. Use it up to there.
- **Watch snapshots land on the load frame.** A `--watch` on the map fires on the frame the map
  changes, when the screen is black and the player isn't placed. To see the map, replay again
  with target frames a few hundred frames after each change; resumed runs start from the nearest
  snapshot.

**Proven on 2026-12-03: Mario Party "Mini-Game Island" (TASVideos 6114S, BizHawk 2.2.2).** Replayed on
2.9.1 with `Core` 1 to its end (frame 125885). With `--watch` on the overlay id, its 268 snapshots
put 40 mini-games at their own place. A snapshot before libultra sets up video (frame 23) has no
`screen.png`, only BizHawk's screenshot.

**Which of the N64 packs a TAS can check** (TASVideos, 2026-12-03). The tool replays BizHawk
movies; a mupen64-rr movie (`.m64`: Diddy Kong Racing, GoldenEye, most of Super Mario 64) is
converted first (`drive m64`, below).

| Pack | Movie | BizHawk | Notes |
|---|---|---|---|
| Mario Party 3 | 5662M "Story Mode" (8696S) | 2.9.1, `Core` 1, from save RAM | proven; named Story Mode progress |
| Super Smash Bros. | 6069M 1P Mode | 2.9.1 | proven (2842M is an `.m64`) |
| Kirby 64 | 7288M "all shards" | 2.11 | |
| Star Fox 64 | 7190 "Main Game" | 2.9.1 | proven |
| Harvest Moon 64 | 7268M "Marriage" | 2.6.2 | |
| Banjo-Kazooie | 3260M "100%" | 2.9.1, `Core` 1, `VideoPlugin` 4 | proven to Freezeezy Peak (frame ~312000 of 431515) |
| Donkey Kong 64 | 7165S "no levels early" | 1.12.1 | in sync to frame ~10000 |
| Mario Party | 6114S "Mini-Game Island" | 2.2.2 | proven |
| Mario Kart 64, Paper Mario | 3243M; 2818M, 3506M | 1.9 to 1.11 | old: prove sync |
| Quest 64, Wave Race 64, Conker, Dr. Mario 64 | none | | live runs only |

### mupen64-rr movies (`drive m64`)

```sh
mabel drive m64 <movie.m64> <rom> --out movie.bk2   # one BizHawk 2.9.1 pass
#   --inexact allow   keep a .bk2 some of whose reads can't get their sample (then prove it syncs)
mabel drive tas movie.bk2 <rom> 5000,10000 --emulator bizhawk
```

A `.m64` holds one sample per controller read, a `.bk2` one input per frame. The pass runs the
game in BizHawk: before each frame it sets the next unread sample, and after it counts the reads
the frame made (`event.oninputpoll`), so a frame that read nothing keeps the sample for the next.
The frames it played become the `.bk2`. A sample of exactly 0xC000 is mupen64-rr's movie reset,
which reloads the ROM (`vr_reset_rom` in mupen64-rr-lua's `VCR.cpp`) at the read that takes it:
the pass plays on the frames that read nothing, then replays the first frame that reads from a
savestate as a power cycle, which RetroArch replays can't do. A pass with no ROM loaded after
120 s, or a movie with no samples, is an error. The ROM must match the movie's CRC1 and
country (a Japanese movie needs the Japanese ROM: Smash 2842M and SM64 7239M are). Only
player 1 with no pak, from power-on, is read.

Whether the result syncs depends on the game reading the pad as it did under mupen64-rr:

- **Yoshi's Story 1982M (in sync to frame ~23000 of 38402):** it reads the pad every frame
  under both emulators (38169 samples over 38380 VIs), and the conversion plays through Story
  Mode's first pages and the first power cycle. After the second, the menu lands on Trial Mode:
  the authors reset "right after the score menu" because the game saves there, and the save
  under BizHawk evidently lands a few frames differently. A reset timed to a save is the limit.
  Holding each reset to the game's next read changed nothing here (the game reads every frame,
  so the power cycles land on the same frames 5204 … 30207), and the conversion needs
  `--inexact allow`: frames 25515 and 27972 each read two different samples.
- **F-Zero X 2467M (desyncs at boot):** BizHawk's core reads the pad all through the boot logo,
  which mupen64-rr 8 didn't, so the movie's logo-skip mash is spent before the title takes
  input, and the title-screen code (one button a read) never lands.

The pass reports how many frames read the pad twice and were meant to see two different
samples: BizHawk holds one input a frame, so those are where a desync can start. With any, it
doesn't write `--out` unless `--inexact allow` says to, but keeps the pass's result beside it as
`<out>.inexact.bk2`: the pass takes as long as the movie (40 minutes for Rocket's 1533M), so
accepting it is a rename, not a second pass.

**Tried on 2026-12-03: Banjo-Kazooie "100%" (3260M, BizHawk 1.10).**
- **No Jabo in 2.x.** The movie asks for the dynarec (`Core` 2) and Jabo (`VideoPlugin` 3). BizHawk 2.x has no Jabo, so on 2.9.1 it stopped at a dialog and the script never started.
- **The copy that ran** had `Core` 1 and `VideoPlugin` 4 (GLideN64). It played to the end, frame 431515, and held sync to about frame 312000: seven worlds, 700 notes, 75 jiggies. Then Banjo lost a life in Wozza's Cave and wandered Freezeezy Peak to the end. Look for the last frame where a run's counts still rise: the movie ends anyway.
- **Screenshots.** GLideN64 left most of BizHawk's own screenshots black, so judge frames by `screen.png`, which is drawn from RDRAM.
- **Resets.** The movie resets the console, and the emulator clears RAM there: those frames' dumps are all zeros. They're filed as reset frames with no screen. A run whose every dump is empty fails, because that means the script read the wrong memory.

**Choosing a movie.** Prefer, in order: (1) glitchless, "100%" or standard categories that
play the game as intended (levels, menus and the ending are the states Mabel snapshots);
(2) the newest BizHawk version; (3) the default core and plugin. Avoid ACE, wrong-warp and
"game end glitch" categories: they skip content and are timing-fragile. Read the submission
text (`tasvideos.org/<n>S`) for sync steps: Star Fox 64's RTA-timed 7400 "fully syncs on
BizHawk 2.11.1" only after a TAStudio save-and-reload ritual, and a plain replay of it reached
game over (lives lost at the Corneria boss from frame 20000), so the glitchless "Main Game"
7190 (2.9.1, no stated steps) is the one to use.

- **Windows only.** BizHawk's Mupen64Plus core throws on Linux from 2.9.1 (`N64.cs`), and the
  Linux builds before that ship only its Windows DLLs. Linux 2.11.1 runs under Mono 6.8 but
  loads N64 ROMs with that core first and shows "N64 load error" dialogs.
- **Launch through WSL's loader.** Ubuntu's mono-complete registers a `cli` binfmt handler that
  claims every `.exe` (`run-detectors: unable to find an interpreter for …powershell.exe`).
  `/init /mnt/c/…/powershell.exe -NoProfile -Command …` reaches Windows regardless; the tool
  starts EmuHawk with `Start-Process -PassThru`, watches its PID, and `Stop-Process`es exactly it.
- **Arguments reach Windows without a shell.** The tool builds the `Start-Process` command with
  every value as a single-quoted PowerShell string (`'` doubled) and passes it as one argv entry.
  A hand-typed launch from bash once dropped the apostrophe in "Yoshi's Story", and BizHawk
  opened with no game and no error.
- **Which BizHawk**: the movie's own version (`emuVersion`), or 2.2.1 for older movies.
  `--lua` arrived in 2.1.1, but 2.1.1's ArgParser lowercases the ROM argument (`ToLower()`),
  which a case-sensitive path can't survive; 2.2.1 keeps its case. Yoshi's Story's movie is
  1.8.1.
- **BizHawk 2.2.1's Mupen64Plus/Glide64mk2 heap-crashes on Windows 11 24H2 (0xc0000374,
  ntdll)**: without Lua it died in 30 s (APPCRASH in the Application log); with Lua it hung with
  every window hidden. Try newer builds for 1.x movies.
- **Old Mupen64Plus code fails on Windows 11 24H2.** Yoshi's Story's 1.8.1 movie asks for the
  dynarec (`SyncSettings.json` `Core` 2) and Glide64mk2 (`VideoPlugin` 2). BizHawk 2.2.1
  heap-crashed (0xc0000374), 2.3.3 crashed (0xc0000005 in mupen64plus.dll, then in ntdll), and
  2.6.3 and 2.9.1 sat at frame 0. Changing the video plugin alone didn't help; a copy with
  only `Core` set to 1 (the cached interpreter) ran on 2.9.1. **A copy with changed sync
  settings is a deviation and must prove sync**: that one did (melon Lucky Fruit, 30 fruit with
  petals held through 1-1, level clears, every reset crossed), where RetroArch's replay had
  Yoshi losing petals with 4 fruit.
- **No modal boxes**: before every run the tool writes `config.ini` with `LastWrittenFrom`
  (2.3.3+ show a modal "Mismatched version in config file" without it), GDI+ display
  (`DispMethod` 1; 1.9.2's OpenGL path failed with "Error compiling shader") and no sound. If the
  script hasn't written its first line 3 minutes after launch, BizHawk is stopped. The display method doesn't touch
  sync: Star Fox 64's 7400 logged identical lives, hits and shields under GDI+ and D3D11.
- **Out of the way**: BizHawk starts on a Windows desktop of its own (`mabel-drive`), with
  `RunInBackground` on, so its windows never show and can't take the focus from whoever is at the
  laptop: started minimized on the desktop in use, it came to the front for 0.8 s (2026-12-23).
  The desktop goes when BizHawk does. A start WSL dropped and `drive` tries again gives back the
  BizHawk already on that run. Before each run the
  tool empties every `SaveRAM` folder of its BizHawk, so a movie starts from its own save RAM
  (`StartsFromSaveRam`, `MovieSaveRam.bin`) or none, never an earlier run's.
- **Prerequisites on Windows**: .NET 4.8 (Release ≥ 528040), the VC++ 2010 and 2015+ runtimes,
  and the legacy DirectX 9 runtime (`d3dx9_43.dll`, the DirectX End-User Runtime; it needs
  admin, so the user installs it).
- **The ROM and movie are copied into the run folder** and deleted after (BizHawk 2.2.1 opened a
  `\\wsl.localhost\…` ROM but never showed its window). The copies stay on the machine.
- **A script error is silent.** BizHawk shows Lua errors only in its (hidden) Lua console and
  keeps playing. On 2026-12-01 a byte watch (`0x800a4ad0:1`) called `memory.read_u8_be`, which
  doesn't exist (bytes are `read_u8`), and the run sat at "movie PLAY" for 15 minutes; it was
  first blamed on Smash's angrylion setting, and a deviation copy with another video plugin
  stalled the same way. The script now tries its watched reads once and logs `error …` (the run
  fails with it), logs `frame <n>` every 300 frames, and the run stops BizHawk when its log
  hasn't grown for 10 minutes. Before calling a setting broken, look at the log's last line.
- **Windows quirk**: BizHawk can make Game Bar ask "Get an app to open 'ms-gamingoverlay'". It's
  harmless; dismiss it.

## Attract demos in BizHawk or RetroArch (`drive attract`)

```sh
mabel drive attract <rom.z64> 30000 --every 600 --watch 0x800be9f0:4,0x800e0b94:1
#   [--pak none|memory|rumble] [--press <frame>:<button>,…]
#   [--steps "wait 10s, Start, wait 1s, A" | --steps-file <game>-load-save.steps]
#   [--save <file.eep|.mpk|.sra|.fla|.SaveRAM> [--save-order cart|swapped]]
#   [--bizhawk <version>] [--resume <frame>] [--collect <run id>] [--video …] [--cpu …], as tas
```

The gaming PC checks a game from its attract demos (power on, send nothing, sample the state).
When the PC is off, `drive attract` does the same here: it makes a `.bk2` of that many neutral
frames for the ROM (`attract.ts`: its SHA1, BizHawk 2.9.1 unless `--bizhawk`, player 1 alone with no
pak unless `--pak`, the Expansion Pak in, the interpreter `Core` 1 and GLideN64) and replays it as `drive tas
--emulator bizhawk` would, from power-on with empty save RAM (or a `--save`, below). `--every <n>` snapshots each n-th
frame and `--watch` each change (a demo's scene change) and, with a watch, the movie's end; it
refuses a run that would snapshot nothing (no watch, and no `--every` frame inside the run or past
`--resume`), an unknown flag, more than 216000 frames (an hour), and two presses of one button
closer than 5 frames. The
same ROM, length, presses and save make the same movie, so the snapshots land in one folder
(`~/.cache/mabel/snapshots/<rom sha1>/<movie>-bizhawk-2.9.1`) and `--resume` carries on there.
Only a big-endian `.z64` is taken: the movie names the ROM by its file's SHA1.

Demos usually read as a menu or attract phase in a pack, so it may send no position: read the
position from the addresses the pack would use, and say so.

**Boot prompts.** Some games wait at a prompt before the title, and send nothing never gets past
it. Castlevania: Legacy of Darkness (US) warns that no Controller Pak is in without a pak, that it
found no save note of its own on an empty one (`--pak memory`), then shows its Expansion Pak screen
and asks for the resolution: `--press 900:A,1600:A,2100:A` takes the defaults (proceed without saving, low
resolution), and from frame 5016 it plays its demos. Each `--press` holds its button 4 frames;
nothing else is sent. Look at the snapshots' `bizhawk.png` to find the prompt and its frame. The
Expansion Pak stays in: without it RDRAM is 4 MiB and the snapshots refuse the dump.

**Proven on 2026-12-07: Donkey Kong 64 (US)**, 52000 frames: the DK Rap, then three demo rounds
(Jungle Japes, its minecart and map 0x17; the Frantic Factory race, map 0x21 and Japes again;
then the minecart, 0x17 and the race), each round about 17000 frames after the last. Even one
vitest file beside a run lost WSL's interop twice that day; `--collect` filed both runs.

**Not every game has demos.** Conker's Bad Fur Day (US) ran 30000 frames on 2.9.1 (about 9 minutes)
and sat on the "GAME 1" menu from frame 2871 on: the front end's demo state (2) has handlers and
a demo input player, but nothing in the decomp ever sets it. Before a long run, look in the
decomp for what starts the demo.

### In RetroArch (`--retroarch`)

```sh
mabel drive attract <rom.z64> 3600 --every 300 \
    --retroarch ~/Apps/emulators/RetroArch-Linux-x86_64/RetroArch-Linux-x86_64.AppImage \
    --core ~/Apps/emulators/stable-cores/mupen64plus_next_libretro.so
#   [--options <core-options.cfg>] [--port <n>] [--pak none|memory|rumble]
#   [--press <frame>:<button>,…] [--steps … | --steps-file …]
```

For a game BizHawk can't boot: Pokémon Puzzle League (US) waits on its boot HVQM video, which
BizHawk 2.9.1 never plays, so two 30000-frame runs stayed black, while RetroArch got through.
`--retroarch` makes the same `.bk2` a BizHawk run would (`attractMovie`) and replays it as
`drive tas --retroarch` does (above): one RetroArch per stretch, snapshots in
`~/.cache/mabel/snapshots/<rom sha1>/<movie>-<core and options>/<frame>/`, the same folder
`drive tas --retroarch` uses for that `.bk2`, and a rerun starts from the nearest snapshot by
itself. Each `--every` frame is a stretch of its own, resumed from the last (parallel-n64 can't
resume, so each of its stretches plays from power-on: use mupen64plus-next). RetroArch's
input-less first frame (above) moves nothing: the movie is idle there.

It takes `--every`, `--pak`, `--press` and boot recipes. The pak goes into the movie, as for
BizHawk, and every RetroArch replay (`drive tas --retroarch` too) gives the core the pak the
movie's `SyncSettings.json` records for player 1 (`moviePak`, as the core's `<core>-pak1`
option), refusing `--options` that set another; a movie that records none keeps the core's
options. It refuses, saying why, what only the BizHawk run does:
`--watch` (snapshots at set frames only), `--resume` (a rerun resumes by itself), `--collect`,
`--bizhawk`, `--video` and `--cpu` (the core's own options, `n64-cores.ts`, or `--options`), and
`--save`/`--save-order` (a save isn't written into RetroArch's `.srm` yet). `--core`, `--options`
and `--port` without `--retroarch` are refused too.

### Starting from a save, with a boot recipe

Deeper moments than the demos come from a save: `--save` starts the movie from it, and a **boot
recipe** gets from power-on to the loaded file. The rule (the maintainer's): nobody plays by watching the
screen and pressing keys. A recipe is written in advance and followed blind; the screenshots are
read only after the run, to see whether it landed, and the recipe is changed between runs.

```sh
mabel drive attract <rom.z64> 1800 --every 60 \
  --save ~/saves/game.eep --steps-file verify/game-load-save.steps
```

**`--steps` and `--steps-file`** (`boot-steps.ts`) replace `--press` (a run takes one or the
other). Steps run one after another from frame 0: `wait 10s` (seconds at 60 fps, a whole number of
frames: `0.5s` is 30, `0.01s` is refused), `wait 600f` (frames), or a press by the name `--press`
uses: `A`, `B`, `Z`, `Start`, `L`, `R`, `DPad U|D|L|R`, `C Up|Down|Left|Right`, or
`Stick Up|Down|Left|Right` (the stick pushed to 80 of the console's 127, about as far as a real
stick goes). Some menus read only the stick: Bomberman Hero's file screen ignored `DPad D` twice.
A press is held 4
frames and **a wait counts from the end of that hold**, so `wait 10s, Start, wait 1s, A` presses
Start on frames 600-603 and A on 664-667. A run prints `press <button> at frame <n>` for each, to
line up with the snapshots. It refuses an unknown word (`C-down`, `start`, `A+B`), a recipe that
presses nothing, one whose last step ends past the movie, and two presses of one button closer than
5 frames (`A, A` would read as one long press: put a `wait 2f` between).

A recipe file is a step a line (or several split by commas), `#` to the end of a line is a comment,
and blank lines are skipped:

```text
# <Game> (U) 1.0: power-on to file 1 loaded. Proven 2026-12-07 on BizHawk 2.9.1.
wait 10s      # logos and the title's fade-in
Start         # title -> file select
wait 1s
A             # file 1
```

Plugin repos keep them as `verify/<game>-load-save.steps`. A recipe holds the menu path only:
never save contents, game text or anything else from the game.

**`--save`** (`n64-saveram.ts`) puts the save in the movie (`StartsFromSaveRam True` and
`MovieSaveRam.bin`, which BizHawk 2.9.1 hands the core before the first frame: `ProcessSram` in
`MovieSession.RunQueuedMovie`). The save is read from where you keep it and goes into the
temporary movie only, never into a repo. The kinds, by extension and size:

| File | Size | Goes to |
|---|---|---|
| `.eep` | 512 B (4 Kbit) or 2 KiB (16 Kbit) | EEPROM, as it is |
| `.mpk` | 32 KiB (one pak) or 128 KiB (Mupen64Plus's four) | the Controller Paks, as they are; `--pak` becomes memory |
| `.sra` | 32 KiB | SRAM; needs `--save-order` |
| `.fla` | 128 KiB | FlashRAM; needs `--save-order` |
| `.SaveRAM` | 296960 B | the whole save RAM, as BizHawk wrote it |

BizHawk's N64 save RAM (its Mupen64Plus fork: `pif.c` `save_saveram`/`load_saveram`, size
`kSaveramSize` in `mupen64plusCoreApi.cs`, tag 2.9.1) is one buffer: EEPROM 0x800 bytes at 0, the
four paks 0x8000 each at 0x800, FlashRAM 0x20000 at 0x20800, SRAM 0x8000 at 0x40800. EEPROM and the
paks are in the cartridge's byte order. FlashRAM and SRAM are kept as the host's 32-bit words
(`sram[i ^ S8]`, `flashram[i ^ S8]`, S8 = 3 on x86), so each 4-byte word is reversed. A `.sra` or
`.fla` is valid in either order and the file can't say which it is, so `--save-order` is required:
`cart` for bytes in the cartridge's own order, as a dump read off the cartridge has them (each word
is reversed on the way in), `swapped` for Mupen64Plus 2.0's own files, which wrote the core's buffer
as it is (copied as they are). Other emulators' files weren't checked: when a file's order isn't
known, run it each way and keep the one whose snapshots show the game reading it. The parts a save doesn't fill are left blank (EEPROM and SRAM
zero, FlashRAM erased to 0xff), and so are the paks: the core formats an empty pak, and that isn't rebuilt here,
so `--pak memory` beside an EEPROM, SRAM or FlashRAM save is refused. A `.mpk` sets `--pak memory`
itself, and refuses `--pak none` or `rumble`.

When BizHawk closes it writes the core's save RAM to `N64\SaveRAM\<GameName>.<movie>.SaveRAM` in its
folder (`FlushSaveRAM`). That file goes back in as `--save <file>.SaveRAM`, to carry on from what a
run saved, with the `--pak` that run had: the file can't say, so `--pak` is required with it.

**Proven on 2026-12-07: Super Mario 64 (US)** on BizHawk 2.9.1, with a hand-made 512-byte `.eep`
(file A: the exists flag, 7 stars in course 1, both copies signed as the decomp's `save_file.c`
checks them; kept outside the repo). From power-on the game copied it into `gSaveBuffer`
(0x80207700, from the decomp's map) by frame 60. The first recipe, `wait 8s, Start`, pressed during
the star wipe (frame 480) and was dropped: the face takes Start from about frame 540. Moved to
`wait 12s, Start` (frame 720, from a `--steps-file`), the file select showed file A with 7 stars
and B to D new by frame 840.

**Building a recipe for a new game:**

1. **Run it idle** from the save: `--save <file> --every 30` and no steps, about a minute
   (3600 frames). Read the `bizhawk.png` snapshots to time the boot: when the title takes Start,
   how long each menu's fade lasts, which button opens the file.
2. **Write the recipe** from those times, with a second or so of margin on each wait (a press
   during a fade is often dropped). Put it in `verify/<game>-load-save.steps` with a header comment
   naming the ROM and the save's kind.
3. **Run it blind**: `--steps-file … --every 30`, as long as the recipe plus a few seconds. Don't
   watch it, and don't change anything during the run.
4. **Check the snapshots afterwards**: each `press … at frame <n>` line against the snapshot just
   before and after it. The last ones should show the loaded file.
5. **Adjust** the wait before the first press that didn't land, and run again. When it lands,
   note the date and BizHawk version in the file's header.

What the first recipes ran into (2026-12-07), worth trying before anything else:

- **A screen may take two presses.** Castlevania: Legacy of Darkness's Expansion Pak screen
  finishes its text box on the first press and moves on with the second: a single Start did nothing,
  A then Start went through. When a press seems dropped with no fade on screen, add a second.
- **A menu may read only the stick.** Bomberman Hero's file screen ignored `DPad D` twice and
  moved with `Stick Down`. Try the stick when the D-pad does nothing.
- **Trace the game's own state across a run.** A state id or menu byte per snapshot (Castlevania's
  state manager) shows which press moved the game on, frame by frame, and settles timing faster
  than reading screenshots one by one.
- **A shared Controller Pak can carry a bad ID block.** The console checks each ID block (32
  bytes at 0x20, 0x60, 0x80 and 0xC0 of the pak): the u16 at +28 is the sum of the first 14
  big-endian u16s, and the u16 at +30 is 0xFFF2 minus it. A GameFAQs Castlevania save had 0xFEFD
  where 0xFEF1 belonged, and the game showed its menu for a damaged pak. Rewriting the
  two check words in a scratch copy (nothing else) let the save load. A truncated DexDrive file is
  fine as long as the note's pages, followed through the page table at 0x100, all lie inside it.

## Poke and watch (`--poke`)

```sh
mabel drive tas <movie.bk2> <rom> <frames> --emulator bizhawk --resume <frame> \
    --poke 1300:u32@0x801cab40=1234,1700:u8@0x801cab84=0x08:hold
#   [--poke-file verify/<game>.pokes]   (drive attract takes both too)
```

**Decided (the maintainer, 2026-12-08): poke and watch.** Reading an address alongside the screen
isn't the only evidence: write a value to it in the emulator and check the screen changes to
match (Castlevania: Legacy of Darkness's gold set to 1234 and the HUD reading 01234). The rule is
in `.claude/rules/memory-offsets.md`.

A poke is `<frame>:<u8|u16|u32|f32>@0x80xxxxxx=<value>[:hold]` (`poke.ts`). The value is decimal or
hex; a negative one is written as two's complement, and an `f32` is given as a number and written
as its IEEE bits. It is refused, before BizHawk starts, when the address isn't in RDRAM or isn't a
multiple of the width, the value doesn't fit, its last snapshot (120 frames on) is past the movie,
or two pokes share bytes other than as one field at different frames. A plain poke writes once,
after the snapshot of its frame; `:hold` writes it again every frame until the next poke of the
same field (address and type), or to the run's end, so a game that recomputes the value can't
undo it. End a hold with a plain poke of the field (`…=0`). A `--poke-file` has a poke a line, `#`
to the end of a line a comment, and anything after the poke on its line kept as its reason. Plugin
repos keep them as `verify/<game>-<what>.pokes`; like a recipe, a poke file holds addresses and
values, nothing from the game.

The generated script writes each poke in the RDRAM domain with `memory.write_u8`,
`write_u16_be` or `write_u32_be` (the domain and byte order the snapshot dump reads with), reads it
back with the matching read and logs `poke <frame> <type> <address> = <value>`; a read-back that
differs logs an error and stops the run. Each poke gets a snapshot at its own frame (taken just
before the write: the game's own state), and 30 and 120 frames on.

**A poked run never files with the game's own snapshots.** It goes to
`<movie>-bizhawk-<version>-poke-<key>/` (the key hashes what the pokes write), with `pokes.json`
beside the snapshots, filed before BizHawk starts, and `poked.json` in each snapshot taken after a
poke (a stopped or `--collect`ed run is marked the same way). `--resume <frame>` loads the poked
run's own kept state of that frame when it has one, else, at or before the first poke, the game's
own snapshot. `drive find` and `drive codes` refuse every snapshot after the first poke that
`pokes.json` names, and any with `poked.json`, unless `--poked allow`: a poked value read as the
game's own would confirm an address with the value we wrote. They go by `pokes.json`, not only the
per-frame marker, because a run that fails while filing can leave a poked frame unmarked. The folder's
key hashes the writes in order of frame and address, with each value as the bits written (`-1` and
`0xff` on a `u8` are one folder), and a `pokes.json` read back passes the same checks as `--poke`. A plugin test that reads a
snapshot folder (`CVLOD_SNAPSHOTS` and the like) never points at a poked folder.

**Pokes are planned before the run and followed blind**, as boot recipes are
(`unattended-work.md`, 2026-12-07): the frames and values are fixed in the command or the file,
nothing is chosen while the run plays, and the screenshots are read only after it. Pick the
frames from the unpoked series first: a stretch of play with the HUD up, inside one room, clear of
deaths, stage changes and cutscenes (which can reset a status or reload a value).

**How to read the screen.** A poke the screen reflects is screen evidence. A poke it doesn't
reflect proves nothing either way: the game may redraw the field only on an event (a HUD that
caches its text until a pickup), recompute the value from another copy, or not read the address at
all. Look at `bizhawk.png` (BizHawk's own frame) beside `screen.png`, and before a "not shown",
look for what makes the game redraw: poke a little before an event the movie already has.

**Proven on 2026-12-08: Castlevania: Legacy of Darkness (US 1.0)**, TASVideos 10360S on BizHawk
2.9.1, resumed at 1275 on Foggy Lake (map 0x10), the whole run 41 seconds:

| Poke | Frames | RAM after | Screen (`bizhawk.png`) |
|---|---|---|---|
| gold `1300:u32@0x801cab40=1234` | 1300, 1330, 1420, 1500 | 1234 from 1330 | 00000 at 1330 and 1420 (the HUD caches gold); 01234 at 1500, after the TAS's red jewel pickup redrew it |
| status `1700:u8@0x801cab84=0x10:hold` | 1730, 1820, 1950 | 0x10 at 1730, 1820; 0 at 1950 (the game cleared it as the hold ended) | GOOD (1820); health stayed 10000 |
| `1950:…=0x08:hold` | 1980, 2070, 2100, 2200 | 0x08; health 9250, 7000, 6250, 3700; 0x801cab88 (s16) 0xffe4 falling to 0xff2f | POISON (1980, 2100), the bar shortening |
| `2200:…=0x20:hold` | 2230, 2320 | 0x20 | GOOD |
| `2450:…=0x04:hold` | 2480, 2570 | 0x04 | VAMP |
| `2700:…=0` | 2730, 2820, 2990 | 0 | GOOD |

So in this game's byte 0x801cab84, 0x08 shows POISON and 0x04 VAMP, not Castlevania 64's layout
(0x10 POISON, 0x08 VAMP), and 0x10 and 0x20 show nothing on the HUD. A second run (resumed at
6000, on the deck, map 0x12) held health at 2500 (`6020:u16@0x801cab3a=2500:hold`, ended by
`6300:…=10000`): the bar was full at 6020, a quarter at 6050 to 6300, and full again at 6420. Its
first try, at 5400, fell in a black stretch (5400 to 5700), so those screenshots showed nothing
either way.

### With presses (`--press`, `--steps-at`)

```sh
mabel drive tas <movie.bk2> <rom> - --emulator bizhawk --resume 1275 \
    --poke 1300:u8@0x80xxxxxx=3 --press 1850:Start:6
#   or a recipe from a frame: --steps "Start, wait 1s, C Down" --steps-at 1850   (or --steps-file)
```

A poked value often shows only on a screen the movie never opens (an item's name in the pause
menu). `--press <frame>:<button>[:<frames held>],…` holds a button (`attract`'s names, `Stick
Up` and the like included) on top of the movie's own input from that frame, 4 frames unless
given; a recipe (`--steps`, `--steps-file`, as `drive attract` takes them) runs from `--steps-at
<frame>`, which a recipe on a TAS needs. Frames count from 1 (frame 0 is never snapshotted). A
press of a button the movie already holds on its frame or the one before would change nothing,
so it is refused, naming the frame (quiet those frames first); opposite stick pushes at once are
refused too (an idle movie would cancel them, a TAS's copy would keep the last). A stick push
also clears old BizHawk's `A Up/Down/Left/Right` columns for its axis. **Presses are planned before the run and followed blind**,
like pokes and boot recipes: nothing is chosen while it plays, and the screenshots are read only
afterwards.

The presses are written into a copy of the movie's input log (`press.ts`), not sent by the
script: BizHawk 2.9.1 plays a movie's input over anything `joypad.set` sends (tried 2026-12-08: the
script's `joypad.get()` read `P1 Start` held, the game never saw it, and `movie.setreadonly(false)`
left the movie playing; saving and loading a state to switch it to recording hung the run). The
copy keeps BizHawk's states in step with what it plays, so a pressed run resumes past its presses
too. `--press` on `drive tas` needs `--emulator bizhawk`: the RetroArch replay feeds the movie's
pads through its own input, and has no copy to write into.

**A press changes the game's course, so it is filed as a poke is**: snapshots at its own frame
(before it plays) and 30 and 120 frames on; the run's folder key hashes the presses with the pokes
(`-poke-<key>`; pokes alone keep their key); `pokes.json` and each later snapshot's `poked.json`
list them under `presses`; and `drive find` and `drive codes` refuse every frame after the first
press or poke without `--poked allow`. The folder's movie part is the unpressed movie's, so
`--resume` at or before the first alteration loads the game's own snapshot.

**Tried on 2026-12-08: Castlevania: Legacy of Darkness**, 10360S resumed at 1275: a
`1850:Stick Left:30` press moved the player off the movie's path (its 1880 screenshot differs
from every Start-pressed run's, which match each other), so presses reach the game. Resumed at
1880, past the press, from that run's own kept state, it reached 1970 with the same RDRAM byte for
byte. Start, though, opened no pause menu at 1803 to 1827 (four
presses), 1850, 1900, 2000 or 2407 (held 6, 10 and 60 frames): on this stretch the game ignored
it. A and B, Z and Start presses at the same frames reach it too (A at 1850 left RDRAM at 1880
670 bytes apart from Start's run), so the presses arrive and the game ignores Start there. The movie itself held no Start on those
frames (it presses Start at 1763 and next at 4550), so no press was lost to one already held. Resumed
at 9000 (Forest of Silence), `9020:Start:6` faded the screen by 9050 and showed the pause menu
(Cornell, Item, Option, Quit, Back) at 9140, its cursor moved by the movie's own input, which
plays on under the menu. So pick a menu press's frame on the unpressed series as a poke's: in
plain play, away from the stretches where the game ignores Start.

**Quiet windows (`--quiet <from>-<to>,…`).** The movie's own input plays on under a menu and
moves its cursor, so a blind recipe can't count on where it is. `--quiet` rests player 1's pad
(stick centred, nothing pressed) over those input lines, both ends included, keeping only the
planned presses there. A `--steps-at` recipe quiets its own span automatically, from its first
step through its last wait, so end a recipe with a wait to hold the screen still for the
snapshots. A quiet window is an alteration like a press: from its first frame on, snapshots at
its frame, +30 and +120, in the folder key, and under `quiets` in `pokes.json` and `poked.json`.
`drive tas` prints each window (`quiet 9020-9327`) beside the presses. On Forest of Silence,
`--resume 9000 --steps "Start, wait 2s, A, wait 3s" --steps-at 9020` kept the cursor on Item
(9140), and A opened the item panel: an empty scroll at 9200, as Cornell holds nothing there,
then back to the menu. Poke an item count before the recipe to see its name. `drive tas` prints each press it wrote
(`press Start at frame 1850, held 6`) to line up with the snapshots afterwards.

## Finding an address from snapshots

`mabel drive find` ranks the RAM addresses that move in step with an event across a
snapshot series (any folder of `<frame>/rdram.bin`, such as a `drive tas` run's, or of
`<frame>/ram.bin` with the `ram.json` that says its console and byte order, such as a PS1
`drive attract` run's; `common/snapshot-series.ts`):

```sh
D=~/.cache/mabel/snapshots/<rom sha1>/<movie>-bizhawk-2.9.1
mabel drive find $D --at 4000,4700,7200 --values 10,19,30      # a count the screen shows
mabel drive find $D --values 0,0,1,1,?,2                        # one per snapshot, ? for any
mabel drive find $D --at 7200,9400,10000 --changes changed,same # moved, then held
    [--decomp ~/Projects/decomps/<game>] [--objdump mips-linux-gnu-objdump] [--limit 20]
```

- **Candidates** are aligned 1, 2 and 4-byte values in the console's byte order (big-endian on
  the N64, little-endian on the PS1), as a MIPS load reads them. A
  `--values` match says whether it holds read unsigned, signed or either way; a narrower match
  inside a wider one (a small count's low bytes) is folded into it as `also`.
- **Ranked** by how few of the series' steps change it (a value that moves only with the event
  beats a timer), then, with `--decomp`, the ones the game's code loads or stores, then wider
  first. Each line shows the values at the queried snapshots.
- **`--decomp`** takes the decomp's dir (its one `build/**/*.elf`) or an `.elf`. It disassembles
  the build (`objdump -d`, binutils in `~/Apps/mips-binutils/usr/bin` with `LD_LIBRARY_PATH`
  pointing at its `usr/lib/x86_64-linux-gnu`), follows `lui`/`addiu`/`ori` halves into each
  load and store, and lists the functions touching each candidate, with the data symbol holding
  it (`D_800F7EA0+0xB30`). It reads each function straight through, ignoring branches, so a hit
  is a lead to read in the asm (or the C), not proof.
- **Proven on 2026-12-01** against Yoshi's Story's 100% TAS snapshots: fruit and melons
  (10 → 19 → 30) are the top two of three, the score (165 → 570 → 1395) the only match, and with
  the decomp the level (u8 0x800F8DFD) ranks first and the page (u8 0x800F8DFC) second: the first
  is a 16-bit copy at 0x800F9254 that `func_8006976C` reads, and the EEPROM buffers hold two more.
  `find-run.test.ts` repeats this when the snapshots are on the machine (and the decomp with
  `YS_DECOMP` and `MIPS_OBJDUMP`).
- **Make the query sharp.** Three distinct values pin a count to one or two addresses; a 0/1 flag
  over the whole series still leaves a dozen, and `--changes` over three snapshots leaves
  ~100,000 (the framebuffers and the heap). Use more snapshots, prefer `--values`, and confirm
  every candidate in the code before a plugin reads it.

## Leads from cheat codes

The N64's cheat devices (GameShark, Action Replay, Xploder; there was no N64 Game Genie) wrote
plain guest addresses, and public lists exist for nearly every game, including those without a
decomp. A code is a lead to a RAM value; `drive codes` reads every value a list names across a
snapshot series, so the confirm step starts from a handful of addresses instead of 8 MB. PS1
GameShark lists are read over a PS1 series in the same way ("PS1", below).

```sh
cat > $SCRATCH/cheats.txt <<'LIST'
# Banjo-Kazooie US 1.0, from https://almarsguides.com/retro/walkthroughs/N64/Games/BanjoKazooie/Gameshark/Version1.0: leads only
Infinite Health
80385F83 0008
Infinite Jiggies
80385FCB 0063
LIST
mabel drive codes $D $SCRATCH/cheats.txt [--at 4000,7200,9400]
```

- **The format**: a name line, then its code lines, `TTAAAAAA VVVV`: type byte, the low 24 bits
  of a `0x80AAAAAA` address, a value. Read: `80`/`81` (8/16-bit write), `A0`/`A1` (the same,
  uncached), `88`/`89` (written while the GameShark button is held), `D0`-`D3` (8/16-bit
  "if equal / not equal": often the controller word, sometimes a game state), and `50nnss vvvv`
  repeaters (nn writes, address step ss, value step vvvv kept to the write's width: "all items"
  codes filling an array). A placeholder value (`00??`, `XXXX`, a "modifier" code the player fills
  in) is read as an address with no value: those often name the level or mode.
  Enablers (`DE`, `EE`, `FF`, `CC`) and boot writes (`F0`, `F1`) are listed as skipped; any
  other type, or a mistyped line, throws.
- **Each line printed** is the code, the value it names (`u16 0x80385F82`), what the code writes,
  the value at each snapshot, and in how many of the series' steps it changes. "Never changes"
  means the code patches game code (a value such as `2400` is a MIPS `addiu`), or the run didn't
  reach it; a longer run tells them apart.
- **Match the ROM.** Lists are per revision (BK's 1.1 codes sit 0xDE0 lower than 1.0's). Use the
  list for the pinned build, and the snapshots' ROM sha1.
- **Prefer Project64's lists**: `Config/Cheats/<game> (U) (V1.0).cht` in the project64/project64
  repo, one file per revision, each naming its ROM by the header's CRC pair
  (`[A4BF9306-BF0CDFD1-C:45]`). `drive codes` reads them as they are (`$Name` lines, codes, and
  option lines such as `0C (12:00 PM - Noon)`, which it prints as what the values mean) and needs
  `--rom <the snapshots' ROM>`. It refuses a ROM other than the one that made the snapshots (their
  folder is `snapshots/<rom sha1>/`), and a list whose header CRC or country isn't that ROM's. On BK, the 1.1 list
  against the 1.0 ROM fails with both CRCs; the 1.0 list's "Game 100% Complete" writes over
  `0x803832C0`, the decomp's `jiggyscore`.
- **An 8-bit code carrying more than a byte** (Doom 64 1.1's `8006338F FFFF`) is read as the byte
  the device writes and printed `writes 255, listed as FFFF`: a hint the field is wider.
- **The width is a guess.** A cheat writes the smallest width that works: BK's
  `80385F83 0008` is the low byte of the s32 `D_80385F30[ITEM_14_HEALTH]`, at `0x80385F80`. Find
  the field's real start and width with `drive find --values` over the same frames, or the code.
- **Fixed addresses only.** GameShark has no pointer codes, so heap actors (enemies, often the
  player's position) rarely have one: codes cover counters and flags, not maps.
- **Record the source** (the list's URL) beside the address in `addresses.ts`, with the frames
  that confirmed it. Copy addresses, not lists: a list is someone's compilation; an address is a
  fact about the game.
- **Proven on 2026-12-04** against Banjo-Kazooie US 1.0's TAS snapshots (19 frames to 21000): the
  public 1.0 codes for notes, health, max health and jiggies are the low bytes of
  `ITEM_C_NOTE`, `ITEM_14_HEALTH`, `ITEM_15_HEALTH_TOTAL` and `ITEM_26_JIGGY_TOTAL` in the decomp's
  `D_80385F30`, the array the BK pack reads; health and max health read 5, then 6 by frame 21000
  (the extra honeycombs). Notes and jiggies stayed 0 that early in the run, so `drive codes`
  printed "never changes" for them: a run that short can't confirm them.

### ScriptHawk modules and flag lists

ScriptHawk (github.com/Isotarge/ScriptHawk, MIT) is a BizHawk Lua toolkit whose `games/*.lua`
modules name each game's addresses per release, including heap pointers and whole flag lists that
cheat codes never cover. `drive codes` reads two of its file shapes, and runs none of its Lua:

- **A module's `Game.Memory` table** (`name = {0x3F2D39, 0x3F2E29}, -- Byte`): one lead per entry,
  for the release given by `--version <number or name>` (the table's comment names the order,
  `-- Version order: USA N64, Europe N64`). The trailing comment gives the type (`Byte`, `u16_be`,
  `Float`, `Pointer`, with `s16`/`s8`/`int` read signed); an entry without one is read as u32 and
  says so (its changes may then be a neighbour's). `nil`, or a missing column (a release that lacks
  the value), is listed as skipped. A pointer is printed as its value: follow it with `drive peek`
  or `drive find`. A float's changes are counted on the exact value, so a drift below the 6 digits
  printed still counts.
- **A flag list** (`dk64_flags.lua`: `{byte=0x30, bit=2, name="…", type="Progress"}`) at
  `--flag-base <the block's address>`, which the module works out at run time (DK64:
  `eeprom_copy_base` plus the EEPROM slot × 0x1AC). Each flag is read as its bit, and only flags set
  somewhere in the run are listed, after a count of those never set.

An option meant for another kind of file (`--rom` or `--flag-base` with a module, `--rom` or
`--version` with a flag list) is refused rather than ignored.

```sh
mabel drive codes $D sssv.lua --version USA
mabel drive codes $D dk64_flags.lua --flag-base 0x7ECEA8
```

Proven on 2026-12-04 against DK64's 7165S snapshots (US, slot 0 at `0x807ECEA8`): 5 of 2447 flags
set, exactly what the movie does before its game over: the treehouse cutscene, the barrels
spawning, the dive barrel (frame 7258) and vine barrel (8301) completed, and Cranky's Lab's
caption. Like a cheat list, a module is a lead: copy the addresses you confirm, with the module and
frames as the source, not the module.

## Checking a game attaches, without the PC

The PC runs each N64 game as `mabel run -- /usr/bin/n64 <rom>` (RetroArch + mupen64plus-next).
The same path runs here, so whether the core finds a game's RAM and the plugin reads it can be
checked before a deploy (2026-12-05, Mario Tennis after its `ramAnchor`):

```sh
# a daemon of its own: another port, its own socket, and no direct attach, so only the wrapper reads
MABEL_PLUGINS_DIR=dist/plugins MABEL_PORT=4399 MABEL_SOCK=/tmp/claude-1000/gst.sock MABEL_DIRECT_ATTACH=0 \
    node dist/mabel.mjs daemon &
MABEL_SOCK=/tmp/claude-1000/gst.sock node dist/mabel.mjs run -- \
    ~/Apps/emulators/RetroArch-Linux-x86_64/RetroArch-Linux-x86_64.AppImage --config <scratch>/retroarch.cfg \
    -L ~/Apps/emulators/stable-cores/mupen64plus_next_libretro.so "<rom>"
```

Then read `ws://127.0.0.1:4399/ws`: the `hello` names `activeGameId` and `unsupportedBuild` (why a
game that matched isn't read), and `state:full` the state. The bundle reads no plugin folder of its own (PLUGINS-70): start the daemon with `MABEL_PLUGINS_DIR=dist/plugins` (the plugins as built), so run
`yarn build` (or `yarn verify`) after pinning a plugin. Notes:

- The socket path must be short: a Unix socket's path is limited to 107 bytes, and a session's
  scratch folder is longer (`listen EINVAL`).
- Use a throwaway RetroArch config (`audio_enable = "false"`, `config_save_on_exit = "false"`), so
  the player's own isn't touched. A window opens on the maintainer's desktop: say so first, close it after.
- A game whose emulator keeps copies of its RAM can read "RAM is in 3 places" for the first
  seconds, until the copy that changes shows itself (`LiveCopyPicker`); it then attaches.
- `pkill -f <pattern>` also matches the shell running it (its command line has the pattern) and
  kills it; kill by pid from `ps -eo pid,args | grep [p]attern` instead.

## PS1 (`drive attract` on a disc, `peek`, `find`, `codes`)

```sh
mabel drive attract <disc.cue|.m3u> 3600 --every 1200 [--watch 0x8xxxxxxx:<1|2|4>,…] \
    --retroarch ~/Apps/emulators/RetroArch-Linux-x86_64/RetroArch-Linux-x86_64.AppImage \
    --core ~/Apps/emulators/stable-cores/pcsx_rearmed_libretro.so [--port <n>]
mabel drive peek <pid> 0x80010000:4      # a running PS1 emulator: KSEG0/KSEG1, little-endian
mabel drive find <snapshot dir> --values 1160,2321,3488
mabel drive codes <snapshot dir> <cheats.txt>   # PS1 GameShark lists
```

**The BIOS.** `drive attract` on a disc runs RetroArch's `pcsx_rearmed` on its built-in HLE BIOS
(the core option `pcsx_rearmed_bios = "HLE"`, chosen rather than fallen back to), so it needs no
BIOS file; the HLE BIOS boots most games, not all. A TAS replay (`drive tas`, below) needs a real
one, because BizHawk's PS1 cores emulate it: the maintainer dumped it from their own console
(SCPH-1001, 2026-12-12), and `PSX_BIOS` in `.env.local` (or the environment) names the file. A
BIOS is copyrighted: it is **never downloaded** and never committed, and drive names it only by
its hash and model, never by its path or file name. drive refuses a file whose sha1 isn't a known
dump (`psx/psx-bios.ts`, the good dumps BizHawk's firmware database lists), copies it into
BizHawk's `Firmware\` folder under its hash, and chooses it in `config.ini`
(`FirmwareUserSpecifications`, `PSX+U` for a US disc) on every run.

**How a run works** (`packages/drive/src/psx/`). The disc is identified as the daemon identifies
it (the psx platform: `SYSTEM.CNF`'s boot PS-X EXE), and keyed by its build id. RetroArch runs it
natively with a throwaway config in `~/.cache/mabel/retroarch-psx/` (no audio, no saves, none
of the player's history touched), and the console's 2 MB RAM is found through `/proc` by the
platform's own attach, as the daemon's live path does. Nothing is pressed. At each sample:
FRAMEADVANCE pauses RetroArch (the RAM is read until two reads agree), the process is frozen
(SIGSTOP) while the RAM is read, SCREENSHOT shoots the paused frame (the RAM is checked again:
the screen is that RAM's frame), and PAUSE_TOGGLE runs it again (the RAM must move). A run that
can't pause, resume or keep the two together stops, saying which. The command port must be free
before launch (another RetroArch on it would take our pauses: `--port` picks another) and
RetroArch's log must say it listens there; a screenshot counts once its PNG ends in its IEND
chunk. RetroArch is closed through its own process group at the end. Each sample files `ram.bin` (the RAM from 0x80000000, little-endian
as the console holds it), `ram.json` (`{"platform":"psx","byteOrder":"little"}`), `screen.png`
(RetroArch's shot of the core's frame; the PS1's VRAM isn't in main RAM, so the screen can't be
drawn from it as the N64's is) and `sample.json` (why it was taken, how long the game had run,
the watched values), under
`~/.cache/mabel/snapshots/<SERIAL>.<exe crc32>/attract-retroarch-pcsx_rearmed-<start>/<frame>/`,
with `run.json` beside them (the build id, the sha1 of the disc image's data track, the core, its
frame rate and the plan). Each run has its own folder.

**Frames are counted by the clock**, not stepped: RetroArch keeps the core's rate with its frame
limiter (`vrr_runloop_enable`; there's no vsync or audio to pace it here), and a sample's frame is
the time the game has run (paused time left out) times the core's rate from its log. A sample
lands a few frames past its `--every` frame (1202 for 1200), and the count runs about 3% ahead of
the game's own: Vagrant Story's vsync counter read 1160, 2321 and 3488 at frames 1202, 2400 and
3600. Use the frame names to order and pick snapshots, not as exact frames.

**`--watch`** samples whenever a watched value changes (polled every 50 ms, without pausing), and
at the end. A change is counted from the values the last sample froze, so one that lands while
the game resumes still counts. A value that changes at every poll is a timer, not an event: the
run stops at the third such sample in a row and says to sample it with `--every` (an early run
took four samples in 30 frames before it was stopped by hand). An `--every` longer than the run,
or one the loop can't keep up with (two of its frames due at one poll), is refused rather than
dropped.

**`find` and `codes`** read a series by its `ram.json`: candidates in the console's byte order,
PS1 GameShark lists for a PS1 series (`psx/psx-gameshark.ts`: `30`/`80` 8/16-bit writes,
`10`/`11`/`20`/`21` adds and subtracts, `D0`-`D3` and `E0`-`E3` 16/8-bit compares, `C0` master
code, `50` repeaters; `C1`, `C2` with its destination line, `D4`-`D6` skipped). `--poked`
reads a poked TAS series on either console; `--rom`, `--version` and `--flag-base` are the N64's:
each console names the flags it takes
(`DriveConsole`, `packages/drive/src/drive-consoles.ts`), and the others are refused. `drive frame`
stays N64-only.

**Proven on 2026-12-11: Vagrant Story (US), `SLUS-01040.130240e8`**, 3600 frames sampled every
1200: the boot EXE's 335872 bytes of text are 91.8% equal at its load address 0x80010000 (an
unbroken 128308-byte run; the rest is data the game has written), `jr ra` appears 1105 times
little-endian and never big-endian, the screens show the intro and then the title, and
`drive find --values 1160,2321,3488` names the vsync counter at 0x80030FE8 alone.

## PS1 TAS replays (`drive tas` on a disc, BizHawk)

```sh
# PSX_BIOS set in .env.local; the movie and the disc's .cue as for an N64 movie and ROM
mabel drive tas <movie.bk2> <disc.cue> 24000,30000 --emulator bizhawk [--other-bios allow] \
    [--watch 0x8xxxxxxx:<1|2|4>,…] [--poke <frame>:u16@0x8005ff28=7] [--press 9000:Cross] [--steps … --steps-at …] \
    [--host pc]   # on the gaming PC instead of Windows: "BizHawk on the gaming PC" below
```

A PlayStation movie replays in the BizHawk it was made on, as an N64 movie does (the same
`common/` plumbing: the run folder under `%LOCALAPPDATA%\Mabel\runs\`, `--resume`,
`--collect`, heartbeats, kept snapshots). What is the PS1's (`packages/drive/src/psx/`):

- **The disc must be the movie's.** A PS1 `.bk2`'s header keeps `SHA1`, which is BizHawk's own
  8-digit disc hash, not a sha1: a CRC-32 of the disc's TOC and its first 26 sectors
  (`psx-disc-hash.ts`, from BizHawk's `DiscHasher`). drive computes it from the `.cue` and
  refuses a disc whose hash differs, naming both, before BizHawk starts. The disc is given as its
  `.cue` and copied into the run folder with the cue rewritten to name the copies.
- **The BIOS must be the movie's, or allowed.** The header's `PSX_Firmware_U` (or `_J`, `_E`) is
  the sha1 of the BIOS the movie was made on. A BIOS boots in its own time, so another one may
  desync the movie: drive refuses it unless `--other-bios allow`, then logs the deviation and
  records it in `run.json` (`bios`, `movieBios`, `biosIsTheMovies`). Such a run proves its sync
  from its own screens. The script dumps BizHawk's `BiosROM` domain once the movie plays; drive
  keeps only its sha1 (`bios-checked.txt` in the run folder) and deletes the dump, on every
  path a run can end by (a `--collect` too), and files no frame unless it is the BIOS installed
  (a firmware setting BizHawk ignored would otherwise pass unseen).
- **The core** is the movie's `Core` (Nymashock from BizHawk 2.8, Octoshock in every 2.x); a
  Nymashock movie on an older `--bizhawk` is refused.
- **Snapshots are filed as a PS1 attract sample is**: `ram.bin` (MainRAM's 2 MB, little-endian),
  `ram.json`, `screen.png` (BizHawk's screenshot: the PS1's VRAM isn't in main RAM),
  `sample.json` (`{frame, reason, watched}`) and `bizhawk.state`, under
  `~/.cache/mabel/snapshots/<build id>/<movie sha1 12>-bizhawk-<v>-bios-<sha1 8>/<frame>/`, with
  `run.json` beside them (build id, `dataTrackSha1`, disc hash, core, BizHawk, the movie's sha1
  and both BIOSes). `drive find`, `drive codes` (with `--poked allow` over a poked run) read them
  as they read an attract run; frames here are exact movie frames, not the clock's.
- **Pokes and presses** work as the N64's: `--poke <frame>:u8|u16|u32|f32@0x80xxxxxx=<value>[:hold]`
  writes MainRAM little-endian (an f32 as its IEEE bits) (addresses past 0x801fffff are refused); `--press`, `--steps` /
  `--steps-file` with `--steps-at`, and `--quiet` press the pad's buttons (Up Down Left Right
  Select Start Triangle Cross Square Circle L1 L2 R1 R2) in a copy of the movie, in whichever
  column the core's input log gives the button. The analog sticks are left as the movie has them.

**Proven on 2026-12-12: Vagrant Story (US), `SLUS-01040.130240e8`**, TASVideos 6315M (Darko,
BizHawk 2.9.1, Nymashock, disc hash 074DD6D9), on the maintainer's SCPH-1001 (v2.2) instead of
the movie's SCPH-5501 (v3.0), so with `--other-bios allow`. It held sync
through the whole movie (295114 frames, about 30 minutes on this machine): read after the run,
the screens show the Sony logo at 600, play from 24000, fights at 60000, 210000 and 285000, and
the movie's end, Guildenstern's last form at 290000 and 293000 and the white-out at 294500; the
booted BIOS's `BiosROM` dump matched SCPH-1001. The HUD and the plugin's read agree at four
frames: following `vs_battle_characterState` (0x800F19FC) to Ashley's stats gives HP 115/250,
MP 53/53, Risk 41 at 60000, 104/250, 61/61, 83 at 90000, 50/250, 2/75, 62 at 180000 and 10/281,
75/75, 100 at 285000, as the screen shows them, and `drive find --values 115,104,50,10 --at
60000,90000,180000,285000` names that HP (0x8011FA58) alone. Open: the opening's cutscenes
(frames 1800 to 18000) were shot black, though the game time ran and the movie held sync after them.

### A shared memory-card save (PS1)

There is no `--save` for the PS1 yet; a save loads through a movie made by hand (mabelguide-ps1's
`verify/<game>-load-save.steps` header says how). The movie is an idle `.bk2`: a copy of a TAS's
header for that disc (Nymashock, its `SHA1`, its BIOS) with every input line neutral, and
`StartsFromSaveRam True`. Its `MovieSaveRam.bin` is the 128 KiB card (a raw `.mcr`; a `.gme`
loses its 0xF40-byte header first) compressed with zstd, as Nymashock keeps it: Node 24's
`zlib.zstdCompressSync`. The boot recipe's presses are then the run's only input
(`--steps-file <recipe> --steps-at 1`).

- **The SaveRAM is port 1's card only**, unless the movie turns port 2's on: Nymashock defaults
  `psx.input.port2.memcard` to `0`. With `"MednafenValues": {"psx.input.port2.memcard": "1"}` in
  `SyncSettings.json` the SaveRAM is both cards, port 1's first (256 KiB). A second card changes
  the boot: Castlevania: SotN's FMV and title came 71 frames later.
- **Castlevania: SotN's Equip and System menus open on the cursors saved in the file**, so a
  recipe written for one save lands on other rows in another. Read the screen after each menu
  press before trusting a recipe across saves.
- **SotN reads every save on both cards** at the file select (`HydrateSaveSummaryEntry`), and one
  cleared save anywhere sets `g_GameClearFlag`, which lets Start skip the opening crawl
  (`HandleVideoPlayback`). The file select's cursor starts on card 1, slot 0; a save's slot is
  the last two digits of its file name (`BASLUS-00067DRAX00`), not its block.

### Porting a PSXjin movie (tried 2026-12-17: didn't sync)

TASVideos' US-disc Alucard runs of Castlevania: SotN are PSXjin movies (2661M, PSXjin 2.0.2),
so a port to BizHawk was tried, as 9786S adapted PSXjin inputs to BizHawk 2.10 by hand
("differing load times, lag, and RNG seeds to take into account").

- **The `.pjm` format** is PCSX-rr's `.pxm` header (TASVideos' PXM page) with a text input log
  when flag 0x40 is set: a line a frame, `<port 1>|<port 2>|<control>|`. A standard pad is
  `#XO^1234LDRUSs`: Square Cross Circle Triangle **R1 L1 R2 L2** Left Down Right Up Start
  Select (PSXjin's `movie.cpp`, `MOV_WriteJoy`: character i is bit 15-i, Select bit 0). A line is
  one vsync, as a `.bk2` line is. Embedded cards follow the savestate field, each a u32 size and
  gzip data.
- **Frame for frame it can't work**: PSXjin boots, plays FMV and loads from CD in other times.
  Mapping it in segments, each anchored where the game's state says it is ready
  (`--watch` on `g_GameState` and `g_GameStep`, then reading the screens), put the FMV skip, the
  title, the file select and the name entry (the luck-mode name) right, and reached the
  prologue.
- **The movie's cards are part of it.** 2661M's port 2 card holds a cleared save, so its Start
  skips the opening crawl; on port 1's card alone that Start does nothing and the movie falls
  behind by the crawl, about 450 frames.
- **Where it stopped**: the prologue's first stairs. With Richter's first controllable frame
  found (`--press <frame>:Left:600` and a `--watch` on his x) and the movie's first move put
  there, and on the two frames beside it, each run reached the same spot: on the second
  staircase when the movie presses Start to skip Dracula's dialogue, so that Start pauses the
  game. BizHawk drops no frames there (`g_Timer` gains 30 in every 30), so the play itself
  differs from PSXjin's, and every later segment would need re-timing by hand, as 9786S did.
- **A PSXjin runner** is the way to replay these movies as they are. PSXjin 2.0.2 is a Win32
  program with what drive needs: `-runcd <cue> -play <pjm> -readonly -lua <script>` on its
  command line (`Win32/WndMain.cpp`), and Lua's `readbyterange`, `gdscreenshot`,
  `frameadvance` and `exitemulator` (`LuaEngine.cpp`). It would take a pinned download (sha256,
  as `bizhawkZipSha256`), a snapshot script in its Lua dialect filing `ram.bin` and `screen.png`
  as the BizHawk one does, the movie's CD-ROM id (`SLUS00067` in 2661M) checked against the
  disc's `SYSTEM.CNF`, and a BIOS: the `.pjm` doesn't record which one the movie was made on, so
  a run proves its sync from its own screens, as `--other-bios allow` does.

## BizHawk on the gaming PC

A spike on 2026-12-14 (ChimeraOS, read-only root, user-level installs only: nothing from pacman
on the host, nothing in system files), then `drive tas --host pc` the same day (below). The spike
ran by hand from `~/.local/share/mabel-dev/` (`bizhawk/`, `bios/`, `discs/`, `roms/`,
`movies/`; the player's files copied in under plain names, folders `chmod 700`, never committed):

- **PS1 runs natively: BizHawk 2.9.1 Linux under Mono, in a podman container.** The release
  tarball (`BizHawk-2.9.1-linux-x64.tar.gz`, sha256
  `5afb39afef8874bc6ef62bdac1e40a2aa3c47d6b74f9acc62a057cc44d355634`; GitHub publishes no
  digest for it) unpacks into `emulators/BizHawk-2.9.1/` (the spike's `bizhawk/2.9.1/`, moved
  where `drive tas --host pc` looks for it). Mono comes from an image built on the PC:

  ```sh
  # bizhawk/image/Containerfile
  FROM docker.io/library/archlinux:latest
  RUN pacman -Syu --noconfirm mono libgdiplus openal lua54 sdl2 mesa libglvnd lsb-release ttf-dejavu procps-ng && pacman -Scc --noconfirm
  # podman build -t gs-bizhawk bizhawk/image
  ```

  **`lua54`, not `lua`**: Arch's `lua` is 5.5 now, and BizHawk's NLua looks for
  `liblua5.4.so`; without it `--lua` opens an "Exception" box (`NullReferenceException` in
  `NLua.LuaState..ctor`) and the movie plays on with no script.
- **The display** is a headless gamescope's Xwayland (`--backend headless`); the new display is
  the one its log names (`Starting Xwayland on :<n>`):

  ```sh
  export XDG_RUNTIME_DIR=/run/user/$(id -u)
  nohup gamescope --backend headless -W 640 -H 480 -- sleep 5400 > gamescope.log 2>&1 & echo $! > gamescope.pid
  ```

  Stop it with `kill $(cat gamescope.pid)` (its `sleep` child goes with it).
- **A run**: `config.ini` beside `EmuHawk.exe` holds `unattendedConfig("2.9.1")` (above) plus
  `"FirmwareUserSpecifications": {"PSX+U": "/gs/bios/psx-u.bin"}`; the BIOS loaded ("Active
  Firmwares: PSX+U : <sha1>" in the output), no dialog. The `.cue` is rewritten to name the
  copied `.bin`. Paths inside the container are under `/gs`:

  ```sh
  podman run --rm --name gs-bizhawk-spike --userns keep-id --network none \
    -e HOME=/gs/bizhawk/home -e DISPLAY=:${N} -v /tmp/.X11-unix/X${N}:/tmp/.X11-unix/X${N} \
    -v $HOME/.local/share/mabel-dev:/gs gs-bizhawk sh -c "cd /gs/bizhawk/2.9.1 && \
    ./EmuHawkMono.sh --mono-no-redirect --chromeless --movie=/gs/movies/${MOVIE}.bk2 \
    --lua=/gs/bizhawk/run/snap.lua /gs/discs/${GAME}/disc.cue"
  ```

  `snap.lua` is `bizhawkSnapshotLua`'s loop cut down (screenshots at listed frames, a log line
  every 3000, `client.exit()` at the last); `client.exit()` ends the container too.
- **Proven: Vagrant Story, TASVideos 6315M** (BizHawk 2.9.1, Nymashock), from power-on to frame
  24000 in 63 s (about 380 frames/s, twice the Windows machine's), on SCPH-5501 (the movie's own
  BIOS). BizHawk's screenshots at 600, 1800, 3600, 6000, 9000, 12000, 18000 and 24000 are
  **pixel-identical** (ImageMagick `compare -metric AE`: 0) to the Windows run's `screen.png`s,
  though that run booted SCPH-1001: the Sony logo at 600, Ashley's HUD at 24000. 1800 to 18000
  are black on both, so the black opening cutscenes are BizHawk's, not Windows'.
- **N64 runs under Proton: BizHawk 2.11 Windows** (`BizHawk-2.11-win-x64.zip`, its sha256
  checked against `bizhawkZipSha256`), unpacked into `bizhawk/win-2.11/`, started with Steam's
  own Proton 10.0 (no Steam Linux Runtime needed; Proton's wine-mono stood in for .NET 4.8):

  ```sh
  P="$HOME/.local/share/Steam/steamapps/common/Proton 10.0"
  DISPLAY=:${N} PROTON_USE_XALIA=0 WINEDEBUG=-all \
    STEAM_COMPAT_DATA_PATH=$HOME/.local/share/mabel-dev/bizhawk/proton-prefix \
    STEAM_COMPAT_CLIENT_INSTALL_PATH=$HOME/.local/share/Steam \
    nohup setsid "$P/proton" run <...>/win-2.11/EmuHawk.exe --chromeless \
    '--movie=Z:\...\movies\<movie>.bk2' '--lua=Z:\...\n64.lua' 'Z:\...\roms\<rom>.z64' &
  # stop: WINEPREFIX=<proton-prefix>/pfx "$P/files/bin/wineserver" -k   (only that prefix)
  ```

  Paths are `Z:` plus the Linux path with backslashes, in the Lua script too. Under Wine every
  process is an administrator, so the config needs **`"SkipSuperuserPrivsCheck": true`**, or a
  modal "EmuHawk detected it has Administrator privileges" waits for OK. `PROTON_USE_XALIA=0`
  keeps Proton's gamepad helper from starting (it threw `NotImplementedException` into the log).
- **Kirby 64, TASVideos 7288M** (BizHawk 2.11, Mupen64Plus, GLideN64): to frame 6000 in about
  20 s. **The game holds sync; the picture doesn't.** RDRAM at 3000 and 6000 matches the
  Windows run's `rdram.bin` everywhere except 0x803B0000-0x803FFFFF (112-125 KB, the frame and
  depth buffers), and the HUD (lives 02, health, power bar) matches; but the 3D scene below the
  horizon is drawn black. The same with `DispMethod` 0 (OpenGL) and 1 (GDI+), byte for byte, so
  it's GLideN64 under Wine, not BizHawk's display. RDRAM-derived `screen.png`s would be wrong
  too. Read state from RAM there; take pictures from the Windows machine.
- **Flaky**: one Proton launch in five exited at once with no window, no log and no error
  (`WINEDEBUG=-all`); the next identical launch ran. A tool must check its script's first log
  line arrives (as `drive tas` does on Windows: 3 minutes) and relaunch once.

### `drive tas --host pc`

`mabel drive tas <movie.bk2> <disc.cue> <frames> --emulator bizhawk --host pc` replays a
PS1 movie on the PC (`MABEL_PC`, environment or `.env.local`) instead of Windows. Everything
else about the run is a Windows run's: the checks before it starts, the Lua script, the filing,
`--resume` and `--collect`. The host (`packages/drive/src/common/pc-host.ts`):

- writes the run folder under `~/.cache/mabel/pc-bizhawk/` here, a mirror of the PC's
  `~/.local/share/mabel-dev/` (`emulators/BizHawk-<v>/config.ini` and `Firmware/`,
  `runs/<id>/`), and copies it there with rsync, folders 700 and files 600. Paths in the script
  and on BizHawk's command line are the container's (`/gs/…`), so the script joins file names
  with `/`.
- starts BizHawk with one `ssh … sh -s` script: it refuses a PC with no
  `emulators/BizHawk-<v>/EmuHawkMono.sh` or no `localhost/gs-bizhawk` image (both installed by
  hand, as above; nothing is downloaded), empties BizHawk's save RAM, and runs `setsid gamescope
  --backend headless` with `podman run --pull never --network none` inside it. The gamescope's
  PID is the run's PID (also in `runs/<id>/gamescope.pid`); setsid makes it its session's
  leader, and the container is named `gs-bizhawk-<that PID>`, so stopping a run removes that
  container and kills that gamescope, only while the PID still leads its own session and runs
  `--backend headless` (the player's session compositor, `gamescope-wl`, leads a session too).
- checks 10 s after the launch that the gamescope is alive or the script has logged, and
  launches once more if neither (the spike's launch that exited at once).
- copies the run folder back at every poll, in two rsync passes: `log.txt` and `done.txt`
  first, then the rest, so a file the log names was whole when it was copied (in one sorted
  pass `600.png` went before `log.txt`). Never `movie.bk2`, `rom.*`, `resume.state` or
  `snapshots.lua`, and never a link. ssh gives up on a dead link in seconds
  (`ConnectTimeout`, `ServerAlive*`); a failed pull is tried three times, and rsync's "files
  vanished" (exit 24) counts as copied. Once BizHawk has stopped it copies the folder a last
  time and deletes the run folder on the PC, with the disc and movie copies and the BIOS dump in
  it; a finished run whose last copy fails is refused, its folder kept on the PC
  (`~/.local/share/mabel-dev/runs/<id>`, `/gs/runs/<id>` in messages).
- files its snapshots in a series of its own, `<movie>-bizhawk-<v>-mono-bios-<sha1>/` (run.json's
  `emulator` says `bizhawk-<v>-mono`): another build of BizHawk never writes over a Windows
  series.

N64 movies are refused on `--host pc`, naming why: under Proton the 3D scene is drawn black.

**Proven on 2026-12-14: Vagrant Story, TASVideos 6315M**, frames 600, 1800, 3600 and 6000, on
SCPH-5501 (the movie's own BIOS), in 74 s from the command to the filed snapshots (the disc's
copy over Wi-Fi included). Each `screen.png` is pixel-identical to the Windows run's on
SCPH-1001 (`535158e5bdbc-bizhawk-2.9.1-bios-10155d8d`): the Sony logo at 600, black at 1800 to
6000 on both. Their RAM differs, as two BIOSes' would. Afterwards the PC held no run folder, no
gamescope of ours, no EmuHawk and no container. A second run, to frames 3000 and 290000, was
stopped by hand at about 45 s with the kill script (`podman rm -f gs-bizhawk-<PID>`, then the
gamescope): the command reported "BizHawk exited early", filed the snapshot at 3000 it had
taken, and left the PC as clean.

Next, for N64 pictures: another video plugin under Wine (Angrylion is software, so it can't hit
Wine's GL), proved against a Windows run.

## Headless runs on the gaming PC (`gs-game press`, `gs-game recipe`)

The maintainer allowed it (2026-12-14): a game started with `gs-game headless <name>` (no Steam,
no display, `.claude/rules/gaming-pc.md`) can be pressed, so a boot recipe runs on the PC with
the screen off. The rule is the emulator recipes' (above, and `.claude/rules/unattended-work.md`):
the recipe is written before the run and followed blind, and its screenshots are read after.

```sh
ssh "$MABEL_PC" .local/bin/gs-game press "<name>" "Cross"              # now: buttons and waits, no shots
ssh "$MABEL_PC" .local/bin/gs-game recipe "<name>" <file.steps>        # a timed recipe; prints its run folder
ssh "$MABEL_PC" .local/bin/gs-game recipe "<name>" <file.steps> <log>  # the same, with the reader's log for `wait until in_stage 90s`
ssh "$MABEL_PC" .local/bin/gs-game save-import <PS3 save folder>        # a save into the headless RPCS3 profile
ssh "$MABEL_PC" .local/bin/gs-game save-import <save.gci>               # a GameCube save onto the headless card
ssh "$MABEL_PC" .local/bin/gs-game save-import <save.VMS>               # a Dreamcast save (its .VMI beside it) onto the headless VMU
ssh "$MABEL_PC" .local/bin/gs-game save-import <title id folder>       # an Xbox 360 title's saves into the headless Xenia's content
```

**A game with no Steam shortcut** is named in a file of ours on the PC, so nothing has to restart
Steam: `~/.local/share/mabel-dev/headless-games.json`, a list read beside Steam's own.

```json
[
  {
    "appId": 901,
    "name": "Moon Cavern headless",
    "exe": "/home/user/.local/bin/ps1-mabel",
    "startDir": "/home/user",
    "launchOptions": "\"/home/user/discs/Moon Cavern.cue\""
  }
]
```

- All five fields, and no other. `exe` and `startDir` are full paths (no `~`); a path in
  `launchOptions` is in quotes, for the shell reads it.
- `exe` is the launch wrapper a shortcut of that console has (`ps1-mabel`, `ngc-mabel`), or Mabel
  can't read the emulator. A console with none, such as the Super Nintendo: `exe` is
  `/home/user/.local/bin/mabel` and `launchOptions` is `run -- /usr/bin/snes "<cartridge file>"`.
- `appId` is ours to pick, from 1 to 999: Steam gives its shortcuts numbers above two billion. `name`
  is one no part of which finds a game of the player's: `gs-game` takes part of a name and refuses two
  that fit ("Final Fantasy VI" is in "Final Fantasy VII").
- `gs-game list` marks these `headless-only`, and `launch` refuses them. Every other command takes them
  like a shortcut: the same headless profiles, never the player's, and the same record of the run, so the
  check runner knows it for an agent's.
- A broken file, or an app id or a name that Steam's list has too, stops every `gs-game` command that
  takes a name, and says which entry.

**A recipe** is a `.steps` file in the emulator recipes' format (`parseStepsFile`: a step a line or
several split by commas, `#` comments), timed by the clock (`common/headless-recipe.ts`):

```text
# Demon's Souls (BLES00932), RPCS3 0.0.44: power-on to the title screen
wait 75s     # the firmware's modules, the boot, then the auto-save notice
Cross        # OK
wait 35s     # logos, into the intro movie
shot intro
Start        # skip the intro
wait 8s
shot title
```

`wait 30s` or `wait 500ms` counts from the end of the step before; a button is held 150 ms, or
as long as it says (`Cross 0.5s`); `shot <label>` saves `<nn>-<label>.png` (nn the step's
number) through `gs-game shot`. Every step is checked before the run starts: an unknown button
is refused, naming the emulator's own. The run folder is
`~/.local/share/mabel-dev/runs/headless/<date>-<app id>/` on the PC, with a copy of the recipe;
the run prints each press and shot with its time from the start. There's no RAM dump step in a
recipe: under `ptrace_scope=1` only the launch wrapper may ptrace the emulator. For a GameCube or
Dreamcast game, dump the RAM beside the run instead (below); for the others, read memory through
the daemon while the recipe holds the game still.

**`wait until in_stage 90s`** waits until the game's reader says it is in that phase (`title`,
`menu`, `loading`, `cutscene`, `in_stage`, `paused`), 90 s at most, and then stops the run with
nothing more pressed. A load takes longer on one run than on the next, and a press on the clock
then lands in the wrong place (Spyro, 2026-12-31). It reads the log that the program the game was
started under writes (`gs-game headless "<name>" --under <reader>`), a line of JSON a sample,
`{"state": {"phase": "in_stage"}}`, or `"state": null` for none; give its path after the recipe's.
Only what is said after the step began counts. Without a log the recipe is refused before its
first press.

**A program that draws only when something changes** (a browser, a menu) needs a nudge for its
picture: gamescope writes a screenshot with the next frame it draws, so on a still screen the file
comes only after the next key press and shows what that press did. Ask for the screenshot, then flip
the `GAMESCOPE_COMPOSITE_FORCE` property on its root window (1, then 0): it draws the same picture
again and writes it. Reading the window's own pixels through X (`XGetImage`) can be many presses
behind: on 2026-12-29 that looked like a browser that had frozen.

**RAM for evidence** (`mabel drive ram <pid> <out.bin>`, `common/ram-dump.ts`): Dolphin and
Flycast keep the console's memory in a shared-memory object (`/dev/shm/dolphin-emu.<pid>`,
`/dev/shm/dcnzorz_mem`) that they unlink once mapped but keep open, so
`/proc/<pid>/fd/<n>` still opens it, with no ptrace. The command finds that fd by the names the
platforms read RAM by (`Platform.ramObject`), stops the emulator while it reads, and writes the
console's RAM span (the GameCube's 24 MiB MEM1, the Dreamcast's 16 MiB main RAM, from guest
`0x80000000` and `0x8C000000`) to a file that isn't there yet; it prints the platform, the object
and the size as JSON. It refuses a process with no such object, or two, and an object shorter than
the RAM; nothing else the emulator has open is read. Keep dumps in the scratchpad, as snapshots:
they're game data.

```sh
# <pid>: the emulator's, known by its executable (the Dolphin core's process calls itself "Video thread")
ssh "$MABEL_PC" .local/bin/mabel drive ram <pid> /tmp/ram-title.bin
```

**Buttons** are the console's (`Cross`, `Circle`, `Start`, `A`, `Z`), mapped per emulator in one
table, `common/headless-buttons.ts`:

| Emulator (by its executable) | Buttons | Pressed through |
|---|---|---|
| `rpcs3` | Cross Circle Square Triangle Start Select, PS Button, Up Down Left Right (the D-pad), L1 R1 L2 R2 L3 R3, Stick and Right Stick Up Down Left Right (pushed all the way; on Xenia's keys, W A S D and I J K L) | X keys by XTEST into the headless display (gamescope gives the game the keyboard; nothing else is on that display) and RPCS3's Keyboard pad in the headless profile |
| `retroarch:dolphin` (GameCube) | A B X Y Z L R Start, Up Down Left Right (the D-pad), Stick Up Down Left Right and the diagonals Stick Up Left, Up Right, Down Left, Down Right (pushed all the way), Right Stick Up Down Left Right (the C-stick) | RetroArch's network RetroPad (`pad:<BUTTON>`, UDP 55400), so no keyboard and no focus |
| `retroarch:flycast` (Dreamcast) | A B X Y L R (the triggers) Start, Up Down Left Right (the D-pad), Stick Up Down Left Right | the network RetroPad, as the Dolphin core; Flycast's descriptors put the Dreamcast's A on the RetroPad's B and its X on the RetroPad's Y |
| `retroarch:mednafen_psx_hw` (PlayStation) | Cross Circle Square Triangle Start Select, Up Down Left Right (the D-pad), L1 R1 L2 R2 | the network RetroPad, from `psx/psx-headless-pad.ts`; Cross is the RetroPad's bottom button, B |
| `retroarch:snes9x` (Super Nintendo) | A B X Y L R Start Select, Up Down Left Right (the cross) | the network RetroPad, from `snes/snes-headless-pad.ts`; each button is its namesake there |
| `xenia` (Xbox 360; Xenia's Windows build under Wine, known by the program its preloader runs) | A B X Y Start Back Guide, LB RB LT RT, LS RS (stick clicks), Up Down Left Right (the D-pad), Stick and Right Stick Up Down Left Right | X keys by XTEST into the headless display (Wine gives Xenia's window the keyboard) and Xenia's keyboard pad (`keyboard_mode = 1`, WinKey binds) in the headless profile |

Another core (mupen64plus, another PS1 core) needs its map, from the core's input descriptors, in its
console's folder (`packages/drive/src/<console>/`), and its row here, before a recipe can press in it.

RPCS3's pad config names the sticks' directions `Left Stick Up` and so on; the table's
`setting` maps the shared names to them. The profile's pad is written again on every headless
start, so a key added to the table reaches a profile built before it.

**An import waits for its own emulator only.** `gs-game save-import` refuses while the emulator
whose profile the save goes into runs headless (it holds its saves open and writes its own copy
back over the import): RPCS3 for a PS3 save, RetroArch for a `.gci` or a `.VMS`, Xenia for a title folder
(`mabel drive headless save-target <save>` names which). A headless run of another emulator,
another agent's say, doesn't stop it. A game started under 30 s ago with no emulator yet may
still be in its launch wrapper, so the import waits until one appears (and refuses if it's the
save's) or the game is 30 s old (a native port: no emulator, nothing to race).

**The player's setup is never touched.** The maintainer plays these games on the TV with a
controller, so headless runs have their own profiles under `~/.local/share/mabel-dev/`:

- **RPCS3** (`rpcs3-headless/`, `ps3/rpcs3-profile.ts`): `ps3-mabel`, when `gs-game headless`
  starts it (`MABEL_HEADLESS`), sets `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` into the profile.
  It's built once from copies (reflinks on the PC's btrfs) of the player's `config.yml`,
  `custom_configs/` (Demon's Souls' Write Color Buffers), `games.yml`, the firmware's
  `dev_flash*`, the compiled PPU/SPU caches, and `dev_hdd0`, with `vfs.yml` pointing at the
  profile's own copy, and player 1 on a Keyboard pad written from the button table. Every write
  goes through `common/profile-writer.ts`, which refuses a path outside the profile, by `..` or
  through a link, and refuses to copy in anything holding a link (RPCS3 would later write
  through it, into the player's folders). To rebuild it from the player's current setup, delete
  the folder.
- **Saves for PS3 evidence** (`memory-offsets.md`, PS3: shared saves first): `gs-game
  save-import <folder>` copies a save folder (one holding `PARAM.SFO`, as RPCS3 keeps it) into
  the profile's `dev_hdd0/home/00000001/savedata/`, replacing one of the same name, then a recipe
  of the few presses that load it (title, Load, the slot) runs. Stop the PS3 game first (below).
- **Xenia** (`xenia-headless/`, `xbox360/xenia-profile.ts`): `xbox360-mabel`, when `gs-game
  headless` starts it, runs the profile's own portable Xenia under Proton with the profile's own
  Wine prefix (`pfx/`), never EmuDeck's launcher, the player's prefix or their content folder.
  It's built once from copies of the player's executable, licence, `patches/` and shader cache,
  their config with the keyboard as player 1's pad (WinKey binds from the button table, every
  other bind emptied) and the content, cache and storage roots in the profile, and the
  signed-in profile's `Account` and dashboard `FFFE07D1.gpd` only, so a game can save and load
  under the same profile; none of the player's game saves. A fresh prefix shows Xenia's
  disclaimer once and waits; the wrapper records it as answered in the prefix's registry
  (`HKCU\Software\Xenia`, `XEFLAGS`) first. To rebuild it, delete the folder.
- **Saves for Xbox 360 evidence** (`memory-offsets.md`, Xbox 360): `gs-game save-import
  <folder>` copies a title's saves as Xenia keeps them (a folder named by the title id, holding
  `Headers/` and the content folders such as `00000001/SYS-DATA/`) into the profile's
  `content/<signed-in XUID>/`, replacing that title's saves there. Stop the Xbox 360 game first.
- **RetroArch** (`retroarch-headless/`, `common/headless-retroarch.ts`): `gs-game headless` puts
  the profile's `bin/` first on PATH. Its `retroarch` adds one file to the end of the launcher's
  `--appendconfig` list: the network RetroPad (port 55400) and network commands (55355) on,
  `config_save_on_exit`, the history list and runtime logs off (so nothing is written in the
  player's `~/.config/retroarch`), screenshots in the profile's `screenshots/`, and saves in the
  profile's own copy of the save folder the launcher chose (`saves/ngc`, with the GameCube memory
  card and the Dolphin core's settings), copied on first use. It refuses to start when it can't
  tell where saves go, and `gs-game press` refuses a RetroArch that didn't start through it.
  That copy is the GameCube's headless-only memory card (`memory-offsets.md`, GameCube: shared
  saves first): the card file under `retroarch-headless/saves/ngc/User/GC/`. `gs-game
  save-import <save.gci>` puts a shared save on it (`gamecube/gci-card.ts`): it checks the card
  as the console's CARD library does on mount (the id block, both directory and block-map copies,
  their checksums and free counts, the newer copy by its check code), replaces a file of the same
  game code, maker and name, checking the old block chain as it frees it (a Wind Waker `.gci`
  holds all three Quest Logs, so one save replaces the last), writes both copies with the next
  check code, and refuses a card that's a link. The card's region is the save's game code's
  fourth letter (`GZLE01` → `MemoryCardA.USA.raw`). The game makes the card on its first
  headless run; import with no RetroArch running headless.
- **Dreamcast VMUs** (`memory-offsets.md`, Dreamcast: shared saves): Flycast keeps its VMUs in
  RetroArch's *system* folder (`<system>/dc/vmu_save_A1.bin`), not the save folder, so the
  profile's `retroarch` gives a Flycast run the profile's own system folder too
  (`system/dreamcast/`, with a copy of the launcher's `dc/` made on first use; `SYSTEM_SAVES` in
  `common/headless-retroarch.ts`). Until 2026-12-15 headless Dreamcast runs used the player's own
  VMU, which holds their save. `gs-game save-import <save.VMS>` puts a shared save (the `.VMS`
  and the `.VMI` beside it that names it, as save sites share them) on that VMU
  (`dreamcast/vmu-card.ts`): it checks the root block and the directory's chain, replaces a file of
  the same VMU name (checking the old chain as it frees it), and gives the save the highest free
  blocks, chained downward, as the BIOS does. VMU games (they go at block 0) are refused. Start
  the game headless once first (that copies the VMU), stop it, then import. While
  a headless RetroArch runs, any device on the home network can press its buttons on UDP 55400
  (RetroArch binds every interface; the network commands on 55355 already were, for the player's
  launches too).

**Proven on 2026-12-14** (each recipe written before its run, screenshots read after):

- **Demon's Souls** (RPCS3), two runs: the auto-save notice is up by 75 s and `Cross` takes it;
  the logos, then the intro movie, drawn in 3D (the profile kept the game's Write Color Buffers);
  `Start` 35 s later skips to the title, "PRESS START BUTTON", at 120 s. Nothing played past it.
- **The Wind Waker** (RetroArch, Dolphin core), five runs: the title by 45 s, `Start`, and no
  "no memory card" message: the card in Slot A is read. With no save on it the game asks to
  create one; the D-pad didn't move its Yes / No cursor and the stick did (`Stick Left 0.3s`,
  then `A`: "A save file has been created", on the profile's own copy of the card). From then on
  `wait 45s, Start, wait 8s` lands on File Selection (three Quest Logs, New Game).

After the runs the player's RPCS3 `config.yml`, pad config and `games.yml` and their
`retroarch.cfg` had the same checksums, and nothing under their RPCS3 folders, their dev_hdd0 or
ChimeraOS's save folders was newer than the start. Two files in `~/.config/retroarch` were:
ChimeraOS's launcher copies its own `retroarch-core-options.cfg` and the Dolphin remap there on
every launch, the player's too, from the same templates; the profile doesn't change them.

**Screenshots** (`gs-game shot`): gamescope's own (`gamescopectl screenshot`, on the run's own
headless gamescope, its Wayland socket read from the environment it gives the game) for every
emulator: it takes the frame gamescope composites, so a Vulkan window that an X grab gets black
is taken too (Xenia, 2026-12-14). Only when that fails does `shot` fall back to the emulator's
own (RetroArch's network command, RPCS3's F12) or the X grab.

**Xenia** (Sonic Unleashed, 2026-12-14): `Start` (Return) took the intro to the title screen.
Under Wine, Xenia's parent becomes the nearest subreaper (Wine starts a Windows program with a
double fork), so `xbox360-mabel` runs it under its own `gamescopereaper`, inside the launch
wrapper, and the daemon can read it.

**A web page headless** (GNOME Web, 2026-12-21, `pairing.md`'s open question 4): run
`gamescope --backend headless -W 1280 -H 720 -- epiphany --private-instance <url>` the same
way (from a script that records `$!`; in a `… && … &` chain `$!` is the subshell's). What the
run found:
- gamescope writes a `gamescopectl screenshot` only at its next composited frame, and an idle
  page composites none: send a key (`xdotool key shift`) after asking;
- an X grab of the window (`xwd -id`) can lag a change behind, and once stuck it stayed stuck, so
  read the outcome from the daemon (a file, `mabel status`) or the window title, not the
  picture alone;
- `xdotool` clicks take the window's own X coordinates (its 1024×720), not the 1280×720 frame
  gamescope scales it into: a click read off a gamescope screenshot lands 128 px off;
- GNOME Web asks "Set as Default Browser?" on every start (dconf's `ask-for-default`), and
  dismissing it leaves the focus in the address bar: give it its own settings
  (`GSETTINGS_BACKEND=keyfile` and an `XDG_CONFIG_HOME` holding `ask-for-default=false`), as
  `deploy/gs-reset-pairing` does;
- a `data:` URL given on GNOME Web's command line opens as a blank page ("Blank page"); a
  `file://` page opens;
- to try an unreleased daemon page without deploying, run the built bundle (its `.wasm` files
  beside it) as a second daemon on another port, with `HOME`, the `XDG_*` folders and the
  runtime folder all in a scratch folder, so the player's config, socket and pairing stay
  untouched; seed its files with timestamps of now (pairing drops a device unseen for 400 days).

**What a run found**: the Dolphin core's process calls itself "Video thread" and RPCS3's
"AppRun.wrapped", so `gs-game` knows an emulator by its executable (`headless-emulator.ts`);
`shot` had looked for a process named `retroarch` and grabbed a black X window instead. And
`drive press --pid` can't focus RPCS3's window: Qt gives its client-leader window the same
`_NET_WM_PID`, so the press goes to the headless display's focus instead.

### What a headless run touches (2026-12-28)

- `MABEL_WRAPPED=1` in the environment makes RPCS3 and Xenia skip the headless profile.
- A Flatpak emulator writes its shader cache into the player's own `~/.var/app/<id>/cache`; only
  `MESA_SHADER_CACHE_DIR` moves it, not `XDG_CACHE_HOME`.
- ChimeraOS's launcher rewrites `retroarch-core-options.cfg` at each PS1 or N64 launch.

### RetroArch with a config of its own, and a game loaded again (2026-12-30)

- A run with its own config file still writes core options, cheats and playlists into the default profile. Set
  `rgui_config_directory`, `cheat_database_path`, `playlist_directory` and `input_remapping_directory` too.
- RetroArch's own screenshots leave its menu out. Xvfb's `-fbdir <folder>` has the whole screen: it showed "No Cores
  Available" after a reload that was taken for working.
- To close a game and load it again over network commands: `CLOSE_CONTENT` twice, `LOAD_CORE <path>`, then the menu, where
  `MENU_B` is OK. Snes9x's cartridge moved in memory; its RAM didn't.

## What didn't

- **RetroArch's N64 core (mupen64plus-next) segfaulted on this machine** as its CPU core started,
  with either renderer (28-29 November). The `stable-cores` build runs (2026-12-01), and its
  **network RetroPad** drives a game with no window focus: `drive press pad:START` (see "Press
  buttons without focus" below). Its frames don't reach RDRAM, so `drive frame` is black under
  it: take frames from Gopher64.
- **The QuickJS sandbox heap tops out near 1 GB**, the WebAssembly module's ceiling, whatever the
  memory limit. That's relevant to asset jobs, not driving.

## Decisions taken

1. **Input without Python:** `mabel drive` speaks X11 itself
   (`packages/drive/src/common/x11-input.ts`): connection setup, `QueryExtension("XTEST")`,
   `GetKeyboardMapping`, and XTEST `FakeInput`. That's about 200 lines with no dependency and no
   install, and it reads `~/.Xauthority` when the display needs a cookie.
2. **Where it lives:** `mabel drive` in the daemon bundle, beside the N64 memory finder it
   uses. Since 2026-12-08 its code is its own package, `packages/drive` (`docs/refactor-survey.md`
   item 6); the daemon's CLI still dispatches `drive`, because `mabel-plugin verify` runs a
   spec's steps as `<dist/mabel.mjs> drive …`. The screen read is
   `packages/sources/src/platforms/n64/n64-video.ts`.
3. **Reaching known places without anyone playing:** a per-game script of inputs and checks, as
   used for MK64 and SF64. For deeper moments:
   - **TASVideos input recordings** replay from boot to documented frames, but can drift between
     emulator versions;
   - **battery saves** (`.eep`/`.sra`) are portable across emulators;
   - **save states** are tied to one emulator version, so they're the last resort.

## Next steps

1. Done (10:27): `verify.json` `steps` (`press`, `until`, `waitFor`, `frame`), run by
   `mabel-plugin verify` on any emulator. `press` focuses the emulator's window first (by its
   `_NET_WM_PID`); without that, keys went to whatever had focus.
2. Routes for Star Fox 64 and Majora's Mask (MM needs a new file and the opening cutscene).
3. Input that doesn't need focus: checked 2026-11-30, not available here. WSL2's kernel has no
   `/dev/uinput` (no `/dev/input` at all), and Gopher64 takes input only from the keyboard and
   real controllers (no netplay or socket input). What does work: with nobody typing, WSLg gives
   a newly opened emulator window the keyboard, so routes run unattended (Paper Mario's opening
   passed twice that way). A person typing in a Windows app takes it away again; `press` then
   waits up to 30 s and stops rather than type elsewhere.
