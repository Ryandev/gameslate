---
description: How to write commit messages, and the release notes a player reads (a release's page, and the core's tag message)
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
  when …", not "add isLive prop to MapSlot". It names no story secret ("Release notes").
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
`git var GIT_AUTHOR_IDENT` before its first commit. An annotated tag carries an identity too, and the
hook sees only commits: in a fresh clone read `git var GIT_COMMITTER_IDENT` before `git tag -a`
(2026-12-30). A branch brought back from such a machine is
checked over its range (`node tools/identity-check.mjs range origin/main..HEAD`) before it is
pushed; a commit with another author is re-authored first (`git commit --amend --reset-author`),
never pushed. A branch already pushed with one is rewritten author-only on its own branch, same
tree (`git filter-branch --env-filter`, then a `--force-with-lease` push the maintainer has agreed).
Why: on 2026-12-23 the thinkpad's git held a work-domain address, and its commits carried it into
4 commits on `main` (which can't be changed) and 10 open PR branches before the maintainer said to
use the same author as the rest and rewrite them.

## Release notes

What a player reads on a release's page on GitHub, every plugin's and the core's. **Decided (the maintainer,
2026-12-30):** "can we have a series of bullet points per game? if nothing changed for that game, just dont
show the game". Until then each page was a "Full Changelog" link. Pages already out stay as they are.

- **Written before the tag, in one place:** `release-notes/<version>.md` in the repo released. The page is
  made from it; nobody writes it twice. With none, or one that doesn't fit what changed, the release stops.
- **Drafted, then checked:** `node tools/release-page.mjs gather <version> --out <new file>` writes the log
  and the changed games to a file and prints a prompt; give both to Haiku. Then check each line of the draft
  against the changes themselves: a small model miscounts and adds what the log doesn't say. No workflow
  calls a model, and nothing goes out that nobody read.
- `node tools/release-page.mjs check <version>` says all that would stop it. A release tagged by hand runs it
  first; `yarn release-plugins` runs it itself. It says which release it counts from and what the page leaves out:
  read both. Run it before the release commit too, on the tree as it will be (committed in a throwaway clone): GameCube 0.16.0's
  notes failed only after its full check had passed and the commit was made (2027-01-01).
- **Read the notes against everything since the last tag, not since the draft:** the log, and for the core the plugins' manifests at that tag and now too (new
  games, `mapsSince`, added file lines), which the check doesn't compare (#1565). 2.7.0's draft missed four games to build again and a plugin
  whose update waits for a press (2027-01-02).
- **"The code can" isn't "a player gets":** for each line, find the pinned plugin or the default that uses it. The draft said that a disc from
  another region is named, and no pinned plugin lists one (2027-01-02).
- **A release that failed after its tag** reached nobody: put that tag in `release-notes/never-released.json`,
  with why (`{ "v2.4.0": "…" }`), in the change that follows it, so the next page tells its changes and its maps too. Why: core
  v2.4.0 and v2.4.1 and three PlayStation tags were never published (found 2026-12-30).

The file, in this order, each part only when there is something to say:

```
# Pictures of the Gears

Do this first: Build the maps of Xenogears again from the cog.

## Xenogears

- Each of the 15 Gears has its picture.

Left out: plugin/psx-gpu.ts: only Xenogears draws with it
Lessons: tests.md
```

- **The title** is what's new, in one line. The page puts the plugin's name and the version before it.
- **"Do this first"** only when the player must do something: build a game's maps again (name each game
  whose `mapsSince` moved), unpack a zip by hand.
- **A heading for each game that changed**, its full name, with 1 to 5 bullets, each one thing a player
  notices, in the app's own words ("the Map", "Settings → Plugins"). A game with no change isn't there. What
  every game gets goes under "All games". The core has areas in place of games (`release-notes/areas.json`),
  and "Everywhere in Mabel" for a change outside them all.
- **Nobody notices a change?** "Left out: <the game's id or the file's path>: <why>" stays off the page. When
  the whole release is like that, "Nothing you'll notice: <why>" goes on the page in place of the headings.
- **Plain words:** only what is true of this release, no judgement words, no story secrets, nothing about
  what did not change, no id, ticket, file name, commit type, link or Markdown. Count carefully: "one job a
  step" is not "one step".
- **A commit's subject names no story secret:** the page lists every subject under "Every change since", for anyone to
  read. Say "the castle's last fight", not who it is; the names go in the body. Why: GameCube 0.9.1's bullets kept a
  secret its log told (2026-12-30).
- **`Lessons:`** goes into the release commit, never on the page.

## The core's tag (`v*`)

The tag's message is what Settings shows a tester when an update is offered: the signed manifest carries it
(`docs/signing.md`, `docs/specs/updates.md`). It is the same notes as plain text, made by the tool:

```
node tools/release-page.mjs tag-message 2.5.0 > <new file> && git tag -a v2.5.0 -F <that file>
```

- **Never typed by hand:** the release is refused when the tag says anything the notes don't (RELPAGE-11), is
  a lightweight tag, or is over 4,000 characters (UPDATES-05). Settings shows it as written (UPDATES-19), which
  is why the notes hold no Markdown.
- **Who writes the notes:** the maintainer, or an agent the maintainer has asked to (2026-12-19:
  "you can write them"). The maintainer approves every core release on GitHub, and reads the notes
  then.
- **The version:**
  - patch (`2.4.1`) for fixes only;
  - minor (`2.5.0`) when anything is new;
  - major only when the maintainer says so.

  Bump `package.json` in its own `chore(release)` commit, with the notes, and tag that commit once its CI has
  passed.

Why: on 2026-12-19, the first signed release needed notes, and nothing said what a tester
reads or how a commit is worded, beyond CLAUDE.md's one line.
