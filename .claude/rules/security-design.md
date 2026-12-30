---
description: Threat-model a design that sends data anywhere before it becomes a ticket or a spec
---

# Security in designs

A design that moves data off the PC or to another party (a report, a link, an export, a log, a
notification, an AI prompt, a URL opened in the browser) lists, in its ticket or spec, before
anything is built:

1. **Every field that goes out.**
2. **Who controls each field**: the core, the plugin, the player, or the game's memory.
3. **Who receives it**, and through what (a URL, the clipboard, an HTTP request).

Then apply two assumptions:

- **Anything a plugin controls is hostile.** Its text (error messages, labels, notes, stack
  strings), its URLs (manifest links) and its choice of *when* to fail can all carry what it read.
  A plugin reads game memory, and a game's process holds more than the game: Steam's client
  library, with the player's account name and session tickets, is loaded into many games.
- **The receiver may be the plugin's author.** A report safe to send them holds only what the
  core generated and they already know (versions, ids, positions resolved through their own
  pinned files), never runtime text.

When the design is a ticket or a spec, run `/review #<issue>` or `/review` on the spec change:
`review-security` reads designs as well as diffs.

Why: on 2026-12-13 the first plugin crash-report design (#27) put the plugin's own error message
and stack string into a report sent to the plugin's issue tracker, so a plugin could read
something, write it into an error and crash to get it out. The maintainer caught it; no lens
reviewed tickets.

## A file an older GameSlate reads

A new field never goes into a file that is read strictly (`pairing.json`): the version before refuses
the whole file, and after a roll-back GameSlate doesn't start, or unpairs everyone. Give it a file of
its own, which the old version never opens (`device-names.json`), and test the old file's exact keys.
Why: the first build of typed names put them in `pairing.json` (2026-12-29).

## A page nobody paired with

A route an unpaired reader may call sends a state, never the data behind it: `GET /api/plugins` gives
`chosen: 'coming' | 'failed' | null`, not the chosen plugins' ids, folders or reasons (SETTINGS-257's one exception).
A new field there is named in that spec first. Why: the plugins page needed to say a plugin is on its way
before pairing (#547, 2026-12-30); the state answers it and leaks nothing a plugin or a file chose.

## Signing keys

Agents never read, copy or make the update signing keys (`~/.gameslate-keys`, the
`GAMESLATE_RELEASE_KEY` secret) and never set GitHub secrets: the maintainer makes them on their
own machine (`docs/signing.md`). Tests make throwaway keys in a temp folder. Why: the root key is
what every tester's laptop trusts (`docs/specs/updates.md`, decided by the maintainer on
2026-12-17, #37); a copy in a transcript or a scratchpad is a copy outside their control.
