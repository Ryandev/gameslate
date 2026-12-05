# Maps backlog

Every game gets a map (`.claude/rules/game-packs.md`). Status per game, updated as each lands.

| Game | Live position | Other actors | Map from the player's files | Status |
|---|---|---|---|---|
| Mario Kart 64 | yes | rival karts | yes (`mario-kart-64/assets.ts`) | done |
| Star Fox 64 | yes (on rails and all-range) | wingmen, Katt/Bill, Star Wolf, on-rails & all-range enemies, missiles, bosses | yes (`star-fox-64/assets.ts`: filled tactical corridor & arena floorplans) | done |
| F-Zero X | yes | all racers | yes (`f-zero-x/assets.ts`: course splines + dash pads, dirt, ice, jumps, landmines & borderless edges) | done (X Cup/edit courses can't be mapped) |
| GoldenEye 007 | yes (Bond, with room) | guards, civilians, Natalya/Valentin | yes (`goldeneye-007/*`: stan floors per stage, floors as layers + setup pins) | done |
| Wave Race 64 | yes | other riders | yes (`wave-race-64/assets.ts`: lanes, start, buoys) | done (no shoreline yet) |
| Quest 64 | yes (Brian, with submap room & heading) | villagers (`gNPCData`), battle monsters (`D_8007C998`) | yes (`quest-64/*`: filled walkable floors, wall polylines & doors per submap) | done |
| Harvest Moon 64 | yes (Pete via `entities[0]`, with compass heading) | villagers (`npcs`, `entities`) | yes (`harvest-moon-64/*`: 47 tile-grid/collision maps + exits & shipping bin) | done |
| Paper Mario | yes (Mario, with `mapID` room & `curYaw`) | field NPCs & enemies | yes (`paper-mario-64/*`: 25 areas / 403 Yay0 `_hit` collision rooms + doorways) | done |
| Kirby 64 | yes (Kirby via SOA slot 0, with room & facing) | enemies, bosses, helpers, uncollected Crystal Shards | yes (`kirby-64/*`: 29 stages / 174 2.5D spline-unwrapped & arena rooms) | done |
| Yoshi's Story | yes (Yoshi via `D_800F8828`, with `areaId` & facing) | Shy Guys, stage enemies, Melons, Special Hearts, Miss Warps | yes (`yoshis-story/*`: 24 courses / 120 `CMPR` tile-collision rooms) | done |
| Super Smash Bros. | yes (the followed fighter, facing left/right) | the other fighters, items | yes (`smash-bros-64/map.ts`: each stage as a 2D side view: floors, walls, pass-through platforms, hazards, ledges, blast zone, spawns, targets & bumpers) | partial (moving platforms drawn where the stage file places them; markers not yet checked against the screen on the PC) |
| Mario Party 3 | yes (P1 via `clink`/`cidx` & `Object.coords`) | P2–P4 & active Millennium Star | yes (`mario-party-3/*`: all 14 Party & Duel `masu` board space graphs) | done |
| Super Mario 64 | yes (Mario via `gMarioStates[0]`, with heading; area via `gCurrAreaIndex` as `roomId`) | no | yes (`super-mario-64/*`: 27 places / 45 areas from each level script's `TERRAIN` collision, floors by height, lava & quicksand, walls, Mario's start) | partial (n64 unreleased, ea1b096; castle grounds start checked against the 2026-12-03 live read, courses not yet live; water boxes and object platforms not drawn; no other actors) |
| Diddy Kong Racing | yes (the racer via `gRacersByPort[0]`, with heading) | the rivals | yes (`diddy-kong-racing/*`: 41 places from each level model in the ROM: ground & water by height, walls, player 1's starts) | partial (n64 unreleased; starts checked against the drawn ground from the ROM, not yet live; object-made scenery not drawn; a mirrored race shows on the course as built, as Mario Kart 64) |
| Banjo-Kazooie | yes (Banjo via `sPlayerPosition`, with `yaw_deg`) | no | no | open (each map's collision data from the ROM, as Wave Race 64's terrain) |
| Conker's Bad Fur Day | yes (Conker via `movement_obj[0]`, with `langle`) | no | no | open (each level's collision data from the ROM, as Wave Race 64's terrain) |
| Donkey Kong 64 | yes (the kong via `gPrimaryPlayerActor`, with `yaw`) | no | no | open (each map's geometry from the ROM; 221 maps, placed by world) |
| Mario Party | yes (P1 via `GwPlayer[0].player_obj`, with facing) | P2–P4 | no | open (each board's spaces from the ROM, as Mario Party 3's `masu` graphs) |
| Dr. Mario 64 | n/a | — | n/a | no map panel: a single-screen puzzle (`panels: { map: false }`, maintainer's call 2026-12-04) |
| Pokémon Puzzle League | n/a | — | n/a | no map panel: a single-screen puzzle (`panels: { map: false }`, maintainer's call 2026-12-04) |
| Castlevania: Legacy of Darkness | yes (the player's model, with facing & room; gated on the room having finished changing) | no | no | open (n64 0.42.0: position from TAS snapshots, checked against the game's position trail and model matrix; rooms aren't drawn: pieces are placed at run time by code no decomp covers, and the README records the NI-table/zlib file format found so far) |
| Bomberman Hero | yes (with facing; stage from the map index the ROM's debug display prints) | no | yes (`bomberman-hero/*`: 95 play maps, upward floors of each stage model in height bands) | partial (n64 0.42.0; 79/82 in-play snapshots land on the drawing, maps 0E and 12 keep their ground in undecoded model entries; enemies and items not read) |
| Doom 64 | yes (`players[0].mo`, with heading) | live monsters (the `mobjhead` ring) | yes (`doom-64/*`: 32 levels from the ROM's WAD, a clean-room decoder for its compression; floors, automap-coloured lines, start, exits & keys by skill) | done (n64 0.41.0; projection checked on the TAS replay's MAP01 snapshots, not yet live) |
| Space Station Silicon Valley | yes (Evo's animal, with heading; none in Evo's Escape) | every animal in the level, by species | yes (`space-station-silicon-valley/*`: 31 levels from the CC0 mkst/sssv decomp's formats, a clean-room RNC unpacker) | partial (n64 0.42.0; all 74 placing snapshots land on the drawing; no pins, friend/foe unknown; done after a live run) |
| Mario Golf | partial (the current golfer's ball with the shot's heading, once their shot is set up) | other golfers' balls; the cup in play as a pin (`cupPosition`) | yes (`mario-golf/*`: 13 courses / 217 holes, terrain codes, water & walls, tee & cups) | done (n64 0.41.0; checked on the title hole only, a real round still to check live) |
| Mario Tennis | no | no | no | open (first cut 2026-12-05: the score and the players are read, not the players' or the ball's positions, nor the courts; no decomp, so from TAS snapshots) |
| Body Harvest | yes (Adam or his vehicle, with heading) | aliens and humans (`alienInstances`) | yes (`body-harvest/*`: 5 levels' height grids, water and terrain objects) | partial (n64 0.42.0; replay covers Greece only, where all 39 placing snapshots land on the drawing and grounded heights match; no pins) |

The Zelda ports, Perfect Dark, TimeSplitters 2 and Doom have maps already.
