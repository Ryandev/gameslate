# Agent instructions

This repository is a GameSlate plugin: it teaches GameSlate (a second-screen companion for PC
and emulated games) to read one or more games' live state, and builds their maps and icons from
the player's own files. It is public, under the licence in its `LICENSE`, and players install its releases by URL, so every
commit is published and every release runs on someone's gaming PC.

- **How-to**: `.claude/skills/build-gameslate-plugin/SKILL.md` (read "Before every release" at
  its top) and `.claude/skills/verify-gameslate-plugin/SKILL.md`.
- **Rules**: `.claude/rules/` (data licensing, memory offsets, fail loud, testing, TypeScript, release notes).
  They are the core's rules, word for word; where one names a core file, the core repo has it.
- **Review**: `.claude/commands/review.md` runs the lenses in `.claude/agents/review-*.md`.
  Without slash commands, read those files and apply each lens yourself.

## Non-negotiables

1. **No game data committed.** No game text (objective labels, dialogue, title cards), no
   positions or geometry traced from the game or its disc, no table values (prices, payouts,
   stats). Item, place and character names are fine. The rest is built on the player's PC by
   `plugin/assets.ts` (`.claude/rules/data-licensing.md`).
2. **Every image pin traced.** An emulated game's build `sha1` comes from
   `gameslate drive sha1 <rom|disc.cue>` (or a run's `run.json` `dataTrackSha1`), and the game's
   README names the full sha1 on a line saying where it came from; `plugin/pin-provenance.test.ts`
   fails otherwise. Every memory address has its source beside it
   (`.claude/rules/memory-offsets.md`).
3. **Unknown is never 0.** A value the plugin doesn't read is left out or marked untracked, never
   shown as 0, false or "not collected" (`.claude/rules/fail-loud.md`).
4. **Nothing called verified without the run.** A build's `verification` label, and any
   "verified" in prose, needs the run `.claude/rules/memory-offsets.md` requires for its console,
   named with its date in the README, on the route the console's row there gives (N64 and PS1
   have rows; a console without one ships nothing above `attract_only`).
5. **Commit through the check**: `yarn check-and-commit -m "type(scope): description" <path>...`,
   naming only the paths you changed.
6. **Review before every release**: run the review over everything since the last tag, and fix
   every high finding before tagging.
