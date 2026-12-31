# Mabel

[![CI](https://github.com/mabelguide/mabelguide/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide/actions/workflows/ci.yml?query=branch%3Amain) [![Demo page](https://github.com/mabelguide/mabelguide/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide/actions/workflows/pages.yml?query=branch%3Amain) [![Release](https://github.com/mabelguide/mabelguide/actions/workflows/release.yml/badge.svg)](https://github.com/mabelguide/mabelguide/actions/workflows/release.yml) [![Audit](https://github.com/mabelguide/mabelguide/actions/workflows/audit.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide/actions/workflows/audit.yml?query=branch%3Amain)

Mabel runs on your PC while you play, reads what is happening in the game, and shows your map, items and what is left to do on your phone or tablet.

Mabel was called GameSlate until December 2026.

![Mabel's map page on a phone, showing the first level of Freedoom, a free Doom-style game: the level's outline, the player's marker and the pins around it](tests/ui-baselines/doom-map.png)

_The map page reading Freedoom, a free game (BSD licence). It is the app's own screen from its offline demo check._

Beside the map there are pages for your inventory, your missions, the game's quick-reference pages
(revealed as you progress) and a hint chat that knows your progress and won't spoil what is ahead.
You can try the app in your browser, with nothing to install, at the
[live demo](https://mabelguide.github.io/mabelguide/demo/); the project's site is
[mabelguide.github.io/mabelguide](https://mabelguide.github.io/mabelguide/).

## Supported games and systems

Each system is a plugin in its own repository, and a plugin lists the games it can read:
[mabelguide-blasphemous](https://github.com/mabelguide/mabelguide-blasphemous),
[mabelguide-hollow-knight](https://github.com/mabelguide/mabelguide-hollow-knight),
[mabelguide-dreamcast](https://github.com/mabelguide/mabelguide-dreamcast),
[mabelguide-gamecube](https://github.com/mabelguide/mabelguide-gamecube),
[mabelguide-idtech1](https://github.com/mabelguide/mabelguide-idtech1),
[mabelguide-n64](https://github.com/mabelguide/mabelguide-n64),
[mabelguide-perfectdark](https://github.com/mabelguide/mabelguide-perfectdark),
[mabelguide-ps1](https://github.com/mabelguide/mabelguide-ps1),
[mabelguide-ps3](https://github.com/mabelguide/mabelguide-ps3),
[mabelguide-shipofharkinian](https://github.com/mabelguide/mabelguide-shipofharkinian),
[mabelguide-snes](https://github.com/mabelguide/mabelguide-snes),
[mabelguide-timesplitters2](https://github.com/mabelguide/mabelguide-timesplitters2),
[mabelguide-twilight-princess](https://github.com/mabelguide/mabelguide-twilight-princess) and
[mabelguide-xbox360](https://github.com/mabelguide/mabelguide-xbox360). Each repository's README names
its games and says what is shown for each and what is not: a plugin existing for a game is not a
promise that every part of it is tracked. The app's Settings lists the plugins installed, with their
versions.

You need your own copy of each game. Mabel does not come with any game and cannot get one for
you: its maps and icons are built on your PC from your own files, using the build button in the
app's Settings.

## Install

Get it from the [latest release](https://github.com/mabelguide/mabelguide/releases/latest). The releases up
to 2.4.2 are early builds under the old name.

Both Linux and Windows are supported. The phone or tablet must be on the same network as the PC.

**Windows.** Download `Mabel-<version>-Setup.exe` from the
latest release and run it. It installs for
you alone, with no administrator prompt, puts Mabel in the tray and opens it in your browser.
The installer is not code-signed, so Windows shows "Windows protected your PC"; check the
`.sha256` file beside the download, then choose "More info" and "Run anyway". On Windows,
Mabel reads PlayStation games in RetroArch or DuckStation, and only Castlevania: Symphony of the
Night has been tried there. It also reads Ship of Harkinian 9.3.3 and
2 Ship 2 Harkinian 4.0.2 and 5.0.1, as their official Windows downloads; any other version is
refused, and the other PC ports are read on Linux only.

Those two on Windows, beside Linux:

- Start the game as you always do, and press Allow the first time Mabel asks to read it. There is
  no launch option to set.
- Enemies have health bars there too, but one going down hasn't been watched on Windows yet.
- Mabel checks that the program is the official one. It doesn't check mods, and a modded game may
  show wrong things.
- Keep the game in a folder of its own under `Games` in your user folder, such as
  `Games\ShipOfHarkinian`. Mabel asks before it builds maps from it. On the Desktop, in Downloads
  or in Documents it reads the game but builds no maps, since your own files are there.
- Building every map took 11 to 18 minutes on a Windows 11 laptop with the game closed. With the game
  running, Ocarina of Time's took about 50, since a build gives way to its game.
- They have been checked place by place, not played through: later dungeons' items, other forms and
  randomizer files haven't been watched on Windows.

**Linux.** On Linux, one line installs it. Run this in a terminal on the PC:

```
curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/v2.5.0/deploy/linux/install.sh | sh
```

The one-line install checks the release before it runs anything, puts Mabel and its console launchers (`n64-mabel` and the like)
in your home folder, and starts it. It doesn't update itself: run the line again to update. To do
it by hand, download `mabel-<version>.tar.gz` from the
latest release and follow the
[manual install steps](docs/install-linux-manual.md): unpack it, add Node.js, start
`mabel daemon`, and launch your games through `mabel run`.

Then, on either system, open Mabel in a browser on the PC, press "Connect a phone or tablet"
(on Linux without a tray, `mabel connect` opens the same page), or turn on "Let other devices on
this network connect" in Settings, Share with another device, and open the link it shows on your phone.

## Is it safe?

- Mabel reads a game's memory while you play, as speedrun timers do. The daemon only
  reads a game you are playing; it never writes to it. (`mabel drive`, a developer command that
  the builds players install leave out, can press keys into a window, send RetroArch any command it takes, pause and
  resume a program, put a save into an emulator's own profile, and change memory in an emulator it
  starts itself, to test a plugin. It does nothing unless the developer types it.) On Linux it reads only games you start through its launch wrapper,
  which is your consent. As a project rule, Mabel does not read the memory of games with
  anti-cheat, and none of its plugins is for one. It is for single-player games: nothing is built for
  playing against other people ([which games we support](docs/which-games.md)).
- Plugins run in a sandbox, read only the game they declare, and never reach the network.
- It sends no data about you or your games, with one exception you control: if you use the hint
  chat, each question goes from your phone straight to the AI you chose, with everything listed under
  [How AI is used here](#how-ai-is-used-here), your notes among it: don't keep passwords or keys in
  notes. Your own key stays in that phone's
  browser. Every server it fetches from (below) can see
  your PC's internet address, as any website you open can.
- Apart from the developer command `mabel drive`, which downloads BizHawk from GitHub on
  request, it fetches only the plugins you add, their updates, files a plugin pins by hash when you build
  its maps, the headers and icon of a guide site you save, and, on Windows with updates turned on,
  Mabel's own signed releases. The
  complete list is in [docs/safety.md](docs/safety.md).
- Out of the box only the PC itself can reach Mabel. Once you turn sharing on, anyone on your
  network can connect, but a device sees nothing and changes nothing until you pair it on the PC.
  Turn sharing off and only the PC reaches it again. The one exception is the very first device to open Mabel on a new install or after a factory reset: it becomes the primary device. Open Mabel on the PC first and that is the PC.
- It is free and open source ([GNU GPL](#licence)): the code is in this repository. What it promises,
  and what holds each promise, is in [PRINCIPLES.md](PRINCIPLES.md).

## Something wrong? Report a problem

[Open a bug report](https://github.com/mabelguide/mabelguide/issues/new?template=bug_report.yml). It asks
what happened, which game and version, your operating system and your Mabel version (Settings,
About). It asks for nothing private, and this page is public, so do not paste keys or pairing codes
into it. A problem with one game's plugin can go in that plugin's repository, in the table above.
For Ocarina of Time and Majora's Mask, that is
[mabelguide-shipofharkinian](https://github.com/mabelguide/mabelguide-shipofharkinian/issues/new/choose).

## How AI is used here

Most of Mabel is written with AI. The code is written with Claude Code, Anthropic's coding
assistant, and the commits credit it: as of 23 December 2026 (main at 017f4c9), 1,560 of this
repository's 1,793 commits carry a `Co-Authored-By: Claude` line (Claude Opus and Claude Sonnet). The maintainer,
Ryan Powell, directs the work, owns the project, and is responsible for what ships, and
approves each release on GitHub.

What stands between AI-written code and a release, all of it in this repository:

- Tests live beside the code, and a bug fix is meant to come with a test that fails without it.
  CI runs them on every push to main and every pull request; a full run on 29 December 2026 passed
  18,087. Every night, mutation tests change the code to find tests that cannot fail.
- Types and strict code rules are checked on the same runs. The known warnings are counted, and
  a change that raises a count is refused ([the counts](lint-caps.json)).
- Every outside package is checked for known security problems and for its licence, on the same runs
  and again every night ([what fails it](docs/specs/audit.md)).
- Every night, broken and random input is fed to the code that reads files and messages
  Mabel doesn't control ([how](docs/specs/fuzz.md)).
- What the app must do is written as numbered criteria in [docs/specs](docs/specs/), and a test
  fails if a criterion has no test naming it.
- Changes are read by separate review agents with their own checklists (correctness, security,
  data licensing, tests and more: [.claude/agents](.claude/agents/)).
- AI has audited the whole of this repository for security, on dates we list
  ([the audits](docs/security-audits.md)). On 23 December 2026 the public repositories and their history
  were searched for games' files, and none were found; written text has not been compared yet (#306).
- A game's memory addresses are never guessed: they are checked against the game's decompiled
  source or against the game's own screen ([the rule](.claude/rules/memory-offsets.md)).
- No game's files, art or text are committed: they are built on your PC from your own copy
  ([the rule](.claude/rules/data-licensing.md)).

This does not mean the code is free of mistakes or has been audited by anyone outside the project.
The hint chat is an AI too, and can be wrong, so treat its answers as hints.

It runs only once you set up an AI of your own in Settings, Chat AI. Each question sends
your AI where you are, what you have, your progress, who is nearby, the map's pins, what's in the
room, the guide's lines about it, your notes from every area, and the last messages of the chat.
Notes that look like a key are left out, but Mabel can't spot every secret: don't keep passwords
or keys in notes.

## Credits

Mabel reads games through other people's work. Each plugin credits what it relies on in its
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

Mabel is an unofficial, free, open source project. It is not made, endorsed or sponsored by, or
affiliated with, any game's publisher or developer, or any console maker. Game and console names
are trademarks of their owners and are used only to say what Mabel works with. This repository
contains no games, ROMs, or artwork or audio copied from them: maps and pictures are built on your
own PC from your own copy of the game.

If you hold rights in something you think this repository contains, please
[open an issue](https://github.com/mabelguide/mabelguide/issues/new) saying what and where, and it
will be looked at promptly.

## More

- [Developing Mabel](docs/development.md): the code, the commands, writing a plugin.
- [Installing on Linux by hand](docs/install-linux-manual.md), and [what Mabel fetches](docs/safety.md).
- [How the design fits together](docs/architecture-v3.md); the working rules are in `CLAUDE.md` and `.claude/rules/`.

## Licence

Mabel is free software under the GNU General Public License, version 3 or later (`LICENSE`),
with one added permission ([PLUGIN-EXCEPTION.md](PLUGIN-EXCEPTION.md)): **a plugin may carry any
licence, closed ones included,** and may be distributed together with Mabel. The plugin kit,
[`@mabelguide/sdk`](packages/sdk) and the template a new plugin starts from, is MIT.

Releases up to 2.4.2 stay under the MIT licence they came with. Release archives include the
licences of the packages they bundle (`THIRD_PARTY_LICENSES.txt`).

Copyright (C) 2026 Ryan Powell. Mabel comes with no warranty, to the extent the law allows.
