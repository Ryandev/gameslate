# gameslate-{{id}}

A [GameSlate](https://www.npmjs.com/package/@gameslate/sdk) plugin for {{name}}.

```bash
yarn install
yarn check   # typecheck, tests (in the core's own sandbox), build, validate
```

`plugin/live.ts` is an example: replace its reads with offsets verified against the game (pin each
build by its build id), and fill the pack's catalogue (items, missions, collectibles, pins).
