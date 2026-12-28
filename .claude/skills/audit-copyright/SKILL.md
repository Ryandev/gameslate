---
name: audit-copyright
description: Audit everything GameSlate publishes (every repo's history, releases, the installer, npm, the website and its text) for copyrighted game material or copied guide text, and write a dated report
---

# Copyright audit

The question: **do we publish anything a game's owner, or a guide's author, could ask to have taken
down?** What may be committed is decided in `.claude/rules/data-licensing.md`: read it first, with
its "Decided" lines, and quote them rather than ruling again. Why this skill exists: the first
sweep (2026-12-23, #306) was a one-off that nobody could have repeated.

Run it before each public release, and after a new plugin repo or a history rewrite. For a single
change, `/review` runs the `review-data-licensing` lens.

It is read-only. Report first, then propose fixes: removing something from history, a release or
npm is the maintainer's decision. It can't prove we're clean, so the report says what was read,
what was sampled and what was skipped. This isn't legal advice, and neither is the report.

## 1. Every repo, with its history

List the repos from GitHub, never from memory or the folders on disk. The repos are moving from
`Ryandev/gameslate-*` to `mabelguide/mabelguide-*`, so ask both owners:
`gh repo list Ryandev --limit 200 --json nameWithOwner,visibility -q '.[]|select(.nameWithOwner|split("/")[1]|startswith("gameslate") or startswith("mabelguide"))'`
and the same with `gh repo list mabelguide `.
Mirror each into a new scratchpad folder (`git clone --mirror`, which brings pull request refs too;
a few at a time), then:

`node tools/copyright-sweep.mjs <clone>...`

It lists every file version worth a look, by its first bytes. For each kind:

- **Pictures:** open them. Group identical and near-identical versions, but open one of every
  group. Ours are icons, approved screenshots, Freedoom and made-up fixtures.
- **Audio, models, ROMs, discs, saves, archives:** each needs a named, licensed source, or a test
  that says it is synthetic. Look inside archives with `--dir`.
- **`base64 in text`, `binary`, `large text`:** find what made it (`git log --all --find-object=<oid>`).
- **`history`** counts as published. So does a commit no ref reaches: after a rewrite, ask GitHub for
  some old commit ids (`gh api repos/<repo>/commits/<sha>`) and expect "not found".

## 2. What we ship

Unpack each into its own new folder and run the sweep with `--dir`:

- the plugin zips pinned in `plugins.lock.json`, then older releases still downloadable;
- every file of the latest core release: the Windows zip, the Linux download and the installer. If
  the installer can't be unpacked here, say so in the report; don't assume it matches the zip;
- each version of `@gameslate/sdk` on npm (`npm`'s registry lists the tarballs; use `curl`).

Skip what `THIRD_PARTY_NOTICES` accounts for (Node, koffi, fonts), after checking it is listed.

## 3. The website and README

Open every picture and clip the site serves, not only those in git: the Pages build adds some.
Look for a commercial game's screen, box art, logo or character. Game names may say what
we work with; nothing may look official or endorsed.

## 4. Written text

The likeliest problem, and the one no tool settles. Manual pages, hints, walkthrough steps, mission
names and enemy notes were drafted from guides.

1. Per plugin repo: `gameslate-plugin overlap <sourcesDir> <file>...` with the saved sources in the
   main checkout's `private/<game>/sources/`, then the same with `--paraphrase`.
2. Read what `--paraphrase` lists beside the source. Then read a sample it did **not** list,
   from every game: it misses rewording and translations. A page that follows its source's points
   in order is the source's text.
3. No saved sources for a game: report it as **not checked**, never as clean.
4. Look for the game's own words: objective text, dialogue, title cards, item descriptions.

Never copy a source's text into the report beyond the few words that show the match.

## 5. Tables and numbers

Search the registry and catalogues for long lists of coordinates, prices, stats or level geometry
(`large text` hits are a start). Compare each with the tiers and the 2026-12-06 and 2026-12-16
decisions: ids, rules stated as text and a few amounts are allowed; a table dumped from the disc
isn't.

## 6. Code and notices

Each repo has a `LICENSE` (the core GPL-3.0-or-later with `PLUGIN-EXCEPTION.md`, `packages/sdk` MIT). Each file ported from another project has its `/*! Derived from … */` header
and an entry in `THIRD_PARTY_NOTICES.md`, and its source's licence allows it. Nothing comes from GPL or
unlicensed code.

## Report

`.harness/reviews/copyright-audit-<date>.md` (git-ignored: a public list of problems invites the
notice before the fix). Start with a table: each area above, what was read, what was sampled, what
was skipped and why. Then the findings, worst first:

- **What and where:** repo, path, commit or release, and whether it is live, in history or both.
- **Whose it probably is.**
- **Evidence:** what you opened or compared; "by name only" when you didn't.
- **Severity:** *high*, copied artwork, audio, game files or a guide's text; *medium*, close
  paraphrase, a dumped table or code without its licence; *low*, a missing notice or licence file.
- **Fix:** the smallest one, and the test that would stop it coming back.

Tell the maintainer about a *high* finding straight away, privately, before opening a public ticket.
Tickets hold what was checked and what is left; keep #306 up to date while it is open.
