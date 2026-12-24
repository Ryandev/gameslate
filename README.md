# GameSlate

[![CI](https://github.com/Ryandev/gameslate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ryandev/gameslate/actions/workflows/ci.yml?query=branch%3Amain) [![Demo page](https://github.com/Ryandev/gameslate/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/Ryandev/gameslate/actions/workflows/pages.yml?query=branch%3Amain) [![Release](https://github.com/Ryandev/gameslate/actions/workflows/release.yml/badge.svg)](https://github.com/Ryandev/gameslate/actions/workflows/release.yml) [![Audit](https://github.com/Ryandev/gameslate/actions/workflows/audit.yml/badge.svg?branch=main)](https://github.com/Ryandev/gameslate/actions/workflows/audit.yml?query=branch%3Amain)

GameSlate runs on your PC while you play, reads what is happening in the game, and shows your map, items and what is left to do on your phone or tablet.

![GameSlate's map page on a phone, showing the first level of Freedoom, a free Doom-style game: the level's outline, the player's marker and the pins around it](tests/ui-baselines/doom-map.png)

_The map page reading Freedoom, a free game (BSD licence). It is the app's own screen from its offline demo check._

Beside the map there are pages for your inventory, your missions, the game's quick-reference pages
(revealed as you progress) and a hint chat that knows your progress and won't spoil what is ahead.
You can try the app in your browser, with nothing to install, at the
[live demo](https://ryandev.github.io/gameslate/demo/); the project's site is
[ryandev.github.io/gameslate](https://ryandev.github.io/gameslate/).

## Supported games and systems

Each system is a plugin in its own repository. A plugin lists the games it can read; this table is
made from the plugin releases this version of GameSlate bundles, so it names only games a plugin
exists for. A plugin existing is not a promise that every part of a game is tracked: each plugin's
README says what it shows and what it does not.

<!-- gameslate:games-table:start -->

| Game | System | Read in | Plugin |
|---|---|---|---|
| Doom | Doom | dsda-doom | [gameslate-idtech1](https://github.com/Ryandev/gameslate-idtech1) 0.10.16 |
| Sonic Adventure | Dreamcast | RetroArch (Flycast core) | [gameslate-dreamcast](https://github.com/Ryandev/gameslate-dreamcast) 0.2.25 |
| The Legend of Zelda: The Wind Waker | GameCube | RetroArch (Dolphin core) | [gameslate-gamecube](https://github.com/Ryandev/gameslate-gamecube) 0.8.30 |
| Banjo-Kazooie | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Body Harvest | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Bomberman Hero | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Castlevania: Legacy of Darkness | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Conker's Bad Fur Day | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Diddy Kong Racing | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Donkey Kong 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Doom 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Dr. Mario 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| F-Zero X | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| GoldenEye 007 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Harvest Moon 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Kirby 64: The Crystal Shards | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Mario Golf | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Mario Kart 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Mario Party | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Mario Party 3 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Mario Tennis | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Paper Mario | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Pokémon Puzzle League | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Pokémon Stadium | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Quest 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Space Station Silicon Valley | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Star Fox 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Super Mario 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Super Smash Bros. | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Wave Race 64 | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Yoshi's Story | Nintendo 64 | RetroArch | [gameslate-n64](https://github.com/Ryandev/gameslate-n64) 0.159.32 |
| Perfect Dark | Perfect Dark | the Perfect Dark PC port | [gameslate-perfectdark](https://github.com/Ryandev/gameslate-perfectdark) 0.5.11 |
| Castlevania: Symphony of the Night | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Chrono Cross | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Chrono Trigger | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Final Fantasy Tactics | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Legend of Mana | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Vagrant Story | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Xenogears | PlayStation | RetroArch or DuckStation | [gameslate-ps1](https://github.com/Ryandev/gameslate-ps1) 0.4.40 |
| Demon's Souls | PlayStation 3 | RPCS3 | [gameslate-ps3](https://github.com/Ryandev/gameslate-ps3) 0.2.16 |
| The Legend of Zelda: Majora's Mask (2 Ship 2 Harkinian) | Ship of Harkinian & 2 Ship 2 Harkinian | Ship of Harkinian and 2 Ship 2 Harkinian | [gameslate-shipofharkinian](https://github.com/Ryandev/gameslate-shipofharkinian) 0.8.22 |
| The Legend of Zelda: Ocarina of Time (Ship of Harkinian) | Ship of Harkinian & 2 Ship 2 Harkinian | Ship of Harkinian and 2 Ship 2 Harkinian | [gameslate-shipofharkinian](https://github.com/Ryandev/gameslate-shipofharkinian) 0.8.22 |
| TimeSplitters 2 | TimeSplitters 2 | TS2 Redux, under Proton | [gameslate-timesplitters2](https://github.com/Ryandev/gameslate-timesplitters2) 0.4.11 |
| Sonic Unleashed | Xbox 360 | Xenia Canary, under Proton | [gameslate-xbox360](https://github.com/Ryandev/gameslate-xbox360) 0.2.27 |

<!-- gameslate:games-table:end -->

You need your own copy of each game. GameSlate does not come with any game and cannot get one for
you: its maps and icons are built on your PC from your own files, using the build button in the
app's Settings.

## Install

Both Linux and Windows are supported. The phone or tablet must be on the same network as the PC.

**Windows.** Download `GameSlate-<version>-Setup.exe` from the
[latest release](https://github.com/Ryandev/gameslate/releases/latest) and run it. It installs for
you alone, with no administrator prompt, puts GameSlate in the tray and opens it in your browser.
The installer is not code-signed, so Windows shows "Windows protected your PC"; check the
`.sha256` file beside the download, then choose "More info" and "Run anyway". On Windows,
GameSlate reads PlayStation games in RetroArch or DuckStation so far.

**Linux.** Download `gameslate-<version>.tar.gz` from the
[latest release](https://github.com/Ryandev/gameslate/releases/latest) and follow the
[manual install steps](docs/install-linux-manual.md): unpack it, add Node.js, start
`gameslate daemon`, and launch your games through `gameslate run`. A one-step installer is being
built (#23) and is not finished.

Then, on either system, open GameSlate in a browser on the PC, turn on "Let other devices on this
network connect" in Settings, Share with another device, and open the link it shows on your phone.

## Is it safe?

- GameSlate reads a game's memory while you play, as speedrun timers do. The daemon only
  reads a game you are playing; it never writes to it. (`gameslate drive`, a developer command that
  ships with it, can press keys into a window, send RetroArch any command it takes, pause and
  resume a program, put a save into an emulator's own profile, and change memory in an emulator it
  starts itself, to test a plugin. It does nothing unless the developer types it.) On Linux it reads only games you start through its launch wrapper,
  which is your consent. As a project rule, GameSlate does not read the memory of games with
  anti-cheat, and none of its plugins is for one.
- Plugins run in a sandbox, read only the game they declare, and never reach the network.
- It sends no data about you or your games, with one exception you control: if you use the hint
  chat, your progress, notes and questions go from your phone straight to the AI you chose, with
  your own key, which stays in that phone's browser. Every server it fetches from (below) can see
  your PC's internet address, as any website you open can.
- Apart from the developer command `gameslate drive`, which downloads BizHawk from GitHub on
  request, it fetches only the plugins you add, their updates, files a plugin pins by hash when you build
  its maps, the headers and icon of a guide site you save, and, on Windows with updates turned on,
  GameSlate's own signed releases. The
  complete list is in [docs/safety.md](docs/safety.md).
- Out of the box only the PC itself can reach GameSlate. Once you turn sharing on, anyone on your
  network can see what GameSlate shows; only a device you pair on the PC can install plugins or
  build maps.
- It is free and open source (MIT): the code is in this repository. What it promises, and what
  holds each promise, is in [PRINCIPLES.md](PRINCIPLES.md).

## Something wrong? Report a problem

[Open a bug report](https://github.com/Ryandev/gameslate/issues/new?template=bug_report.yml). It asks
what happened, which game and version, your operating system and your GameSlate version (Settings,
About). It asks for nothing private, and this page is public, so do not paste keys or pairing codes
into it. A problem with one game's plugin can go in that plugin's repository, in the table above.
For Ocarina of Time and Majora's Mask, that is
[gameslate-shipofharkinian](https://github.com/Ryandev/gameslate-shipofharkinian/issues/new/choose).

## How AI is used here

Most of GameSlate is written with AI. The code is written with Claude Code, Anthropic's coding
assistant, and the commits credit it: as of 23 December 2026 (main at 017f4c9), 1,560 of this
repository's 1,793 commits carry a `Co-Authored-By: Claude` line (Claude Opus and Claude Sonnet). The maintainer,
Ryan Powell, directs the work, owns the project, and is responsible for what ships; he approves
each release on GitHub.

What stands between AI-written code and a release, all of it in this repository:

- Tests live beside the code, and every bug fix gets a regression test; CI runs them on every
  push and pull request, and a nightly run mutates the code to find tests that cannot fail.
- What the app must do is written as numbered criteria in [docs/specs](docs/specs/), and a test
  fails if a criterion has no test naming it.
- Changes are read by separate review agents with their own checklists (correctness, security,
  data licensing, tests and more: [.claude/agents](.claude/agents/)).
- A game's memory addresses are never guessed: they are checked against the game's decompiled
  source or against the game's own screen ([the rule](.claude/rules/memory-offsets.md)).
- No game's files, art or text are committed: they are built on your PC from your own copy
  ([the rule](.claude/rules/data-licensing.md)).

This does not mean the code is free of mistakes or has been audited by anyone outside the project.
The hint chat is an AI too, and can be wrong, so treat its answers as hints.

## Credits

GameSlate reads games through other people's work. Each plugin credits what it relies on in its
manifest, and Settings, About shows them. The main ones, by system:

- **Nintendo 64:** the decompilation and reverse-engineering projects [n64decomp](https://github.com/n64decomp) (Super Mario 64, Mario Kart 64, GoldenEye 007), [banjo.decomp](https://gitlab.com/banjo.decomp/banjo-kazooie), [decomp_dk64](https://github.com/Unstripped/decomp_dk64), [conker-decomp](https://github.com/sholdee/conker-decomp), [Diddy Kong Racing](https://github.com/DavidSM64/Diddy-Kong-Racing), [papermario](https://github.com/pmret/papermario), [sf64](https://github.com/sonicdcer/sf64), [Wave-Race-64](https://github.com/LLONSIT/Wave-Race-64), [yoshis-story](https://github.com/decompals/yoshis-story), [DOOM64-RE](https://github.com/Erick194/DOOM64-RE), [fzerox](https://github.com/inspectredc/fzerox), [Kirby64Ret](https://github.com/Kirby64Ret/kirby64), [mariogolf64](https://github.com/monde-lointain/mariogolf64), [mariopartyrd](https://github.com/mariopartyrd), [hm64-decomp](https://github.com/harvestwhisperer/hm64-decomp), [Quest64-Decomp](https://github.com/Rainchus/Quest64-Decomp), [ssb-decomp-re](https://github.com/VetriTheRetri/ssb-decomp-re), [sssv](https://github.com/mkst/sssv), [Body Harvest](https://github.com/jaytheham/body-harvest-decompilation), [Bomberhackers](https://github.com/Bomberhackers/bmhero), [k64ret](https://github.com/k64ret), [pret](https://github.com/pret) and [AngheloAlf](https://github.com/AngheloAlf); and the emulators [RetroArch with mupen64plus-next](https://github.com/libretro/RetroArch), [BizHawk](https://github.com/TASEmulators/BizHawk), [ares](https://github.com/ares-emulator/ares) and [Gopher64](https://github.com/gopher64/gopher64).
- **PlayStation:** [rood-reverse](https://github.com/ser-pounce/rood-reverse) (Vagrant Story), [lom-decomp](https://github.com/celophi/lom-decomp) (Legend of Mana), [Noah](https://github.com/yaz0r/Noah) (Xenogears), [sotn-decomp](https://github.com/Xeeynamo/sotn-decomp) (Symphony of the Night), [fft_decomp](https://github.com/adamrt/fft_decomp) (Final Fantasy Tactics), and the emulators [RetroArch](https://github.com/libretro/RetroArch) with [Beetle PSX](https://github.com/libretro/beetle-psx-libretro), [SwanStation](https://github.com/libretro/swanstation) and [PCSX-ReARMed](https://github.com/libretro/pcsx_rearmed).
- **GameCube:** [zeldaret/tww](https://github.com/zeldaret/tww) (The Wind Waker's decompilation), the [Wind Waker Randomizer](https://github.com/LagoLunatic/wwrando) and RetroArch's [Dolphin core](https://github.com/libretro/dolphin).
- **Dreamcast:** [reshaped/sonic-adventure](https://github.com/reshaped/sonic-adventure) and RetroArch's [Flycast core](https://github.com/flyinghead/flycast).
- **PlayStation 3:** [RPCS3](https://github.com/RPCS3/rpcs3), and for Demon's Souls [Soulbrandt](https://github.com/JonathanDC64/Soulbrandt), [DemonSave-PS3](https://github.com/jij3x/DemonSave-PS3), [DeS-SaveEdit](https://github.com/Wulf2k/DeS-SaveEdit), [SoulsFormats](https://github.com/JKAnderson/SoulsFormats) and [soulstruct](https://github.com/Grimrukh/soulstruct).
- **Xbox 360:** [Xenia Canary](https://github.com/xenia-canary/xenia-canary) and [hedge-dev/SWA](https://github.com/hedge-dev/SWA) (Sonic Unleashed's reverse-engineered headers).
- **Ocarina of Time and Majora's Mask:** [Ship of Harkinian](https://github.com/HarbourMasters/Shipwright) and [2 Ship 2 Harkinian](https://github.com/2ship2harkinian/2ship2harkinian) by Harbour Masters, [libultraship](https://github.com/Kenix3/libultraship), and the decompilations [zeldaret/oot](https://github.com/zeldaret/oot) and [zeldaret/mm](https://github.com/zeldaret/mm).
- **Doom:** [dsda-doom](https://github.com/dsda-org/dsda-doom), and [Freedoom](https://freedoom.github.io/), the free game data our tests and pictures use.
- **Perfect Dark:** the [PC port](https://github.com/perfect-dark-pc-port/perfect_dark) and the [decompilation it is built from](https://github.com/n64decomp/perfect_dark).
- **TimeSplitters 2:** TS2 Redux, and [Proton](https://github.com/ValveSoftware/Proton), which runs it on Linux.

Also credited in the plugins: [RetroAchievements](https://retroachievements.org/) and the speedrun
and TAS community ([TASVideos](https://tasvideos.org/)) for notes and replays that addresses were
checked against. The packages bundled into releases are listed, with their licences, in
`THIRD_PARTY_LICENSES.txt` in each release and in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Disclaimer

GameSlate is an unofficial, free, open source project. It is not made, endorsed or sponsored by, or
affiliated with, any game's publisher or developer, or any console maker. Game and console names
are trademarks of their owners and are used only to say what GameSlate works with. This repository
contains no games, ROMs, or artwork or audio copied from them: maps and pictures are built on your
own PC from your own copy of the game.

If you hold rights in something you think this repository contains, please
[open an issue](https://github.com/Ryandev/gameslate/issues/new) saying what and where, and it
will be looked at promptly.

## More

- [Developing GameSlate](docs/development.md): the code, the commands, writing a plugin.
- [Installing on Linux by hand](docs/install-linux-manual.md), and [what GameSlate fetches](docs/safety.md).
- [How the design fits together](docs/architecture-v3.md); the working rules are in `CLAUDE.md` and `.claude/rules/`.

## Licence

MIT (see `LICENSE`). Release archives include the licences of the packages they bundle
(`THIRD_PARTY_LICENSES.txt`).
