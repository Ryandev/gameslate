# How AI is used

The whole statement, moved here from the README when that was made short (2026-12-31).

## How AI is used here

Most of Mabel is written with AI. The code is written with Claude Code, Anthropic's coding
assistant, and the commits credit it: as of 23 December 2026 (main at 017f4c9), 1,560 of this
repository's 1,793 commits carry a `Co-Authored-By: Claude` line (Claude Opus and Claude Sonnet). The maintainer,
Ryan Powell, directs the work, owns the project, and is responsible for what ships, and
approves each release on GitHub.

What stands between AI-written code and a release, all of it in this repository:

- Tests live beside the code, and a bug fix is meant to come with a test that fails without it.
  CI runs them on every push to main and every pull request; a full run on 29 December 2026 passed
  18,087. Every night, mutation tests change the code to find tests that cannot fail.
- Types and strict code rules are checked on the same runs. The known warnings are counted, and
  a change that raises a count is refused ([the counts](../lint-caps.json)).
- Every outside package is checked for known security problems and for its licence, on the same runs
  and again every night ([what fails it](specs/audit.md)).
- Every night, broken and random input is fed to the code that reads files and messages
  Mabel doesn't control ([how](specs/fuzz.md)).
- What the app must do is written as numbered criteria in [docs/specs](specs/), and a test
  fails if a criterion has no test naming it.
- Changes are read by separate review agents with their own checklists (correctness, security,
  data licensing, tests and more: [.claude/agents](../.claude/agents/)).
- AI has audited the whole of this repository for security, on dates we list
  ([the audits](security-audits.md)). On 23 December 2026 the public repositories and their history
  were searched for games' files, and none were found; written text has not been compared yet (#306).
- A game's memory addresses are never guessed: they are checked against the game's decompiled
  source or against the game's own screen ([the rule](../.claude/rules/memory-offsets.md)).
- No game's files, art or text are committed: they are built on your PC from your own copy
  ([the rule](../.claude/rules/data-licensing.md)).

This does not mean the code is free of mistakes or has been audited by anyone outside the project.
The hint chat is an AI too, and can be wrong, so treat its answers as hints.

It runs only once you set up an AI of your own in Settings, Chat AI. Each question sends
your AI where you are, what you have, your progress, who is nearby, the map's pins, what's in the
room, the guide's lines about it, your notes from every area, and the last messages of the chat.
Notes that look like a key are left out, but Mabel can't spot every secret: don't keep passwords
or keys in notes.
