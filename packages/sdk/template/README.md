# gameslate-{{id}}

A [GameSlate](https://www.npmjs.com/package/@gameslate/sdk) plugin for {{name}}.

```bash
yarn install
yarn run check   # typecheck, tests (in the core's own sandbox), build, validate
yarn check-and-commit -m "feat(game): what changed" <path>...   # the check, then a commit of only those paths
```

`plugin/live.ts` is an example: replace its reads with offsets verified against the game (pin each
build by its build id), and fill the pack's catalogue (items, missions, collectibles, pins).

## Release

Bump the version in `package.json` and `plugin/manifest.json`, then push a `vX.Y.Z` tag. The release
workflow uploads `{{id}}-X.Y.Z.zip`, its `.sha256` and `manifest.json`. Players add the plugin in
GameSlate's settings (the cog, "Add plugin") with
`https://github.com/<owner>/gameslate-{{id}}/releases/latest/download/manifest.json`, and GameSlate
checks that URL for updates.
