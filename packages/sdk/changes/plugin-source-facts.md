- **NEXT** (GAMECODE-05, GAMECODE-06, #1249): a source's facts (`SourceFactsSchema`) are one type that needs no sandbox,
  with limits counted in characters (a reason 300, a program name 100, 50 hints, 20 unsupported entries, 100 games, 20 sources a game).
  Another plugin reads a program only when one of its sources names it in `executableHints` and has at least one `supportedBuildIds`.
