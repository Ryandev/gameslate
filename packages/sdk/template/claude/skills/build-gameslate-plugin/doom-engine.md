# Doom engine

Read for a Doom engine game. Its ports are native ports too (`native-ports.md`).

## Pitfalls seen in real plugins: Doom engine

- **An open-source engine can prove its offsets here, headless.** Start the pinned build on free
  data with its own demos and read `/proc/<pid>/mem` in a gated test: Freedoom's demos showed the
  switches the engine follows are exactly the ones the Map pins. Wait for the new program to be
  mapped before opening its memory, run two engines at most, and stop them by PID
  (gameslate-idtech1 `src/engine.test.ts`, 2026-12-23).
- **Look for names and records the player's own files or engine already keep** before writing a
  list: Doom's level names are in the re-release's menu script, and dsda-doom keeps the player's
  best on every level (gameslate-idtech1 DOOM-22, DOOM-24, 2026-12-23).
- **dsda-doom counts each press and crossing of a line** (`player_activations`), whether or not it did
  anything, and saves keep the count; shots and monsters aren't in it. `gametic` runs on in the menus
  where `leveltime` waits, and no save sets it back, so the two together show a loaded save
  (gameslate-idtech1 DOOM-32, 2026-12-24).
- **Try a new build on the core's Demo page before its release:** run the steps at the top of
  `tools/ui-check-demo-page.mjs` with `GAMESLATE_DEMO_PLUGIN_DIR` set to it and `GAMESLATE_ENGINE_DIR` to the
  engine. Its checks otherwise run only once the pin is on `main` (2026-12-27).
