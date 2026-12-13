# Verify routes

`gameslate-plugin verify verify/<route>.json` runs the game to a known moment and checks what a
local GameSlate daemon reports (and the emulator's own memory reads) against the file. The
`verify-gameslate-plugin` skill (`.claude/skills/`) is the how-to; this folder holds what its
routes need. Screenshots a run writes here (`*.png`) are game-derived and git-ignored.

| File | What it is | Run with |
|---|---|---|
| `<route>.json` | A route: the emulator command, steps to the moment (`press`, `waitFor` a peeked value), then `expect` (phase, location, counters, ranges). Machine paths are `${NAME}`s, never written in: `tools/verify-specs.test.ts` parses every spec with them set and fails when one runs without them, or names a variable `.env.local.example` doesn't list. | `gameslate-plugin verify verify/<route>.json` |
| `<route>.steps` | A boot recipe for an attract run: timed presses from power-on, one per line (`# comments`), written before the run and followed blind. Screenshots are read after the run, to correct the recipe for the next one, never to choose a press during it. | `gameslate drive attract <rom> <frames> --steps-file verify/<route>.steps` |
| `<route>.pokes` | Planned writes for "poke and watch" (N64 under BizHawk): `<frame>:<u8\|u16\|u32\|f32>@0x80…=<value>[:hold]`, a poke a line, `#` comments, the rest of a line its reason. The screen then shows whether an address is what the pack says. Poked snapshots are filed apart and marked; they are never the game's own state. | `gameslate drive tas … --poke-file verify/<route>.pokes` (`drive attract` takes it too) |
| `retroarch-pad.cfg` | Appended to RetroArch's config (`--appendconfig "${RETROARCH_PAD_CONFIG}"`): buttons arrive over UDP and the game keeps running unfocused, so no window needs the keyboard. | named in a route's emulator command |

Set the variables in `.env.local` and export them before a run:
`set -a && . ./.env.local && set +a`. The driving commands are the core's (`gameslate drive`,
`docs/emulator-driving.md` (in the core repo)); a PS1 game replays a TAS in BizHawk where
TASVideos has a movie for it (pokes and presses too), and has attract runs (no pokes or presses)
where it hasn't.
