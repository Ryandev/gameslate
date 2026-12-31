- **NEXT** (TEMPLATE-27, TEMPLATE-28, #1280): the plugin template carries two more checks: `plugin/caveats.test.ts` (a listed game's README has
  `## Caveats` with entries before `## Limitations`, or the line "Every value read was seen on screen.", never both, and the markers "(untested)",
  "(not seen)" and "(no run)", or a bullet starting "not seen" or "no run", stand nowhere else) and `plugin/marks-held.test.ts` with `plugin/marks-held.ts`
  and `plugin/held-marks.ts` (every step, mission, chest list and Ref or item-guide entry that ticks is named, by kind and id such as `mission:<id>`, by what
  the game's own disc or cartridge test holds). Older games stand on a list in each test, empty in a new repo.
