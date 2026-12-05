# Bundled Game Packs (`games/`)

Each game folder in `games/<id>/` contains a `README.md` with YAML frontmatter validated against `GameSupportSchema` (`@gameslate/sdk`) and cross-checked against its `GamePack`, `GamePlugin` sources, and `AssetExtractor` in `games/packs.test.ts`.

> Standalone plugin repositories (`gameslate-n64`, `gameslate-idtech1`) maintain the same per-game `README.md` schema and summary table in their own roots.

## Support Matrix

<!-- gameslate:support-table:start -->

| Game | Builds | Map & Layers | Camera | Live on Map | Pins & Wayfind | Inventory & Missions | Ref & AI |
|---|---|---|---|---|---|---|---|
| [The Legend of Zelda: Ocarina of Time](ship-of-harkinian/README.md) | `0cd3fd52…` (live), `CZLE.2` (live route) | 3D mesh + 2D · multi-floor | pan/zoom, 2D rotate, 3D tilt | player (heading+room), enemies (tokens), NPCs (tokens) | exits, items, objectives, auto-hide, wayfind, notes | items (full)+gear+HD icons; missions (main+side+collectibles) | ref (4), chips, hints, wayfind UI |
| [The Legend of Zelda: Majora's Mask](2ship2harkinian/README.md) | `6d7eb103…` (live), `NZSE.0` (live route) | 3D mesh + 2D · multi-floor | pan/zoom, 2D rotate, 3D tilt | player (heading+room), enemies (tokens), NPCs (tokens) | exits, items, objectives, auto-hide, wayfind, notes | items (full)+gear+HD icons; missions (main+side+collectibles) | ref (5), timeline, chips, hints, wayfind UI |
| [Perfect Dark](perfect-dark/README.md) | `0925a5f6…` (live), `78eeb068…` (live) | 2D surfaces · multi-floor | pan/zoom, 2D rotate | player (heading+room), enemies (dots), NPCs (dots) | exits, items, objectives, notes | items (full)+gear; missions (main) | ref (2), chips, hints, wayfind UI |
| [TimeSplitters 2](timesplitters-2/README.md) | `8a9aa6d9…` (live) | 2D surfaces · multi-floor | pan/zoom, 2D rotate | player (heading+room), enemies (dots), NPCs (dots) | exits, items, objectives, notes | items (partial)+gear; missions (main) | chips, hints, wayfind UI |

<!-- gameslate:support-table:end -->
