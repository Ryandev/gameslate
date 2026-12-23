# GameSlate

[![CI](https://github.com/Ryandev/gameslate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ryandev/gameslate/actions/workflows/ci.yml?query=branch%3Amain) [![Demo page](https://github.com/Ryandev/gameslate/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/Ryandev/gameslate/actions/workflows/pages.yml?query=branch%3Amain) [![Release](https://github.com/Ryandev/gameslate/actions/workflows/release.yml/badge.svg)](https://github.com/Ryandev/gameslate/actions/workflows/release.yml) [![Audit](https://github.com/Ryandev/gameslate/actions/workflows/audit.yml/badge.svg?branch=main)](https://github.com/Ryandev/gameslate/actions/workflows/audit.yml?query=branch%3Amain)

A second screen for PC games. GameSlate runs on your gaming PC, reads what's happening in the game
you're playing, and shows it on your phone or tablet: where you are on a map, what you're carrying,
what's left to do, and a hint chat that knows your progress and won't spoil what's ahead.

It's built for a couch setup (it's developed on [ChimeraOS](https://chimeraos.org)), and works on
any Linux gaming PC.

## What you get

- **Map:** where you are, which way you're facing, and the pins around you (chests, exits,
  collectibles, enemies), drawn from your own copy of the game.
- **Inventory and missions:** items, counters, objectives and side quests, updated live.
- **Reference:** the game's quick-reference pages, revealed as you progress.
- **Hint chat:** ask an LLM (Claude, Gemini or OpenRouter, with your own key) for help. GameSlate
  gives it your live state, and only the hints you've already earned.
- **Several screens:** a tablet for the map and a phone for chat, kept in sync.

## Try it in the browser

The project's site, [ryandev.github.io/gameslate](https://ryandev.github.io/gameslate/), says what
GameSlate does, and its [live demo](https://ryandev.github.io/gameslate/demo/) runs Freedoom beside
the real app, with nothing to install. Both are built by
[`.github/workflows/pages.yml`](.github/workflows/pages.yml), send nothing anywhere, and are
specified in [docs/specs/site.md](docs/specs/site.md) and
[docs/specs/demo-page.md](docs/specs/demo-page.md). Build them yourself with
`yarn build && yarn build:demo && yarn site:shots`.

## Games

Games come in plugins. Each is its own repository, released separately and installed by the core:

| Plugin | Games |
|---|---|
| [gameslate-n64](https://github.com/Ryandev/gameslate-n64) | 28 Nintendo 64 games in RetroArch: Mario Kart 64, Super Mario 64, GoldenEye 007, Star Fox 64, Banjo-Kazooie, Donkey Kong 64, Paper Mario and more (see its support table) |
| [gameslate-idtech1](https://github.com/Ryandev/gameslate-idtech1) | Doom, Doom II, Final Doom, SIGIL and more, in dsda-doom |
| [gameslate-shipofharkinian](https://github.com/Ryandev/gameslate-shipofharkinian) | Ocarina of Time (Ship of Harkinian) and Majora's Mask (2 Ship 2 Harkinian) |
| [gameslate-perfectdark](https://github.com/Ryandev/gameslate-perfectdark) | Perfect Dark (the PC port) |
| [gameslate-timesplitters2](https://github.com/Ryandev/gameslate-timesplitters2) | TimeSplitters 2 (TS2 Redux, under Proton) |
| [gameslate-ps3](https://github.com/Ryandev/gameslate-ps3) | Demon's Souls (the European disc, in RPCS3) |
| [gameslate-xbox360](https://github.com/Ryandev/gameslate-xbox360) | Sonic Unleashed (the disc, in Xenia Canary under Proton) |

Nothing from a game is committed to any of these repositories. Maps, icons and anything else
taken from a game are built on your PC from your own files: use the build button in the app's
settings, or run `gameslate extract-assets <game>`.

Anyone can write a plugin: `yarn dlx -p @gameslate/sdk gameslate-plugin init` scaffolds one, and
[docs/plugin-architecture.md](docs/plugin-architecture.md) describes the contract. Plugins run in
a sandbox (QuickJS), all of their code, may read only the game process they declare, and never
reach the network: the daemon fetches the files they declare.

## Install

You need a Linux PC (x86-64), and the phone on the same network.

1. Download `gameslate-<version>.tar.gz` from the
   [releases](https://github.com/Ryandev/gameslate/releases), check it against the `.sha256`
   beside it, and unpack it into `~/.local/share/gameslate` (the archive holds a
   `gameslate-<version>/` folder, which `--strip-components=1` drops):
   `mkdir -p ~/.local/share/gameslate && tar xzf gameslate-<version>.tar.gz --strip-components=1 -C ~/.local/share/gameslate`.
2. Unpack Node.js 22 or newer ([nodejs.org](https://nodejs.org/en/download), the Linux x64
   binary) into `~/.local/share/gameslate/node`, so that `~/.local/share/gameslate/node/bin/node`
   exists. GameSlate brings its own Node because gaming distributions often have none.
3. Copy `bin/gameslate` and the console launch wrappers (`bin/n64-gameslate`, `bin/ps1-gameslate`,
   `bin/ngc-gameslate`, `bin/dreamcast-gameslate`, `bin/ps3-gameslate`,
   `bin/xbox360-gameslate`) into `~/.local/bin`.
4. Start it: `~/.local/bin/gameslate daemon`. At first it answers only this PC
   (`http://localhost:4310/`): to open it on your phone, turn on "Let other devices on this
   network connect" in its Settings → Share with another device, in a browser on this PC.
   `gameslate status` then prints the link to open on your phone (`http://<pc>.local:4310/`),
   GameSlate's certificate's fingerprint (to compare, if you like, with the one your phone
   installs) and the devices you've paired. The gaming PC (ChimeraOS), whose own browser is
   on the TV, sets `GAMESLATE_NETWORK_ACCESS=always` (the lines of the release's
   `gameslate.service` between `# gaming-pc-only: begin` and `# gaming-pc-only: end`), so
   phones can always connect. A phone opens the link once, installs GameSlate's certificate as
   the page says, and then uses GameSlate over https. Any device on your Wi-Fi can see what GameSlate shows and
   change pins and notes; only a device you add from GameSlate on this PC (Settings → Share with
   another device → Add a device, or `gameslate pairing` in a terminal on the PC) can install
   plugins or build maps. Your AI key stays in your phone's browser and is never
   sent to the PC. Pages from other websites can't change anything. The daemon answers only to the PC's own names (`<pc>`, `<pc>.local`) and
   addresses; list any other name you reach it by in `GAMESLATE_ALLOWED_HOSTS` (comma separated).
   To start it at login on a desktop, copy `gameslate.service` into `~/.config/systemd/user/`,
   delete the lines between `# gaming-pc-only: begin` and `# gaming-pc-only: end` (they keep the
   network switch on, which you turn on and off yourself in Settings), and run
   `systemctl --user enable --now gameslate`. The one-step install
   (`docs/specs/linux-install.md`) does all of this for you.
5. Launch games through GameSlate: it reads the memory only of games started through its
   launch wrapper, and adding the wrapper to a game is your consent to read that game (a plugin
   can never reach another program, such as your browser). In Steam, set the game's launch
   options to `~/.local/bin/gameslate run -- %command%`. For console games on ChimeraOS,
   `n64-gameslate`, `ps1-gameslate`, `ngc-gameslate` and `dreamcast-gameslate` do the same for
   the system's N64, PS1, GameCube and Dreamcast launchers, and `ps3-gameslate <game folder>`
   runs RPCS3's AppImage (`~/Applications/rpcs3.AppImage`) on a PS3 game, and
   `xbox360-gameslate <disc image>` runs EmuDeck's Xenia (under Proton) on an Xbox 360 game. A game GameSlate knows
   but you started another way isn't read: the app says "Launch <game> through GameSlate to read it",
   with that launch option.
6. The release has the plugins in the table above built in. To add another, open the settings (the
   cog) on your phone, paste the plugin's manifest URL under "Add plugin" (for a GitHub release,
   `https://github.com/<owner>/<repo>/releases/latest/download/manifest.json`), check the games and
   permissions it shows, and confirm. Added plugins live in `~/.local/share/gameslate/installed/`.

GameSlate never reads the memory of games with anti-cheat. The daemon fetches only these, over
https from public addresses (never your local network, redirects included), and sends nothing
about you or your games:

- **A plugin you add.** When you look up a URL under the settings' "Add plugin", it fetches that
  URL (a plugin's `manifest.json`, or a zip and the `.zip.sha256` beside it). When you confirm,
  it fetches the zip the manifest names.
- **Updates for plugins you added by a manifest URL.** It re-reads each of those URLs a minute after
  it starts, then hourly, and when you open the settings (at most once a minute). When a newer
  version installs (by itself if it asks for no new permissions, else after you confirm), it fetches
  that version's zip. A plugin added as a plain zip, and the plugins built into the release, are never
  checked.
- **Files a plugin declares as downloads, when you build its maps.** A plugin may name exact files
  it needs from the web, each pinned by its sha256 and shown among its permissions (adding or
  changing one asks again). The daemon fetches them only when a build for that game starts,
  refuses any whose hash differs, and keeps them in `~/.local/share/gameslate/downloads/`, so
  each is fetched once. Of GameSlate's own plugins only Ship of Harkinian has one: Ship of
  Harkinian's own source at the version GameSlate supports
  (`codeload.github.com/HarbourMasters/Shipwright/tar.gz/0dc6989…`, about 11 MB), which gives
  Ocarina of Time's chest and Gold Skulltula pins their names and requirements.
- **Never for chat.** The chat goes from each phone or tablet straight to the AI set up on it in
  Settings → Chat AI, with a key kept on that device; the PC relays nothing.

## Develop

Yarn 4 workspaces, TypeScript throughout.

| Path | What |
|---|---|
| `packages/sdk` | `@gameslate/sdk` on npm: the game-state schema, conditions, the plugin contract and the `gameslate-plugin` CLI |
| `packages/sources` | Ways to read games: ELF/PE build ids, `/proc` memory, N64 RAM inside an emulator |
| `packages/daemon` | The PC service: plugin sandbox, WebSocket and HTTP, asset extraction |
| `packages/web` | The phone app (Vite and React) |
| `plugins.lock.json` | The plugins a build bundles, pinned to their releases by sha256 |

```sh
yarn install
yarn check      # typecheck, lint caps, prettier, tests
yarn build      # dist/gameslate.mjs, the web app, the pinned plugins
yarn ui:demo    # the app in a headless browser, against demo game sessions
yarn build:demo # the site in packages/web/dist-demo, the demo in its demo/ (after yarn build)
```

`CLAUDE.md` and `.claude/rules/` hold the project's working rules. The design is in
[docs/architecture-v3.md](docs/architecture-v3.md).

## Licence

MIT (see `LICENSE`). Release archives include the licences of the packages they bundle
(`THIRD_PARTY_LICENSES.txt`).
