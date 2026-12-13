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
