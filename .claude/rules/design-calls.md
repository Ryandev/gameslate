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
- **Is numbered** (1, 2, 3 … in the heading), so an answer can name it. Why: on 2026-12-12 the
  maintainer answered nine unnumbered calls as "A–I" and asked for numbers in future.
- **Comes as one picture**: a PNG of the whole sheet, not an HTML page beside it (the maintainer,
  2026-12-12). Build it from a temporary page if that's easiest, and keep only the PNG.
- **Uses the pack's own text in a mockup**: labels, places and hints read from the plugin's
  catalogue, never game facts written for the picture. Why: on 2026-12-16 a mockup's Grappling
  Hook placeholder ("the chest past the miniboss") contradicted the pack ("Medli gives it"),
  which four sources and the decomp bore out, and the call needed a fact-check before it could
  be answered.
- **Is drawn before its words are settled.** A new state of a page is drawn first, with the data the PC
  would really send, and its words are written from the picture. Why: on 2026-12-30 a switched-off
  folder's line read well and passed every test, and the picture showed it beside the green switch of
  the folder around it; the right switch needed no sentence at all.
- **Leaves out the internals**: no class names, criterion ids, ratios or hex values in the
  question. They go in the commit.

Why: on 2026-12-11 the maintainer answered three of six calls with "reads as garbled noise",
"I'm having to play spot the difference" and "cannot read this". Each had to be asked again.
