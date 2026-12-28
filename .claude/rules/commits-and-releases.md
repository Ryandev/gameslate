---
description: How to write commit messages and the release notes a tester reads (the release tag's message)
---

# Commits and releases

The repo is public: neither a commit nor a release note names a real IP address, a home folder,
a local user or machine name, a ROM or disc path, or a token. Use `192.168.1.250` and
`/home/user/` in examples.

## Commit messages

```
fix(web): the .local offer goes back over the tabs, as decided (SHELL-21)

Why it changed, what was proved (the test that failed without it), what was left out.

Co-Authored-By: <the session's co-author line>
```

- **Subject:** `type(scope): what changes`, in plain words, lower case after the colon, no
  full stop. Say what someone notices, not which function moved: "the Map says no game is live
  when …", not "add isLive prop to MapSlot".
- **Type:** one of
  - `feat`: a new behaviour;
  - `fix`: a wrong behaviour corrected;
  - `refactor`: the same behaviour, reorganised;
  - `test`: tests or checks only;
  - `docs`: docs and specs only;
  - `chore`: versions, pins, keys and housekeeping;
  - `style`: formatting only;
  - `ci` and `build`: workflows and the build.
- **Scope:** the package or area: `web`, `daemon`, `sdk`, `sources`, `drive`, `tools`,
  `installer`, `updates`, `pairing`, a plugin id in its own repo. Join several with commas:
  `feat(sdk,web)`.
- **Ids:** the criteria the change holds go at the end of the subject, in brackets
  (`(SHELL-21, SHELL-22)`), and the ticket as `#37`. They point at the spec; they never replace
  the plain words.
- **Body:** the why, and anything a reviewer can't see in the diff. Some other rules ask for
  their own line here:
  - the sources a pack's data came from (`data-licensing.md`);
  - "formatting only" when a lint cap rises (`lint-caps.md`);
  - an allowlisted advisory's triage (the `audit-deps` skill);
  - a plugin release's `Lessons:` line (`CLAUDE.md`, "Get better without being asked").
- **Trailer:** the session's co-author line, last.
- One change per commit, through `yarn check-and-commit -m "…" <paths>`, naming only your own
  paths (`testing.md`, `unattended-work.md`).
- **Nobody skips the hook,** on any branch, a throwaway one included: no `-n`, no `--no-verify`, no
  `core.hooksPath`. Why: both sessions tried it on 2026-12-28 to save a minute, and both were refused.

## Who a commit is by

Every commit on every machine is authored and committed as the maintainer's declared identity, the
noreply one in `.mailmap` (`Ryan Powell`), with the session's co-author line as the trailer. No
other name or address: not a work or personal address, not a machine's name (`Claude (thinkpad)`).
A second machine (the thinkpad, a plugin repo's clone, a runner) sets it once, in each clone:
`git config user.name` and `git config user.email` to the `.mailmap` pair, and checks with
`git var GIT_AUTHOR_IDENT` before its first commit. A branch brought back from such a machine is
checked over its range (`node tools/identity-check.mjs range origin/main..HEAD`) before it is
pushed; a commit with another author is re-authored first (`git commit --amend --reset-author`),
never pushed. A branch already pushed with one is rewritten author-only on its own branch, same
tree (`git filter-branch --env-filter`, then a `--force-with-lease` push the maintainer has agreed).
Why: on 2026-12-23 the thinkpad's git held a work-domain address, and its commits carried it into
4 commits on `main` (which can't be changed) and 10 open PR branches before the maintainer said to
use the same author as the rest and rewrite them.

## Release notes (the `v*` tag's message)

A tester build's release notes are the annotated tag's message: `git tag -a v2.4.0` on `main`.
The signed manifest carries them, and the tester's Settings shows them when an update is
offered (`docs/signing.md`, `docs/specs/updates.md`). They are written **for the tester**, not
for us.

- **Plain text only.** No Markdown, links, ids, ticket numbers, file names or commit types:
  Settings shows the text as written (UPDATES-19), so `**Map**` shows its asterisks.
- **Line 1, the subject:** one sentence on what this build is for. For example: "Map fixes, and
  your own guide in a tab." Then a blank line.
- **The body:** short lines, each saying what the tester will notice, in the app's own words
  ("the Map", "Settings → Plugins"):
  - what's new;
  - what's fixed;
  - anything they must do themselves (unpack a new zip by hand, set up the device again),
    first and plainly.

  Leave out what they won't notice.
- **At most 4,000 characters.** A lightweight tag, or an empty message, fails the release
  (UPDATES-05, `tools/release-manifest.mjs`).
- **Who writes them:** the maintainer, or an agent the maintainer has asked to (2026-12-19:
  "you can write them"). The maintainer approves every release on GitHub, and reads the notes
  then.
- **The version:**
  - patch (`2.4.1`) for fixes only;
  - minor (`2.5.0`) when anything is new;
  - major only when the maintainer says so.

  Bump `package.json` in its own `chore(release)` commit, and tag that commit once its CI has
  passed.

Example:

```
First test build: Castlevania: Symphony of the Night.

Open GameSlate on your phone or tablet while you play: the Map follows you room by room.
Add your own guide with the + beside the cog.
Unpack this zip by hand; later builds update themselves from Settings.
```

Why: on 2026-12-19, the first signed release needed notes, and nothing said what a tester
reads or how a commit is worded, beyond CLAUDE.md's one line.
