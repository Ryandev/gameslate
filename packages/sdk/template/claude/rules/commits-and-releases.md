---
description: How to write the release notes a player reads on a release's page
---

# Commits and releases

> The core repo's `.claude/rules/commits-and-releases.md` (in the core repo), the parts a plugin needs, word
> for word: the sdk's template test fails when they drift. `tools/release-page.mjs` is this repo's too.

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
