# Plan: every game to 4/5

**Decided (the maintainer, 2026-12-27): the three games are finished, then the games already supported
are raised, or new ones come.** "I think we can finish up the 3 games here, and then while the macbook
does the settings, we can bring up the level of existing game support or new ones." Castlevania, Ocarina
of Time and Majora's Mask get faults found in play, and what was already promised. The order the lead
picked for the rest: Wind Waker, Blasphemous, Demon's Souls, one game at a time brought to the look and
the tabs of the three; small changes are still not carried round every game.

- **Doom is done** once it has the numbered squares: "support already is good & theres little/no-story
  I think we are mostly done here other than consistency with the 3 headline games". Fixes only after.
- N64 cartridge games stay parked ("park the n64 work still", 2026-12-26).

**Decided (the maintainer, 2026-12-25): two games first, not every game.** Castlevania: Symphony of
the Night is dialled in until it is "in a really good place"; then Ship of Harkinian and 2 Ship 2
Harkinian, because the soft launch is likely to be with those players (#308). "It's felt like small
changes have really slowed us down, because you are back porting them to several dozen games."

- A feature or fix made for one of these games is **not** carried to the others in the same work. What
  another game lacks is a ticket, and waits (#458 lists the bars and filters).
- Another game gets work only for a fault that breaks it for a player, or when the maintainer asks.
- The core's shared changes still serve every game; no pack is edited just to take one up.
- This replaces "its share of something added to every game" in the N64 decision below, while it holds.

**Decided (the maintainer, 2026-12-23): N64 stays parked**, "unless you are adding in features we
had already agreed on & ensuring support across all". An N64 game gets fixes for what is wrong,
features already agreed, and its share of something added to every game (such as height shading).
New pins, memory
reads or trackers for one N64 game go to the bottom of the backlog ("toward the bottom, we have
much more interesting work"): only when nothing else is waiting. Why it is repeated here: the same day
the lead briefed agents on new N64 pins and trackers, reading "bolster existing support" as
reopening N64, without checking this file.

**Decided (the maintainer, 2026-12-10): N64 is unparked for skins only.** The N64 games get
themes (colours, frames, the one bar) and, where a decomp maps their art, icons and a logo built
from the player's ROM; guide text where it fits. No new integrations: no new games, memory
reads, sources or map work. Mockups first (`docs/game-skins.md`).

**Decided (the maintainer, 2026-12-08): N64 is parked.** The work open on 2026-12-07 is done but for
what only the PC settles (Conker's live map, the live checks each pack README lists under "What a PC
run would settle"). Castlevania: Legacy of Darkness is rated 4 (left to Claude's judgement). Work
moves to the core: the refactor, UI polish, adoption and a look at PSX.

**Decided (the maintainer, 2026-12-07): finish the N64 games in progress, then park N64.** The work
open on 2026-12-07 is finished (Bomberman Hero's enemies, Castlevania: Legacy of Darkness's item and
enemy dots, and what of their gaps a PC session settles: Conker's live map, Castlevania's gold and
status). Then N64 is parked: no new N64 games and no push from 4 to 5. Next come the core refactor,
UI polish, selling GameSlate better (`docs/adoption-and-showcase.md`) and a look at PSX support.

**Decided (the maintainer, 2026-12-06, evening): finish N64 support first.** TimeSplitters 2 drops in
priority until the N64 exploration games are at 4. Bomberman Hero counts as exploration for now
(queued last; the maintainer may re-tier it).

**Decided (the maintainer, 2026-12-06): effort goes where a second screen helps the player.** The
flat "every game to 4" target is replaced by tiers:

- **Exploration and collecting** (Zelda ×2, SM64, Banjo-Kazooie, DK64, Conker, Paper Mario,
  Quest 64, GoldenEye, Perfect Dark, TimeSplitters 2, Doom, Doom 64, Body Harvest, SSSV,
  Castlevania, Kirby 64, Yoshi's Story, Harvest Moon 64): the full 4, then 5. Everything a player
  hunts is pinned, with its collected state.
- **Board and party** (Mario Party, Mario Party 3): the board facts a player checks (star, bank,
  standings) with chips. No minigame maps.
- **Sports, racing, fighting, puzzle** (Mario Golf, Mario Tennis, Wave Race 64, F-Zero X, Mario
  Kart 64, Diddy Kong Racing, Smash, Pokémon Stadium, Puzzle League, Dr. Mario): correct place and
  phase plus what exists today. No new map or progress work: the TV already shows what matters.

Why: on 2026-12-06 the next batch to 4 was Mario Golf, Wave Race 64 and the Mario Parties, where a
hole map or trophy list adds little to what the screen shows, while the exploration games still
had 2s.

The earlier target (2026-12-04), kept for history: every supported game reaches 4 out of 5. Where a map doesn't help
the player (Dr. Mario's bottle), the game skips the map panel rather than drawing one.

## What's left (2026-12-04, evening)

This section is the plan; everything below it is how it was decided. Work the backlog top
down. A pass that skips an item says why it's blocked.

### Needs you

- **RetroAchievements code notes as leads**: their reuse terms are unclear. Ask them (or decide
  not to) before any tool fetches the notes, even locally.

### Ranked backlog

Marked **PC** needs the gaming PC on; **window** opens an emulator window here (say first, ask
before a long run); everything else needs neither.

1. ~~**Dr. Mario 64**: the VS opponents' bottles~~ done (n64 0.26.0). Left: a live VS check
   (**PC**), match wins (in a struct the decomp defines in a `.c` file), 4P teams.
2. **Pokémon Puzzle League** (blocked on evidence, 2026-12-04): difficulty is `menu[0].game` in
   Endless (1 Easy, 3 Hard seen live) but Normal was never seen and the decomp doesn't show the
   menu writing it; VS wins and story progress aren't named in the decomp. Needs a live Endless
   round on Normal, and a live search for wins and story (**PC**).
3. **Quest 64**: item list (spells, elements, inventory).
4. **Harvest Moon 64**: items; heart events and festivals as missions.
5. **Mario Party 3**: each player's items.
6. **Kirby 64**: unlocks and the minigame records in full.
7. **Super Smash Bros.**: unlockable characters and stages, 1P records, as missions.
8. **F-Zero X**: a cups and machines reference; records per course.
9. **Wave Race 64**: championship progress as missions.
10. **TimeSplitters 2**: full items; a reference section.
11. **Donkey Kong 64**: the save's blueprints, crowns, keys, medals, fairies; kongs freed.
12. **Conker's Bad Fur Day**: cash per chapter, the chapters as missions.
13. **sdk: a counters layout that leaves out counters the state doesn't have**, so Dr. Mario's
    "Other bottles" shows only the bottles in play (a contract change with a test, then a
    publish).
14. **A ScriptHawk lead reader** for `gameslate drive codes`: its MIT Lua modules
    (github.com/Isotarge/ScriptHawk, `games/*.lua`) give named, per-version addresses, structs
    and pointer chains. It covers SSSV, Rayman 2 and others below. (No `.wch` reader: the maintainer's
    call.)
15. **Games with a decomp found after parking** (clones in `~/Projects/decomps`, 2026-12-01):
    first cut from the decomp, as Dr. Mario 64 (`offsetof`, unit tests, live check later):
    - Mario Golf: monde-lointain/mariogolf64, a matching decomp of the US release.
    - Body Harvest: DeltaniumIndustries/BodyHarvestDecomp; how far it names things is unchecked.
    - 1080° Snowboarding: thebradshaw's static recompilation, not a decomp; check whether its
      sources name addresses before building on it.
    - Pokémon Stadium (pret/pokestadium, WIP) and Rocket (RocketRet) have decomps too: use them
      alongside their movies.
16. **New games with a `.bk2` on the library's ROM** (**window**), one release each, first cut
    as for Doom 64:
    - Shadow Man: rejected submission 6312S, the whole game (BizHawk 2.3.1); sync unproven.
    - Rayman 2: user file 638183643218975417, through the Woods of Light (BizHawk 2.9, Ares64).
    - Body Harvest: WMJ's first-level test (BizHawk 2.2.2, linked from forum topic 20068).
    - Mario Tennis: user file 20199781441325454, about 2¾ minutes (BizHawk 1.9.1 with what
      looks like Jabo, so it may desync).
    - Pokémon Stadium: 5014S (dynarec + Jabo, a long run: ask first).
17. **Follow-ups on today's first cuts** (**window** where a replay is needed):
    - Bomberman Hero: a stage id (place and phase aren't read; rating 1).
    - Space Station Silicon Valley: power cells and energies; Evo's position from ScriptHawk's
      animal chain.
    - Legacy of Darkness: the other characters (gold, items and keys done, 2026-12-07/08).
    - Doom 64: levels past MAP01 (the replay desynced there) and the level totals.
18. **The `.m64` → `.bk2` converter** in `gameslate drive`, then its 9 games (Mystical Ninja,
    Goemon's Great Adventure, Gex 3, Glover, Duke Nukem 64, Turok, Turok 3, Rocket, Mischief
    Makers). First check which ROM each movie was made on, as for the `.bk2`s.
19. **`gameslate drive poke`** (**window**): hold a cheat code's own value from a savestate and
    compare screenshots. Strong for HUD counters, weak for ids and hidden flags; no reaction is
    inconclusive, not a fail.
20. **Maps** (Phase 2 below): Mario Party, Diddy Kong Racing, Super Mario 64, Banjo-Kazooie,
    Donkey Kong 64, Conker; then Doom 64 (its WAD, in gameslate-n64), SSSV, Legacy of
    Darkness, Bomberman Hero (`docs/maps-backlog.md`).
21. **Phase 3 runs** (**PC** or **window**): Yoshi's Story and Star Fox 64 `NFXE.1` live; the
    TAS replays listed there; each new map's projection check.

### Parked (the maintainer, 2026-12-04)

A game with no movie that replays on the library's ROM waits. When it's taken up, its first cut
reads the cheat-code addresses unverified, and the maintainer checks them by hand on a live run
(`live_route`). Solving a Japanese ROM first isn't worth it: struct layouts and value meanings
carry over, but addresses move, so it's only a way to find US candidates when the US leads fall
short.

| Game | Why |
|---|---|
| Rush 2, Extreme-G, Aidyn Chronicles, Hybrid Heaven, Turok 2, Quake II, Rogue Squadron | no TASVideos entry, no movie anywhere found |
| WWF No Mercy, WWF WrestleMania 2000, Snowboard Kids 2, Ogre Battle 64, Road Rash 64 | no movie found |
| Pilotwings 64, Shadows of the Empire | `.m64` WIPs once posted on the forum; their host (dehacked.2y.net) is gone and the Wayback Machine has none |
| Banjo-Tooie | no movie; a user file's RAM watch names the 45 Jinjo flag bytes (a second source later) |
| Castlevania 64 | every movie is on 1.0 (published 9879S included); the library has 1.2 |
| Blast Corps | the all-platinum movie (5216M) is on 1.0; the library has 1.1 |
| Bomberman 64, Jet Force Gemini | every movie is on the Japanese ROM (Bomberman 64's "US 100%" `.m64` too) |

### Ratings

Against "What a 4 means" below. Re-rated 2026-12-06 from each game's support matrix row, maps-backlog
row and Known Gaps, after the overnight maps and the morning's live checks. The exploration rows
below 4 re-rated 2026-12-07 from their READMEs' Limitations, after n64 0.106.0-0.108.0.

| Game | Rating | Gap to 4 |
|---|---|---|
| Ocarina of Time, Majora's Mask, Perfect Dark, GoldenEye 007, Paper Mario, Mario Kart 64, Doom, Dr. Mario 64 | 4–5 | — |
| Quest 64, Harvest Moon 64, Kirby 64, F-Zero X, Star Fox 64, Yoshi's Story, Doom 64 | 4 | — (their 2026-12-04 gaps closed; Yoshi's Story and Doom 64 checked by TAS) |
| Super Mario 64, Banjo-Kazooie, Diddy Kong Racing, Super Smash Bros. | 4 | — (maps checked on the PC's attract demos and TAS replays, and confirmed by the maintainer on 2026-12-06; SM64 still lacks red coin pins and true colours) |
| Wave Race 64 | 4 (provisional) | race clock and the Championship won on each difficulty since 0.124.0, from the decomp; the clock matched the attract demo's HUD (to the tenths: the last two digits come from another field); the wins byte not yet seen set by a won cup (a shared `.eep` or a PC run) |
| Mario Party 3 | 3 | no minigame floorplans; items not listed. Story difficulty, per-character Story records and the boardcall window from the decomp and a ROM disassembly (mp3-story, 2026-12-07); rank letters 1 and 2 still grouped |
| Mario Party | 3 | 83 path ends not followed. Since 0.126.0 the star read is seen on DK's Jungle Adventure (space 117, a blind boot recipe in BizHawk, 2026-12-08) and players are placed only while a board's spaces are loaded; the star moving to a new space is still unseen (an A-only recipe stops at the first mini-game's rules screen); not seen live |
| Mario Golf | 3 | score card, wind, lie and club from the decomp (0.118.0), checked on a blind tournament run; map checked on the title hole only; no live PC run yet |
| TimeSplitters 2 | 3 | Story maps need Homefront's paks extracted; objectives numbered |
| Conker's Bad Fur Day | 3 | RAM positions land on the ROM-built map in four levels of a new game's opening (BizHawk, 2026-12-07; the game has no attract demos), but no walking route and nothing on the PC yet; the spawn-point test's square frame (overnight item 48) unexplained |
| Donkey Kong 64 | 4 | — (2026-12-07 attract demos in BizHawk (`drive attract`): Japes, the minecart, the Factory race and two more maps; 39 of 44 demo positions on a drawn floor, 5 over one as the screen shows (vines, falls, a climb); enemy and NPC dots on their actors. No save flag past Training Grounds seen set) |
| Body Harvest | 4 | — (reference added in n64 0.106.0; the map is checked on Greece only, missions are numbered) |
| Space Station Silicon Valley | 4 | — (no position in Evo's Escape; 34 script-spawned power cells unpinned) |
| Bomberman Hero | 4 | — (enemies on the map since n64 0.112.0; 0.114.0 checked every address against the bmhero decomp: 26 enemy types from its type table, the decomp's camera, the score only on stage maps) |
| Castlevania: Legacy of Darkness | 4 | the map since n64 0.131.0-0.134.0: each room's floors from the player's ROM with the walkway, platforms and planks the actors place; the player's position and facing; 12 enemy types as dots; 131 item pins, 576 drop pins and 131 exit pins, all named, gone once taken; maps named from the game's own title cards (6 ids unnamed). Vitals (status, sub-weapon, power-up, clock) and all 38 items checked by poke runs. Not drawn: bats (a generic spawner), the caches and boss drops, locked ways out, the boat and the Tower of Execution's platforms; only Cornell's run replayed; nothing on the map checked live (the README's PC list). |
| Pokémon Puzzle League | 3 | since 0.122.0 every mode named from the round code (`gSelection`; the decomp's menu enum was wrong), difficulty per mode, both sides of a VS match; Endless and 2P VS checked on screen through RetroArch; Time Attack, 1P VS, Puzzle and the other 2P modes not yet seen in a round; Stadium save progress not read |
| Mario Tennis | 3 | players (with heading) and the ball in play on a schematic court since 0.123.0, from a 901-snapshot attract run and the TAS match, checked against the screen; not seen live; doubles score not read; the ball sits at a fault's landing until the second serve |
| Pokémon Stadium | 4 | — (no map panel, the maintainer's call 2026-12-08; species, level and HP checked on screen through RetroArch, a Reference panel of the modes; Gym Leader Castle, Free Battle and VS Mewtwo not yet seen in a battle; cups cleared not read) |

## The N64 cutoff (2026-12-04)

The N64 line ends at the games below. Each is brought to 4/5. A game with no usable
decompilation gets its addresses from TAS replays, confirmed against the screen
(`.claude/rules/memory-offsets.md`, "addresses found from TAS runs").

**Done (23, at the cutoff):** Ocarina of Time, Majora's Mask, Perfect Dark (native ports); Super Mario 64,
Mario Kart 64, Star Fox 64, GoldenEye 007, Banjo-Kazooie, Donkey Kong 64, Diddy Kong Racing,
Conker's Bad Fur Day, Paper Mario, Wave Race 64, Harvest Moon 64, Super Smash Bros., F-Zero X,
Mario Party, Kirby 64, Dr. Mario 64, Quest 64, Mario Party 3, Yoshi's Story, Pokémon Puzzle League.

**The rest of the n64_mini showcase (19):** Banjo-Tooie, Pilotwings 64, Blast Corps, Mystical
Ninja Starring Goemon, Star Wars: Shadows of the Empire, WWF No Mercy, WWF WrestleMania 2000,
Snowboard Kids 2, Bomberman 64, Bomberman Hero, Mario Tennis, Mario Golf, 1080° Snowboarding,
Pokémon Stadium, Body Harvest, Ogre Battle 64, Road Rash 64, Rush 2: Extreme Racing USA,
Extreme-G.

**The main RPGs (2 more):** Aidyn Chronicles: The First Mage, Hybrid Heaven. (Paper Mario,
Quest 64, both Zeldas and Ogre Battle 64 are counted above.)

**The main action and platform games (12):** Jet Force Gemini, Rayman 2: The Great Escape,
Rocket: Robot on Wheels, Glover, Castlevania 64, Castlevania: Legacy of Darkness, Shadow Man,
Space Station Silicon Valley, Star Wars: Rogue Squadron, Mischief Makers, Goemon's Great
Adventure, Gex 3: Deep Cover Gecko.

**The main FPS games (6):** Turok: Dinosaur Hunter, Turok 2: Seeds of Evil, Turok 3: Shadow of
Oblivion, Doom 64, Quake II, Duke Nukem 64.

That is 62 games: 23 done, 39 to add. Of the 39, four have a first cut (Doom 64, Legacy of
Darkness, Bomberman Hero, SSSV), five more have a `.bk2` to build from, nine an `.m64`, and 21
are parked (What's left, above).

### Triage, before any of the 39 is built

For each game, record in the table below:
- **Decomp:** does one exist, does it build the player's US ROM byte for byte, and how much does
  it name?
- **TAS:** a TASVideos movie the tool can replay (BizHawk `.bk2`; `.m64` needs a mupen driver
  first), and on which ROM.
- **Leads:** GameShark / Action Replay codes for the US revision (read across a TAS series with
  `gameslate drive codes`), LiveSplit autosplitters (`node tools/livesplit-lookup.mjs`) and
  RetroAchievements notes. A game with no decomp but good codes and a TAS moves up the order.
- **Route:** decomp, or TAS-found addresses, or blocked (with why).

| Game | Decomp (searched 2026-12-07; ROM match and coverage unchecked) | TAS | GameShark leads (2026-12-04) | Revision of the list | Route |
|---|---|---|---|---|---|
| Banjo-Tooie | Mr-Wiseguy/banjo-tooie (no licence) | none | rich: health per form, eggs, feathers, moves and progress flags; maybe the map id | none listed | parked |
| Pilotwings 64 | none found | none | rich: score per class and event, fuel, event timer | one USA release, or unstated | parked |
| Blast Corps | SlaveOfIDO/blastcorps (no licence) | 8170S .bk2 (2.7) on 1.0; the library has 1.1 | rich: medal per level (all 54), paths, scientists, survivors, timer | 1.0 (1.1 differs) | parked |
| Mystical Ninja Starring Goemon | none found (Goemon64Recomp is a recomp) | .m64 only | rich: health, lives, ryo, armour, party, weapons, key items | one USA release, or unstated | TAS once .m64 converts |
| Star Wars: Shadows of the Empire | none found | none | rich: level id, lives, best times and points per level; health per level | 1.0 (1.1 differs) | parked |
| WWF No Mercy | none found (WWFNoMercyRecomp is a recomp) | none | some: money, spirit and damage per wrestler, unlocks | 1.0 and 1.1 exist; list unspecified | parked |
| WWF WrestleMania 2000 | none found | none | some: spirit and damage per wrestler, match timer, unlocks | one USA release, or unstated | parked |
| Snowboard Kids 2 | cdlewis/snowboardkids2-decomp | none | rich: track, lap, place, coins, weapon, medals | one USA release, or unstated | parked |
| Bomberman 64 | Bomberhackers/bm64 | .bk2 and both .m64s are the Japanese ROM | rich: lives, gems, world and stage, stages cleared, gold cards | one USA release, or unstated | parked |
| Bomberman Hero | Bomberhackers/bmhero (WIP, no licence) | 8700S .bk2 (2.8), same ROM | rich: health, bombs, gems, keys, items, score; no lives | one USA release, or unstated | first cut (TAS) |
| Mario Tennis | DellM-79/MarioTennisN64 (no licence; boot chain only, no game symbols); Ieatzcrayonz/MarioTennisRecomp (GPL-3.0, same sha1; libultra names only) | user file .bk2 (1.9.1), same ROM; short | rich: points, games, sets, court, unlocks | one USA release, or unstated | TAS (.bk2) |
| Mario Golf | monde-lointain/mariogolf64 | none | rich: strokes, hole, course, par, wind, badges | one USA release, or unstated | decomp (mariogolf64, matching) |
| 1080° Snowboarding | thebradshaw/1080-Snowboarding-decomp | none | some: unlocks and damage only; no course, time or score | one USA release, or unstated | recomp sources (check) |
| Pokémon Stadium | pret/pokestadium (WIP) | 5014S .bk2 (1.11.4, dynarec + Jabo), same ROM | rich: battle HP, team slots (stride 0x54), opponent, Gym Leader Castle flags | 1.0 (Project64) | TAS (.bk2) |
| Body Harvest | jaytheham/body-harvest-decompilation; DeltaniumIndustries/BodyHarvestDecomp | forum test .bk2 (2.2.2), same ROM; level 1 | rich: world, health, fuel, weapons, key items, position | one USA release, or unstated | decomp + TAS (.bk2) |
| Ogre Battle 64 | none found | none | rich: goth, day and hour, stages cleared, roster (stride 0x38) | 1.0; 1.1 is +0x20 | parked |
| Road Rash 64 | none found | none | some: cash, place, health; no track | one USA release, or unstated | parked |
| Rush 2: Extreme Racing USA | none found | none | rich: track, car, place, laps, points, keys per track | one USA release, or unstated | parked |
| Extreme-G | none found | none | rich: racer struct (stride 0x770), track, points, unlocks | one USA release, or unstated | parked |
| Aidyn Chronicles | none found | none | some: gold, XP, health; addresses move with the Hi-Res mode | 1.0 (Project64) | parked |
| Hybrid Heaven | ogdanimal/HybridHeaven-Decomp (early) | none | rich: health, level, stats, items, moves, difficulty | one USA release, or unstated | parked |
| Turok: Dinosaur Hunter | none found | .m64 only | rich: lives, keys, ammo, weapons, difficulty; health on the heap | 1.0; 1.1/1.2 are +0x150 | TAS once .m64 converts |
| Turok 2: Seeds of Evil | mgrz18/turok2-decomp (WIP, CC0) | none | rich: health, ammo, keys, talismans, objective counters | 1.0; 1.1 is +0x6BA0 | parked |
| Turok 3: Shadow of Oblivion | none found | .m64 only | rich but no level index: health, ammo, weapons, position | one USA release, or unstated | TAS once .m64 converts |
| Doom 64 | Erick194/DOOM64-RE (GPL: facts only) | 6051S .bk2 (1.11.5), same ROM | rich: map, skill, health, armor, keys, weapons, kills/items/secrets | 1.0; 1.1 is +0xB0 | first cut (TAS) |
| Quake II | none found | none | some: health and armor per level (heap); no level index | one USA release, or unstated | parked |
| Duke Nukem 64 | none found | .m64 only | rich: ammo, weapons, keys, armour, items; health per level (heap); no level id | one USA release, or unstated | TAS once .m64 converts |
| Jet Force Gemini | none found | .bk2 is the Japanese ROM | rich: health, tokens, ammo (15), guns and keys, tribals per level | one USA release, or unstated | parked |
| Rayman 2: The Great Escape | none found | user file .bk2 (2.9), same ROM; Woods of Light | rich: health, lums, cages, levels open, masks | one USA release, or unstated | TAS (.bk2) |
| Rocket: Robot on Wheels | RocketRet/Rocket-Robot-On-Wheels (no licence, last push 2023) | .m64 only | rich: health, tokens, tickets and time per level, parts, vehicles | one USA release, or unstated | TAS once .m64 converts |
| Glover | Rainchus/Glover (no licence) | .m64 only | rich: health, lives, score, garibs, gems, time; no level id | one USA release, or unstated | TAS once .m64 converts |
| Castlevania 64 | k64ret/cv64 (no licence) | 9879S .bk2 (2.9.1) is 1.0; the library has 1.2 | some: health, sub-weapon and ammo | one USA release, or unstated | parked |
| Castlevania: Legacy of Darkness | none found (cvlod_recomp is a recomp; cv64 names the shared engine) | 10360S .bk2 (2.9.1), same ROM | rich: health, jewels, gold, clock, map and room, character, items | one USA release, or unstated | first cut (TAS) |
| Shadow Man | none found | 6312S .bk2 (2.3.1, rejected), same ROM | rich: health, dark souls, shadow level, ammo, inventory, warp flags | one USA release, or unstated | TAS (.bk2) |
| Space Station Silicon Valley | mkst/sssv (CC0; the pack uses it) | 6256S .bk2 (1.11.3), same ROM | rich: level id, power cells, score, levels open | one USA release, or unstated | first cut (TAS) |
| Star Wars: Rogue Squadron | Tylmcd3/Star-Wars-Rogue-Squadron-Decomp (stale since 2023) | none | rich: lives, kills, medals per mission, unlocks | one USA release, or unstated | parked |
| Mischief Makers | Drahsid/mischief-makers (no licence) | .m64 only | rich: health, red gems, gold gems, world and level | one USA release, or unstated | TAS once .m64 converts |
| Goemon's Great Adventure | PandaPandel/Goemons-Great-Adventure-Decomp (says complete, matching; CC0) | .m64 only | rich: gold, lives, health, passes, clock, levels finished | one USA release, or unstated | TAS once .m64 converts |
| Gex 3: Deep Cover Gecko | none found | .m64 only | rich: lives, health, flies, paws, remotes per level, level id | one USA release, or unstated | TAS once .m64 converts |

**Decomp audit (2026-12-07).** Each row's decomp comes from a GitHub search and the curated
awesome-game-decompilations list; whether it builds the US ROM and how much it names is
unchecked until a game is picked up (`memory-offsets.md`: record the search in the README). The
TAS-route packs with a decomp use it for facts: Bomberman Hero (bmhero, from 2026-12-08),
Castlevania: Legacy of Darkness (cv64, the sister engine), Space Station Silicon Valley (sssv).
For when N64 unparks, the parked games a decomp would move first, most named and freest licence
first: Goemon's Great Adventure (says complete and matching, CC0; it waits on an `.m64` today),
Turok 2 (WIP, CC0), Banjo-Tooie, Snowboard Kids 2, Bomberman 64, Blast Corps, Castlevania 64,
Glover and Mischief Makers (both wait on an `.m64` today).

The leads come from public lists (almarsguides.com per game, Project64's `Config/Cheats` files,
which are per ROM revision, and libretro-database's `cht` files). The full address tables, with
each list's URL, are kept locally in `~/.cache/gameslate/gameshark-leads/` (not committed: copy
addresses into a pack's `addresses.ts` only once a TAS confirms them). 32 of the 39 have rich
leads; none has none. Gaps the lists share: a level index is often missing (Turok 3, Quake II,
Duke, Glover), and anything on the heap (enemies, often the player) has a different address per
level, so maps still need a search of their own.

### First cut from the cheat-code leads (started 2026-12-04)

A first cut is a pack with vitals, a location and the counters the leads name, each address
confirmed by `memory-offsets.md`'s TAS route (three snapshots against `screen.png`, one a
change). It ships as `tas_verified` until a live run makes it `live_route`. The map comes later
(Phase 2 style). What a game can get now depends on its movie:

1. **A BizHawk movie on the library's own ROM (5):** Castlevania: Legacy of Darkness, Bomberman
   Hero, Doom 64, Space Station Silicon Valley, Pokémon Stadium (its movie wants the dynarec and
   Jabo, so it runs as a deviation that must prove sync). Snapshot series, `drive codes`, confirm,
   pack. Pack one game per release, one at a time.
2. **An `.m64` movie only (9):** Mystical Ninja, Goemon's Great Adventure, Gex 3, Glover, Duke
   Nukem 64, Mischief Makers, Rocket, Turok, Turok 3. They need an `.m64` → `.bk2` converter in
   `gameslate drive` (BizHawk imports Mupen64 movies; the header is 0x400 bytes, then one 4-byte
   word per controller per frame). Sync across emulators is unproven, so each run proves it.
3. **A movie on another revision or region (4):** Blast Corps (1.0 movie, 1.1 ROM), Castlevania
   64 (check), Bomberman 64 and Jet Force Gemini (Japanese). A movie only replays on its own
   ROM, so these join group 4 unless the player's ROM is the movie's.
4. **No movie (21):** parked (What's left). A later search of TASVideos user files and
   submissions found `.bk2`s on the library's ROM for Shadow Man, Rayman 2, Body Harvest and
   Mario Tennis, and showed group 3's movies don't fit the library's ROMs.

## What a 4 means

A game is at 4 when all of these hold:

1. **Place and phase** read correctly, verified by a live run or a TAS replay.
2. **The progress a player tracks** in that game (collectibles, unlocks, cups or stars) is read,
   as items, missions or counters.
3. **A map, if a map helps:** built from the player's own files, with the player and the other
   actors the game tracks on it, and a check that a live position lands on the drawn map. A game
   where a map doesn't help declares that it has no map panel.
4. **Reference and AI:** at least one reference section, and chips.

Already at 4 or 5: Ocarina of Time, Majora's Mask, Perfect Dark, Doom, GoldenEye 007, Paper
Mario, Mario Kart 64.

## Phase 0: a game can skip the map panel (shared, small)

- An sdk contract field on the pack (for example `ui.panels: { map: false }`), with a contract
  test.
- `packages/web/src/hooks/usePanelNav.ts` `panelAvailable` reads it (today only Reference can be
  hidden). Shared code reads pack data, never a game id. A web test, and a no-map pack in
  `yarn ui:demo`.
- `.claude/rules/game-packs.md` "Every game gets a map" and the build skill say: skip the map
  when it doesn't help, and declare it in the pack.
- **Skip the map:** Dr. Mario 64, Pokémon Puzzle League (both the maintainer's call, 2026-12-04).
- **Keep the map:** Smash (fighters on the stage), both Mario Partys (boards).

## Phase 1: data and decoding (no PC needed)

One commit per game through `yarn run check` and the review lenses, then a gameslate-n64
release.

| Game | Work |
|---|---|
| Dr. Mario 64 | Phase 0; the VS opponents' bottles (viruses left) |
| Pokémon Puzzle League | Phase 0; Endless difficulty (`menu.game`); P2's score and wins in VS; Stadium story progress |
| Quest 64 | item list: spells, elements, inventory items |
| Harvest Moon 64 | items (tools, seeds, shipped goods); heart events and festivals as missions |
| Mario Party 3 | each player's items as an item list |
| Kirby 64 | unlocks and the minigame records in full |
| Super Smash Bros. | unlockable characters and stages, 1P records, as missions |
| F-Zero X | a reference section on cups and machines; records per course |
| Wave Race 64 | championship progress as missions |
| TimeSplitters 2 | full items (weapons and ammo); a reference section |
| Donkey Kong 64 | the save's blueprints, crowns, keys, medals and fairies, and the kongs freed |
| Conker's Bad Fur Day | cash per chapter, and the chapters as missions |

## Phase 2: maps for the six open games (large, one release each)

Each is an asset extractor from the player's ROM, following Mario Kart 64's `mk64-assets.ts`.
Nothing derived from the game is committed. Each ships with its actors and a projection check,
and closes its row in `docs/maps-backlog.md`.

| Order | Game | Map source | Actors |
|---|---|---|---|
| 1 | Mario Party | board spaces, as Mario Party 3's `masu` graphs | players (read) |
| 2 | Diddy Kong Racing | track geometry | rivals (read) |
| 3 | Super Mario 64 | level collision (the decomp's level scripts) | enemies |
| 4 | Banjo-Kazooie | each map's collision | enemies, Jinjos |
| 5 | Donkey Kong 64 | map geometry per map | enemies |
| 6 | Conker's Bad Fur Day | level geometry | enemies |

## Phase 3: verification gaps (PC on or a local emulator window)

- Yoshi's Story: a live run.
- Star Fox 64 `NFXE.1`: a live run.
- Pokémon Puzzle League: play Time Attack, Puzzle, VS and 2P in RetroArch.
- TAS replays: Mario Kart 64 (3243M), Kirby 64 (7288M), Harvest Moon 64 (7268M), Paper Mario (only
  with a US movie).
- After each Phase 2 map: a live position lands on the drawn map.

Tell the maintainer before any emulator window opens, and close it after (`unattended-work.md`).

## Log

- 2026-12-04: plan written.
- 2026-12-04: N64 cutoff set at 62 games; TAS-found addresses allowed where there is no usable
  decomp (rule in `memory-offsets.md`).
- 2026-12-04: Pokémon Puzzle League skips the map panel like Dr. Mario. Cheat codes adopted as
  address leads: `gameslate drive codes`, proven on Banjo-Kazooie's TAS snapshots.
- 2026-12-04: Phase 0 done (sdk 0.3.12, `panels: { map: false }`). GameShark leads for the 39
  games to add: 32 rich, 7 some (the triage table).
- 2026-12-04: `drive codes` reads Project64's per-revision `.cht` files and checks their ROM CRC
  (`--rom`). sdk 0.3.12 waits on an npm publish (Needs you), so Dr. Mario and Puzzle League don't
  declare `panels: { map: false }` yet.
- 2026-12-04: first cuts of Legacy of Darkness, Bomberman Hero (0.22.0), Doom 64 (0.23.0) and
  SSSV (0.24.0); `drive tas --resume`. TASVideos searched for the movie-less games; the maintainer parked
  the 21 with no movie on the library's ROM, dropped the `.wch` reader for ScriptHawk, and will
  check unverified addresses by hand. "What's left" now leads the plan.
- 2026-12-04: sdk 0.3.12 published (with the agent token in `.env.agent`, now in CLAUDE.md).
- 2026-12-04: n64 0.25.0: Dr. Mario 64 and Puzzle League leave out the map panel.
- 2026-12-04: n64 0.26.0: Dr. Mario 64's other bottles, and every bottle's outcome.
- 2026-12-04: Mario Golf, Body Harvest and 1080° unparked: decomps (or a recomp) were already cloned on 2026-12-01.
