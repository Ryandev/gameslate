# mabelguide-{{id}}

[![CI](https://github.com/mabelguide/mabelguide-{{id}}/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide-{{id}}/actions/workflows/ci.yml?query=branch%3Amain) [![Release](https://github.com/mabelguide/mabelguide-{{id}}/actions/workflows/release.yml/badge.svg)](https://github.com/mabelguide/mabelguide-{{id}}/actions/workflows/release.yml) [![Audit](https://github.com/mabelguide/mabelguide-{{id}}/actions/workflows/audit.yml/badge.svg?branch=main)](https://github.com/mabelguide/mabelguide-{{id}}/actions/workflows/audit.yml?query=branch%3Amain)
A [Mabel](https://www.npmjs.com/package/@mabelguide/sdk) plugin for {{name}}.

## Add it to Mabel

Scan this code with Mabel (Settings → Plugins → Scan a QR code), or type its address there. The code is
only this repository's address, `https://github.com/mabelguide/mabelguide-{{id}}`: Mabel finds the latest release
from it and keeps the plugin up to date. A phone's own camera opens this page.

![QR code of this repository's address](docs/qr.svg)

`yarn qr` draws it again from the `repository` field of `package.json` (which must be exactly
`https://github.com/<owner>/<repo>`); `yarn run check` fails when the picture is not that address's code.

```bash
yarn install     # `init` made this a git repository with its files staged and the hook on;
                 # in a fresh clone, install points git at .githooks: a commit runs the check
yarn run check   # typecheck, lint caps, tests (in the core's own sandbox), build, validate, support,
                 # once the machine is quiet: no other Mabel check running, load below 16
yarn check-and-commit -m "feat(game): what changed" <path>...   # the check, then a commit of only those paths
yarn audit:deps  # known advisories and licences of every locked package (needs the network; CI runs it)
```

`plugin/live.ts` is an example: replace its reads with offsets verified against the game (pin each
build by its build id), and fill the pack's catalogue (items, missions, collectibles, pins).
`plugin/assets.ts` is an example asset extractor. Agents start at `AGENTS.md`: the skills in
`.claude/skills/` are the how-to, `.claude/rules/` the rules they cite, and `.claude/commands/review.md`
the review every release gets.

## Support matrix

What each game gets, from its `plugin/<game>/README.md` (or `plugin/README.md` in a plugin of one
game). `yarn support` checks every one against the built code and fails when this table is out of
date; `yarn mabel-plugin support plugin --built dist/{{id}} --write` rewrites it.

<!-- mabel:support-table:start -->

| Game | Builds | Map & Layers | Camera | Live on Map | Pins & Wayfind | Inventory & Missions | Ref & AI |
|---|---|---|---|---|---|---|---|
| [{{name}}](plugin/README.md) | `00000000…` (unit) | _open_ | pan/zoom | — | notes | game icons; no missions | — |

<!-- mabel:support-table:end -->

## Themes

Each game's look comes from four seed colours sampled from its own screens (`themeFromSeeds` in
`@mabelguide/sdk`). `plugin/theme.test.ts` holds every game's text to 4.5:1, its base dark, its
accent out of the done green, and every two games apart.

## Maps and assets from the player's files

Nothing derived from a game is committed: maps, icons and text are built on the player's PC by
`plugin/assets.ts`, from their own files, when they press Build in Mabel's settings (the cog).
What may be committed is in `.claude/rules/data-licensing.md`. Code ported from another project
is named in `THIRD_PARTY_NOTICES.md`.

## Tests against your own files

Tests that need a game's files (a ROM, an executable, snapshots) run only when their variable is
set, and the normal check skips them. `.env.local.example` lists every variable the repo reads:
copy it to `.env.local` (git-ignored) and fill in your paths.

## Verify routes

`verify/` holds routes that run the game to a known moment and check what Mabel reports
(`mabel-plugin verify verify/<route>.json`); `verify/README.md` describes the files.

## Release

Write `release-notes/<version>.md` (`.claude/rules/commits-and-releases.md`), bump the version in
`package.json` and `plugin/manifest.json`, and commit. `node tools/release-page.mjs check <version>` says
whether the notes fit what changed. Then push a `vX.Y.Z` tag. The release workflow runs the whole check,
makes the release's page from the notes, then uploads `{{id}}-X.Y.Z.zip`, its `.sha256` and `manifest.json`.
Players add the plugin in Mabel's settings (the cog, "Add plugin") with
`https://github.com/<owner>/mabelguide-{{id}}/releases/latest/download/manifest.json`, and Mabel
checks that URL for updates.

## Disclaimer

Mabel is an unofficial, free, open source project. It is not made, endorsed or sponsored by, or
affiliated with, any game's publisher or developer, or any console maker. Game and console names
are trademarks of their owners and are used only to say what Mabel works with. This repository
contains no games, ROMs, or artwork or audio copied from them: maps and pictures are built on your
own PC from your own copy of the game.

If you hold rights in something you think this repository contains, please
[open an issue](https://github.com/mabelguide/mabelguide-{{id}}/issues/new) saying what and where, and
it will be looked at promptly.
