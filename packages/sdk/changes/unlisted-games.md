- **NEXT** (TEMPLATE-25): a new plugin repo's check runs `checkCatalogue`, `spoilerProblems` and `themeProblems` on every game folder with a `pack.ts`
  that `live.ts` doesn't list yet, the repo's `src/` included, and fails when it finds no pack to look at. A game that draws some names on purpose runs `spoilerProblems` in a test of its own.
