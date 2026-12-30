- **NEXT** (TEMPLATE-19): `mabel-plugin build` also checks a game folder that `live.ts` and `assets.ts` don't import yet
  (one with a `pack.ts`, `source.ts`, `assets.ts` or `extractor.ts`): what the sandbox would refuse in it fails the build and
  names the game. Nothing of the folder goes into the build.
