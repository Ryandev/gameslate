---
description: Scaffold a new game pack in games/<id>/ following the v3 contract
argument-hint: '<game-id> (kebab-case, e.g. doom)'
---

Scaffold a game pack for `$ARGUMENTS`.

1. Read `.claude/rules/game-packs.md`, `architecture.md`, `memory-offsets.md` and
   `data-licensing.md`, plus the most recently added pack under `games/` as the pattern to follow.
   A game whose plugin lives in its own repo (an emulated console, a closed PC game) follows the
   SDK's skills instead: `packages/sdk/template/claude/skills/build-gameslate-plugin` (state
   source, verified addresses, packs, maps from the player's files, registry entry) and
   `verify-gameslate-plugin` (driving the game to known moments and checking every tab).
   gameslate-n64 (Mario Kart 64, Star Fox 64) is the worked example.
2. Ask (only if not already clear from the conversation): which **state source** (open-source
   native port via memory, console, mod bridge, saves)? Which exact build/version? Where do
   map data and assets come from, and which tier (registry vs local)?
3. Create `games/<id>/` with `README.md` (`GameSupportSchema` YAML frontmatter + 5 sections),
   `pack.ts`, `decode.ts` + `decode.test.ts` (start from a fixture),
   `catalogue/` (missions, items, collectibles, counters, reference: start small but real),
   `ai.ts`, and `fixtures/`.
4. Register it in the pack list, run `yarn vite-node tools/game-support.ts --write` to update
   `games/README.md`, add a demo state to `tools/demo-session.mjs`, and run
   `yarn check && yarn build && yarn ui:demo`.
5. Add the game to `docs/game-roadmap.md` with what is verified offline vs what still needs the
   PC.
