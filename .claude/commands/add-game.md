---
description: Scaffold a new game pack in a plugin repo following the v3 contract
argument-hint: '<game-id> (kebab-case, e.g. doom)'
---

Scaffold a game pack for `$ARGUMENTS`.

1. Read `.claude/rules/game-packs.md`, `architecture.md`, `memory-offsets.md` and
   `data-licensing.md`. Every game lives in a plugin repo, never in the core: add it to the plugin
   that already covers its platform or engine (`../mabelguide-n64`, `../mabelguide-idtech1`, …), or
   start a new repo from the SDK template (`mabel-plugin init`). Follow the SDK's skills:
   `packages/sdk/template/claude/skills/build-mabel-plugin` (state source, verified addresses,
   packs, maps from the player's files, registry entry) and `verify-mabel-plugin` (driving the
   game to known moments and checking every tab). mabelguide-n64 (Mario Kart 64, Star Fox 64) is
   the worked example.
2. Ask (only if not already clear from the conversation): which **state source** (open-source
   native port via memory, console, mod bridge, saves)? Which exact build/version? Where do
   map data and assets come from, and which tier (plugin registry vs local)?
3. In the plugin repo create `plugin/<id>/` with `README.md` (`GameSupportSchema` YAML
   frontmatter + 5 sections), `pack.ts`, `decode.ts` + `decode.test.ts` (start from a fixture),
   a catalogue (missions, items, collectibles, counters, reference: start small but real), and
   `fixtures/`; list it in `plugin/live.ts` and `plugin/manifest.json`.
4. Print the open list (`yarn mabel-plugin open-list plugin --built dist/<id> --game <game> --maps <folder>`):
   every feature a game can have that this one doesn't, counted and by name. Work down it, and answer each
   in `support.json`; what is left goes in the README's Limitations.
5. Run the plugin's `yarn run check`, then in the core add a demo state to
   `tools/demo-session.mjs` and run `yarn build && yarn ui:demo` with `MABEL_LOCAL_PLUGINS`
   naming the plugin's `dist/<id>`.
6. Add the game to `docs/game-roadmap.md` with what is verified offline vs what still needs the
   PC.
