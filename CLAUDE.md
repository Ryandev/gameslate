# Mabel

A second-screen companion for PC games: a daemon on the gaming PC reads live game state and
streams it to a React web app on phones and tablets (map, inventory, missions, reference, AI chat).
Yarn 4 workspaces, TypeScript everywhere.

**Always use `yarn`.** Never `npm`, `npx` or `pnpm`. Node lives at
Node 24 (with nvm: `~/.nvm/versions/node/v24.5.0/bin`; prepend it to `PATH` in non-interactive shells).

## Quick reference

| Task | Command |
|---|---|
| Everything a commit must pass | `yarn check` (typecheck + lint caps + prettier + tests) |
| Commit through a check on the gaming PC (up to three at once there; checks here when the PC is off) | `yarn check-and-commit --remote -m "<message>" <path>...` (`docs/remote-check.md`; set up the PC with `yarn runner:setup`) |
| Everything a deploy must pass | `yarn verify` (check, `audit:deps`, build, `ui:demo`; stamps the tree) |
| Dependency audit (advisories, licences; needs the network) | `yarn audit:deps` (triage: the `audit-deps` skill) |
| Security audit (ways data could leave the PC) | the `security-audit` skill; `/review` runs it on a diff as `review-security` |
| Copyright audit (game material or copied text in what we publish) | the `audit-copyright` skill, before each public release; `/review` runs it on a diff as `review-data-licensing` |
| Typecheck | `yarn typecheck` |
| Lint ratchet | `yarn lint:caps` (`--update` lowers caps after you fix warnings) |
| Unit tests | `yarn test` · coverage: `yarn test:coverage` |
| Offline UI check (no PC needed) | `yarn build && yarn ui:demo` (or `yarn ui:demo --remote`: built and run on the gaming PC, `docs/remote-check.md`) |
| Live UI check (PC on) | `node tools/ui-check.mjs` |
| Build | `yarn build` |
| Use unreleased plugin builds (ui:demo, deploy) | set `MABEL_LOCAL_PLUGINS` to their `dist/<id>` folders, then `yarn build` (see `.env.local.example`) |
| Publish the sdk (first bump `packages/sdk/package.json` and its copy, `SDK_VERSION` in `packages/sdk/src/plugin-package/min-sdk.ts`) | `set -a && . ./.env.agent && set +a && cd packages/sdk && YARN_NPM_AUTH_TOKEN="$NPMJS_ACCESS_TOKEN" yarn npm publish --access public`, then tag `sdk-vX.Y.Z` (the git-ignored `.env.agent` holds the maintainer's npm token; never print it). The registry can take 20 minutes or more to list a new version: a second publish then fails "Cannot publish over previously staged version" (409), which means it's already there, not that it waits for an approval; check `curl -s https://registry.npmjs.org/@mabelguide%2fsdk/<version>` (2026-12-17: 0.8.0 was sent to the maintainer as needing approval when it was only slow) |
| Release plugin repos and pin them (each with its `release-notes/<version>.md` written first: `commits-and-releases.md`; patch bump, check, tag, push, wait for the release run, pin, build and `ui:demo` on the pins, commit the pins; no push of the core, no deploy) | `yarn release-plugins --summary "<pin note>" --trailer "<co-author line>" <id>...` |
| Pin released plugins | `node tools/pin-plugin.mjs <id>@<version>...` (one call for all; never a shell loop), then `yarn build && yarn ui:demo` before committing: the hook refuses pins the demo hasn't passed on (but on a `lead-pins-<n>` branch, whose PR runs it: REMOTE-31) |
| The Windows tester's zip (after `yarn build`; unsigned, no updater: #37) | `yarn package:windows` → `release/Mabel-<version>-windows.zip` and its `.sha256` (send the sha256 apart from the zip) |
| Deploy to the gaming PC | `yarn verify && yarn deploy:chimeraos` (refuses an unverified tree; the PC is `MABEL_PC` in `.env.local`) |

## Before implementing

1. Read the relevant `.claude/rules/` files, starting with `architecture.md`, `game-packs.md`,
   `testing.md` and `code-quality.md`. Anything touching memory reads also needs
   `memory-offsets.md`. Anything touching game data needs `data-licensing.md`. Anything that
   sends data off the PC or to another party (reports, links, exports, AI prompts) needs
   `security-design.md`, and its ticket or spec gets `/review #<issue>` before it's built.
2. Find the most recent change of the same kind (`git log`) and follow its pattern.
   Ask the premise questions first (`docs/mfic.md`, "Premise first"): is each constraint
   you're working around still live, and does this change make an existing check's premise
   stale?
3. Game-specific behaviour goes in a plugin repo (`../mabelguide-n64`, `-idtech1`, `-perfectdark`,
   `-timesplitters2`, `-shipofharkinian`, `-ps1`, `-ps3`, `-xbox360`, `-blasphemous`,
   `-hollow-knight`, `-twilight-princess`, `-snes`) and nowhere else, registry data included
   (`plugin/registry/games/<id>/`). Shared code reads behaviour from the pack. ESLint flags
   game-id literals in the core.

## Key rules

- **Refine as you go.** Every game added or fixed leaves the tools and skills better: what a
  review, a route or a live run taught goes into the plugin skills
  (`packages/sdk/template/claude/skills`, synced to the plugin repos with
  `yarn plugins:claude --write`) or into `mabel drive` /
  `mabel-plugin`, in the same change. A build-skill lesson goes in the side file it belongs to
  (`SKILL.md` lists them). Brief agents to do the same (`game-packs.md`).
- **Get better without being asked.** Nobody should have to ask "what did we learn?". Every agent's
  brief asks for its lessons, and every hand-back gives them: what went wrong or took long, and what
  would have stopped it. The lead puts them in before that work's release, as a test first, then a
  rule or skill line, and the release commit names where they went (`Lessons: tests.md`, or
  `Lessons: none, <why>`). Before a brief, read the lessons for that kind of work and give the ones
  that apply. A fault seen a second time means its lesson failed: replace it with a check. Lessons
  replace old lines rather than pile up. Why (the maintainer, 2026-12-25): "I dont want to have to
  keep nudging you"; that day's lessons were waiting for a batch the next day until they asked.
- **`PRINCIPLES.md` is the promise to players.** A change that breaks one is refused and raised with the maintainer, never worked around; a game's memory, files and saves are never written to in anything a player runs (`.claude/rules/principles.md`).
- No `any`, no type assertions (`as`) outside tests. Validate untrusted input once, at the
  boundary, with zod.
- Use `debug` (`mabel:<area>`) for logging in libraries, not `console.log`.
- Tests live next to the code (`*.test.ts` / `*.test.tsx`). Every bug fix gets a regression test
  that fails without the fix. Never weaken or skip a test to get green.
- Guards read as guards: `guard(cond, msg)` / `guardNotNull(value, msg)` from `@mabelguide/sdk`, not
  `if (!x) throw new Error(...)`; every `catch` rethrows or says in a comment how it recovers
  (`.claude/rules/code-quality.md`, `fail-loud.md`).
- Fail loud: a fallback is only legitimate when the absent state is *expected* and the fallback
  has a *real* value source (`.claude/rules/fail-loud.md`).
- ESLint caps in `lint-caps.json` only go down.
- Memory offsets are never guessed: pin a build id and verify with `offsetof` against the
  game's source, or, for an N64 game with no usable decomp, against the screen across a TAS
  replay's snapshots (`.claude/rules/memory-offsets.md`).
- Data derived from games or unlicensed sources is generated on the player's PC and never
  committed (`.claude/rules/data-licensing.md`).
- Before answering whether something should be kept, removed or built a certain way, search
  `docs/` and `.claude/rules/` for a recorded decision (`grep -rn "Decided" docs/`) and quote it.
  Why: on 2026-12-05 the registry was called "needed", against the recorded 2026-11-28 decision
  to retire it (`docs/plugin-architecture.md`).
- A changed decision, or a changed behaviour (an order, a default, what loads first), sweeps
  what enforced the old one: in the same change, grep the core's and the plugin repos' tests,
  checks, lint rules and skills for the old rule and fix them. Why, for behaviour: on
  2026-12-21 #163 drew the player's level first, and the demo page's DEMO-37 check, which
  asserted no Inventory pictures during the build, kept main's Demo page red until #174.
  For decisions: Why: on
  2026-12-16 the "numbers are fine" ruling (`data-licensing.md`) left mabelguide-gamecube's
  "names no amount" test blocking digits, and an agent wrote vaguer text around it ("a second
  batch" for 40 Joy Pendants) until `71ea43c`.
- Commits: `type(scope): description`, straight to `main`, with the co-author line from the
  session. Commit messages and release notes (`release-notes/<version>.md`: a release's page, and the core's tag message):
  `.claude/rules/commits-and-releases.md`.

## The gaming PC

`$MABEL_PC` in the git-ignored `.env.local` (ChimeraOS). It may be off: then verify offline (`yarn ui:demo`) and list
what still needs the PC. To test, launch and quit games yourself with `gs-game` (but never close one the player is playing);
deploying restarts only `mabel.service`. See `.claude/rules/gaming-pc.md`.

When the maintainer is away for a set time, keep working until they're back, and report a blocker the minute
you hit it (`.claude/rules/unattended-work.md`).

## When things go wrong

When you produce wrong output and the user catches it, don't just apologise. Find the root
cause, then propose a permanent fix: a rule in `.claude/rules/`, a test, or a doc. Ask whether
to commit it now. Every failure should leave the project better.

The steps, and the slips so far with their guards, are `.claude/rules/self-improvement.md`: "I should have" is a request for a guard, written the same turn.

The same holds for every bug or slip you or an agent find, not only those the maintainer
catches: a review finding, a check that passed on broken code, a stale premise, a wrong claim
relayed. Ask why it happened and whether that kind can be stopped from recurring, cheapest
first: a test or lint rule that fails on it (best: nothing to remember), a tool that removes the
step, a line in a review lens (`.claude/agents/review-*.md`), a rule here or in
`.claude/rules/`, a plugin skill lesson (`packages/sdk/template/claude/skills`). Put it in the
same change as the fix, or file it as a ticket if it's core work for another session; when no
guard is worth its cost, say why in the commit. Brief agents to do the same. _(the maintainer,
2026-12-21: "I'd like you to be in a place to self-improve, or at least document the pitfalls so
they don't re-occur")_

## Saving knowledge

Default to the repo, not personal memory:
- Team-wide guidance and gotchas → `CLAUDE.md` or `.claude/rules/`
- How systems work, runbooks → `docs/`
- Truly personal context → memory

## Reviews

`/review` runs the review lenses in `.claude/agents/review-*.md` over the current change. Use it
before finishing any non-trivial change. `/add-game` scaffolds a new game pack. A change that
claims spec criteria also gets `blind-approver`, which judges them without seeing the diff or
the tests (`docs/mfic.md`: prefer an oracle, then a blind check, over a lens reading the writer's
work). The MacBook reviews its own lower-risk core PRs and this session the risky ones; each PR's author
merges it once every check passes (`.claude/rules/pull-requests.md`, "Who reviews", decided
2026-12-23).
