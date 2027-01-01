# Developing Mabel

Moved here from the README when it was rewritten for players (#313). Nothing here was removed.

## Try the site and the demo yourself

The project's site, [mabelguide.github.io/mabelguide](https://mabelguide.github.io/mabelguide/), says what
Mabel does, and its [live demo](https://mabelguide.github.io/mabelguide/demo/) runs Freedoom beside
the real app, with nothing to install. Both are built by
[`.github/workflows/pages.yml`](../.github/workflows/pages.yml), send nothing anywhere, and are
specified in [specs/site.md](specs/site.md) and [specs/demo-page.md](specs/demo-page.md). Build them
yourself with `yarn build && yarn build:demo && yarn site:shots`.

A site built here lists the games of `tools/site/support.json`. The published one lists each plugin's newest
release, and is made again when `yarn release-plugins` has released one (SITE-52 to SITE-54); one released by hand needs
`gh workflow run site-follow.yml --ref main`, or waits hours for GitHub's timer. To see that list here, `GITHUB_TOKEN="$(gh auth token)" node tools/site/released.mjs <new folder>`,
then build with `MABEL_SITE_SUPPORT=<new folder>/support.json`.

## Plugins

Games come in plugins. Each is its own repository, released separately and installed by the core
(`plugins.lock.json` pins the ones `yarn build` fetches into `dist/plugins` for `yarn ui:demo` and deploys; a release bundles none, PLUGINS-69).

Nothing from a game is committed to any of these repositories. Maps, icons and anything else
taken from a game are built on your PC from your own files: use the build button in the app's
settings, or run `mabel extract-assets <game>`.

Anyone can write a plugin: `yarn dlx -p @mabelguide/sdk mabel-plugin init` scaffolds one, and
[plugin-architecture.md](plugin-architecture.md) describes the contract. Plugins run in
a sandbox (QuickJS), all of their code, may read only the game process they declare, and never
reach the network: the daemon fetches the files they declare.

## The code

Yarn 4 workspaces, TypeScript throughout.

| Path | What |
|---|---|
| `packages/sdk` | `@mabelguide/sdk` on npm: the game-state schema, conditions, the plugin contract and the `mabel-plugin` CLI |
| `packages/sources` | Ways to read games: ELF/PE build ids, `/proc` memory, N64 RAM inside an emulator |
| `packages/drive` | `mabel drive`: runs an emulator of its own to check a plugin or a screen, and can press keys into a window, send RetroArch any command, pause and resume a program, put a save into an emulator's profile, and change RAM in an emulator it starts (a developer tool) |
| `packages/daemon` | The PC service: plugin sandbox, WebSocket and HTTP, asset extraction |
| `packages/web` | The phone app (Vite and React) |
| `plugins.lock.json` | The plugins `yarn build` fetches into `dist/plugins` (none are in a release), pinned by sha256 |

```sh
yarn install
yarn check      # typecheck, lint caps, prettier, tests
yarn build      # dist/mabel.mjs, the web app, the pinned plugins
yarn ui:demo    # the app in a headless browser, against demo game sessions
yarn build:demo # the site in packages/web/dist-demo, the demo in its demo/ (after yarn build)
```

`CLAUDE.md` and `.claude/rules/` hold the project's working rules. The design is in
[architecture-v3.md](architecture-v3.md).
