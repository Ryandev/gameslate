---
description: How to put a design question to the maintainer so it can be answered at a glance
---

# Design calls

A design call is a question the maintainer answers about how something looks or reads. Each one:

- **Names the screen and what you'd see there**, in the UI's own words: "Mario Golf, Items tab,
  the 'On the tee' grid", not "the slot grid's pick mode".
- **Says what would change**, in one plain sentence: "the other golfers stop being greyed out".
- **Shows it**: a before and an after picture side by side, the change marked or obvious. If two
  pictures need a spot-the-difference, the change is too small to ask about, or the crop is wrong.
- **Leaves out the internals**: no class names, criterion ids, ratios or hex values in the
  question. They go in the commit.

Why: on 2026-12-11 the maintainer answered three of six calls with "reads as garbled noise",
"I'm having to play spot the difference" and "cannot read this". Each had to be asked again.
