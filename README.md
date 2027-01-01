# Mabel

[![CI](https://github.com/mabelguide/mabelguide/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide/actions/workflows/ci.yml?query=branch%3Amain) [![Demo page](https://github.com/mabelguide/mabelguide/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide/actions/workflows/pages.yml?query=branch%3Amain) [![Release](https://github.com/mabelguide/mabelguide/actions/workflows/release.yml/badge.svg)](https://github.com/mabelguide/mabelguide/actions/workflows/release.yml) [![Audit](https://github.com/mabelguide/mabelguide/actions/workflows/audit.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide/actions/workflows/audit.yml?query=branch%3Amain)

**Your missing game guide.** See where to go and what you've missed, without spoilers, as you play along.

Mabel runs on your gaming PC, reads the game you're playing, and shows your map, items and next step on a phone, a tablet or a spare monitor.

**[Website](https://mabelguide.github.io/mabelguide/)** · **[Try the demo](https://mabelguide.github.io/mabelguide/demo/)** · **[Supported games](https://mabelguide.github.io/mabelguide/#games)** · **[FAQ](https://mabelguide.github.io/mabelguide/faq/)** · **[Discord](https://discord.gg/nb8NW72Skd)**

![A Doom-style game on a monitor, with Mabel's map on a tablet and its items on a phone beside it](docs/pictures/devices.png)

_Pictures: Freedoom, a free game._

## Install

You need your own copy of each game. Mabel comes with none, and builds its maps on your PC from your files.

**Windows (in testing):** download `Mabel-<version>-Setup.exe` from the [latest release](https://github.com/mabelguide/mabelguide/releases/latest) and run it. It isn't code-signed yet, so Windows warns you first: [what to press, and which games it reads](docs/install-windows.md).

**Linux:** one line installs it.

```
curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/v2.6.0/deploy/linux/install.sh | sh
```

From Mabel 2.7.0 it keeps itself up to date (Settings → Updates turns that off). Coming from 2.6.0 or older: on Linux, run the line once more first; on Windows, turn it on once in Settings → Updates. You can also [install by hand](docs/install-linux-manual.md). On Linux, start each game through Mabel: [set `mabel run` as its launch command](docs/install-linux-manual.md), step 5.

Then open Mabel on the PC and press "Connect a phone or tablet". Both must be on the same network.

## Security

- **It only reads.** It never changes your game or your saves, and no plugin is for a game with anti-cheat.
- **It stays at home.** No account, no tracking. Two things can leave your PC, and only if you use them: Chat, to the AI you chose, and a problem report, which you read before you send it.
- **Plugins are boxed in.** Each game's plugin runs in a sandbox with no network.

[What we promise, and what holds it](PRINCIPLES.md) · [Everything Mabel fetches](docs/safety.md)

## Help, or join in

- **Something wrong?** [Report a problem](https://github.com/mabelguide/mabelguide/issues/new?template=bug_report.yml). The page is public, so leave out keys and pairing codes.
- **Your game isn't there?** [Vote for it on Discord](https://discord.gg/nb8NW72Skd), or [make a plugin for it](packages/sdk).
- **Work on Mabel:** [how to build and run it](docs/development.md), and [how it fits together](docs/architecture-v3.md). Each system's plugin has [its own repository](https://github.com/mabelguide).

## How it's made

Most of Mabel is written with AI. The maintainer, Ryan Powell, directs the work and approves each release. [How AI is used, and what checks it](docs/how-ai-is-used.md).

Mabel reads games through other people's work: decompilations, emulators and fan research. [Credits](docs/credits.md).

## Licence

Free software under the [GNU GPL, version 3 or later](LICENSE). [Plugins may carry any licence](PLUGIN-EXCEPTION.md), and the [plugin kit](packages/sdk) is MIT. Releases up to 2.4.2 stay under MIT.

Mabel is [unofficial](docs/credits.md#disclaimer): not made or endorsed by any game's publisher or console maker, whose names belong to their owners. Think something here is yours? [Tell us](https://github.com/mabelguide/mabelguide/issues/new) and we'll look at it promptly.

Copyright (C) 2026 Ryan Powell. No warranty, to the extent the law allows. Mabel was called GameSlate until December 2026.
