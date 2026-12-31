---
description: What game data may be committed, what must be generated on the player's PC
paths:
    - 'tools/**'
    - 'packages/sdk/template/**'
---

# Data licensing

Mabel is public, so data goes in three tiers:

| Tier | Where | Licence | What |
|---|---|---|---|
| Engine | `mabelguide` repo | GPL-3.0-or-later with the plugin exception; `packages/sdk` MIT | Code only: daemon, sdk, UI. **No game data, no game code.** |
| Plugin | each plugin repo (`mabelguide-n64`, …) | its own (`LICENSE` in its repo) | The game's code, plus `plugin/registry/games/<id>/`: simplified data *we produced*: schematic SVG floorplans, pins, affines, our own hint prose, item names. |
| Local | `~/.local/share/mabel/local-assets/<id>/` on the player's PC | n/a (never leaves the LAN) | Anything extracted from the player's own files or from sources without a clear licence: renders, meshes, icons, textures, Ship of Harkinian randomizer notes. |

## Rules

- **Ship the extractor, not the output.** Textures, models, icons, audio and full-fidelity
  geometry are always local tier.
- **No licence means local tier.** Ship of Harkinian has no published licence, so data parsed from
  its source (mabelguide-shipofharkinian's extractor, run by `mabel extract-assets oot`) is
  generated locally. The download is pinned to the exact SoH version the memory offsets were verified
  against.
- WADs, PAKs and VPKs belong to the player: extract locally, never commit them or their contents.
- Freedoom (BSD) is fine to use for tests and fixtures. Say so where it's used.
- **Game text is the publisher's.** Objective labels, dialogue, title cards and other strings from
  the game are never committed, not even in a registry manifest or quoted in hint prose: a plugin
  numbers them ("Objective 1") and its extractor reads the real text from the player's files. Item,
  place and character names are fine. Where the real text goes: a catalogue mission's title, a
  `labels` asset output (`packages/sdk/src/mission-labels.ts`, which the daemon serves over the
  committed title and hands to `describeState`); a registry location's objective labels, the
  `objectives` of a `location` output (the local manifest merges over the registry's).
  Boot recipes (`verify/*.steps`) describe the screen in our words ("dismiss the name entry
  box"), never quoting a prompt or a line, and act and chapter titles are our own wording or
  "Chapter N" (mabelguide-ps1's v0.3.1 review, 2026-12-14).
- **Data traced from the game is local tier.** Floorplans traced from collision or level geometry,
  their affines, spawn and exit positions, and room ids from level files are built by the plugin's
  extractor on the player's PC, never committed (the maintainer's call, 2026-12-05). Tests that need
  them are gated on the input's env var; the rest use hand-made fixtures. Positions read in a run
  and geometry totals (a triangle count) are traced data too: a README or test names the run
  and its snapshots, never the numbers (2026-12-14). A new kind of
  data whose tier is unclear stays git-ignored until the maintainer rules on it.
- **Decided (the maintainer, 2026-12-06): ids commit, values don't.** A ROM table that only says
  which bit, map or slot means what (Conker's scene → task id and level, DK64's map → world) is a
  fact like a memory offset or flag number: commit it, with a test gated on the ROM that checks the
  copy. Gameplay values from the same tables (start cash, payouts, prices) are local tier: read them
  on the player's PC or leave them out.
- **Decided (the maintainer, 2026-12-16): a few amounts stated as text may be committed.**
  "Leave the payout tables in, its just numbers, Id be worried about text, but numbers should be
  fine." A reward or fee written into a pack's own sentence (Tingle Island's 50 Rupees a statue,
  Tingle's chart fee) is committed, from guide sources that agree. Game text and copied assets
  stay out, as before; a whole table dumped from the disc is still read on the PC.
- **Decided (the maintainer, 2026-12-06): game rules stated as text may be committed.** A carry
  limit, a health maximum or a cap a code doubles (Banjo-Kazooie's eggs 100/200, feathers 50/100)
  is a rule the player reads off the screen, not a copied asset. Copied assets (graphics, models,
  audio, text dumps) and the gameplay tables above stay local.
- **Pad drawings are ours, or traced from a source whose licence allows it and that is credited (each pad's outline: `THIRD_PARTY_NOTICES.md`): no logo, no maker's name or colours.** The four PlayStation
  shapes only label buttons, never decorate. Why: a pad's look and marks are its maker's (#537,
  2026-12-25).
- Registry data lives in the plugin repos, never in the engine, so a takedown of one game can't take
  down the engine. (The separate `mabelguide-registry` repo was retired on 2026-12-05.)

- **Decided (the maintainer, 2026-12-26): the website may show screenshots of three games**
  (Castlevania: Symphony of the Night, Ocarina of Time, Majora's Mask), of the game and of Mabel,
  few and credited. They live in a repository that holds nothing but pictures, never in this one, a
  plugin's, a release, npm or a ticket, and the maintainer sees each before it's uploaded. Terms:
  core #427. **Six games since 2026-12-30 (the maintainer):** Silent Hill, Final Fantasy VII and Chrono
  Trigger too, only the front page's eight tab pictures, in `mabelguide/site-pictures` (SITE-38). **Twelve
  games' pages since 2026-12-31 (the maintainer, having seen them: "sure, upload those images"):** nine
  pictures each, and four more games the same day ("sheet-4.png looks ok"): the games of
  `tools/site/game-pictures.json` and no other without a new yes. Why
  apart: in 2024 GitHub answered a notice about one project's picture and sound
  folders by removing the whole repository and its forks.

## Walkthroughs and guides

- Walkthroughs, FAQs and briefings downloaded to fact-check hints (GameFAQs PDFs, BellaOnline or
  LP Archive pages, HTML, TXT) stay in the agent's scratchpad or in the repo's git-ignored
  `private/` folder, never anywhere else in a repo or a worktree, never committed.
- **Decided (the maintainer, 2026-12-08): `private/`.** A plugin repo's `private/` holds the
  sources for a game's guide (`private/<game>/sources/`) and our own master text built from them
  (`private/<game>/master.md`), which the catalogue's guide entries are cut from. It survives a
  reboot, as the scratchpad doesn't. It is git-ignored in the core and every plugin repo, and the
  tracked-documents test fails on any tracked path under it (`git add -f` gets past an ignore).
  It lives in the main checkout only: a worktree reaches it by the main checkout's path.
- Hint prose is in our own words. Before committing, compare it with its sources and reword any
  run of 6 or more words they share: `mabel-plugin overlap <sourcesDir> <file>...` lists
  them and exits 1 while any is left.
- Name the sources in the commit message only.

Why: on 2026-12-05 an agent saved about 40 walkthroughs into a worktree of the core. None were
committed, but nothing would have stopped it. `tests/tracked-documents.test.ts` (and the plugin
template's copy, `plugin/tracked-documents.test.ts`) fails on any tracked PDF, HTML, Word, RTF,
EPUB or TXT file outside a short allowlist.

## Achievement lists: a clean room

**Decided (the maintainer, 2026-12-31):** "so its a 'clean room' approach, just ensure the docs/rules state as such
when doing this work". RetroAchievements' terms (https://retroachievements.org/terms, read by the maintainer that day):
"Achievement titles, descriptions, and related metadata may be referenced or reused by third parties", and their trigger
logic "may not be reused, redistributed, or reproduced without explicit permission".

- **What may be used:** a title and a description, with a credit to RetroAchievements and the date they were taken.
- **What nobody working on it opens:** the trigger logic, on their site, in an emulator's cache or in another tool's copy,
  nor their code notes for that game. Their answers carry a fingerprint of the logic (`MemAddr`): drop the field.
- **What a link is made from:** the description, and items and marks the pack already reads or that are found in the game
  itself. A link names the pack's own ids, never an address. Someone who has seen a game's logic doesn't write its links.
- **What can't be followed that way** (no damage, a time limit) is listed as one Mabel can't follow, never rebuilt.
- **Never "earned" or "unlocked":** the page says what the save still needs. Mabel sends no achievement to anyone.
- **Badge pictures stay out:** the terms don't name them. A list is one file per game, so it can be taken out whole.
- The commit that adds a list says where each kind of link came from, and that the logic wasn't opened.

Before this rule, Mario Kart 64 and Star Fox 64 took leads from the code notes, credited in mabelguide-n64's README.

## Code from decomps and ports

The app is GPL-3.0-or-later with a permission for plugins (`PLUGIN-EXCEPTION.md`), `packages/sdk`
is MIT, and each plugin has its own licence. Core code outside `packages/sdk` is never copied into a
plugin. Before porting code (a decoder, a parser) from a decomp or a port, read its licence:

- **MIT, BSD, CC0:** port it, keep the notice in the repo's `THIRD_PARTY_NOTICES.md`, and give
  each derived file a `/*! Derived from <repo> (<licence>, <copyright>) */` header. esbuild keeps
  `/*!` comments in the bundle, which is the copy that's distributed. A WebAssembly module keeps no
  comments, so for code compiled into one (and every library linked into it) the notice that
  ships is the plugin repo's `THIRD_PARTY_NOTICES.md`, which the build copies.
- **GPL or no licence:** don't port code, however the comments are worded. The app being GPL
  doesn't change this: its plugin permission can't be given for someone else's code, and sdk code
  goes into every plugin. Its addresses, struct
  layouts and constants are facts and may be used. For code, use a clean room: one agent writes a
  prose spec from the source (no code) and builds the routine as a black-box binary; a second
  agent that never opens the source implements from the spec and matches the binary on every
  real input. The build skill's "Read the decomp's licence" pitfall has the steps.

Why: on 2026-12-05 the Doom 64 decompressor was ported step by step from GPL DOOM64-RE into the
mabelguide-n64 (MIT then), and a review caught it only because the repo was about to go public.
