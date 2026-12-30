# A release's page on GitHub

What a player reads on a release's page, every plugin's and the core's, from the next releases on; pages
already out stay as they are. Until 2026-12-30 each was a "Full Changelog" link and nothing else.

**Decided (the maintainer, 2026-12-30):** "can we have a series of bullet points per game? if nothing changed
for that game, just dont show the game", with the full change log on the page too, drafted by a small model
from the change log ("yes").

How it goes (`tools/release-page.mjs`, `tools/release-notes.mjs`, `tools/release-draft.mjs`, each plugin
repo's copies of them):

1. `node tools/release-page.mjs gather <version> --out <new file>` writes the log and the changed games to a
   file and prints a prompt. The lead gives both to a small model (Haiku), then checks each line of its
   draft against the changes.
2. The notes go in as `release-notes/<version>.md`, before the tag. They are the one source: the page is
   made from them, and so is the core's tag message.
3. `node tools/release-page.mjs check <version>` says everything that would stop the release.
   `yarn release-plugins` runs it before the first release (RELPLUG-10).
4. The release workflow makes the page from the notes, and its publish job uploads it.

The notes:

```
# What is new, in one line

Do this first: Build the maps of Xenogears again from the cog.

## Xenogears

- Each of the 15 Gears has its picture.

Left out: plugin/psx-gpu.ts: only Xenogears draws with it
Lessons: tests.md
```

"Left out" and "Lessons" are for us, and stay off the page. A line indented by two spaces carries on the one
above.

## Security design (`.claude/rules/security-design.md`)

| What goes out | Controlled by | Goes to, through |
|---|---|---|
| The notes' title, first step and bullets | whoever writes them; read by the lead and the check | the release's page, public |
| The subjects of the commits since the last release, and their range | whoever committed: already public in the repo | the same page, folded |
| The gathered file: commit subjects, bodies and file names of a public repo | the same | the model the lead drafts with, given by hand |

No workflow calls a model or holds a key for one, and nothing is published that nobody read. A commit's
subject and the notes are text nobody trusts: never written into a script (RELPAGE-12) nor read as markup
(RELPAGE-08). What the build job uploads is that job's word, and it runs every dependency, as for the zip
itself.

## Criteria

- **RELPAGE-01** A release with no `release-notes/<version>.md` is refused, saying where they go and how to
  start them. The file holds a title, "Do this first", a heading per game with its bullets, "Nothing you'll
  notice", "Left out" and "Lessons"; any other line is refused, naming it.
- **RELPAGE-02** Every game whose shipped files changed since the last release (the highest `vX.Y.Z` below
  this one that its commit holds) has a heading, or a "Left out: <its id>: <why>". A heading for a game that
  didn't change is refused, and so is a "Left out" for one. Tests, tools, fixtures, docs and `support.json`
  aren't shipped. A game's own entry in the plugin's manifest is.
- **RELPAGE-03** A changed file that every game shares (a console's reader, the sdk in `package.json`, the
  manifest's own lines) needs the heading "All games", or a "Left out: <path>: <why>". When only one game
  gets it, that line names the game, which may then have its heading. In a plugin of one game, whatever ships
  is that game's.
- **RELPAGE-04** A heading is a game's full name from the manifest, once, with 1 to 5 bullets.
- **RELPAGE-05** The title, "Do this first", the bullets and "Nothing you'll notice" hold no criterion id (by
  the prefixes the repo's specs and log use, so a gun called AK-47 is none), ticket number, source file's
  name, commit type, commit, link or Markdown, and no token, home folder or network address.
- **RELPAGE-06** When a game's `mapsSince` moved, "Do this first" says "maps" and names the game (a plugin's
  one game needs no name). A game new in the release asks for nothing: nobody has built its maps.
- **RELPAGE-07** A release in which nobody notices anything says "Nothing you'll notice: <why>", in place of
  every heading.
- **RELPAGE-08** The page: its title is "<the plugin's name> <version>: <what's new>"; then what to do first,
  in bold, only when there is something; the games by name, alphabetically, with their bullets; and, folded, the
  subjects of the commits since the last release with the link that compares the two. In all of it HTML and
  Markdown show as they were written, an `@name` calls nobody, and a subject naming a token, a home folder or a
  network address is replaced by a line saying so. A log too long for GitHub (125,000 characters) is cut,
  saying how many changes are left.
- **RELPAGE-09** `gather` writes the changed games, those whose maps have to be built again, and each commit's
  subject, body and files into a new file, never over one, and prints a prompt for the drafting model with the
  rules one a line: only what the log says, no judgement words, no story secrets, what the player notices and
  not how, nothing about what did not change, and careful counting.
- **RELPAGE-10** The core's headings are areas of the app, from `release-notes/areas.json`, each with the
  folders that ask for it when they change; a change elsewhere asks for nothing.
- **RELPAGE-11** The core's `v*` tag message is `release-page.mjs tag-message <version>`: the same words as
  plain text, at most 4,000 characters, without the log (UPDATES-05, 19). The release is refused when the tag
  says anything else.
- **RELPAGE-12** In every release workflow the build job, whose token only reads, makes the page and uploads
  it. The publish job checks nothing out and runs nothing of the repo's: it hands `gh` the title and the page
  from files, so nothing in them reaches a shell as code. The core's rehearsal (UPDATES-28) makes a page too:
  from the next release's own notes once they and its version are in, with stand-in words until then.
