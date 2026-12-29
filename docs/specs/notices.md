# Notices: busy, and what waits on the player

The maintainer, 2026-12-27: "a little progress bar underneath the cog, when gameslate is busy
doing something, when tapping the cog, the progress is at the top & you can tap it to take you to
what plugin/whatever is busy working, then we dont need all the various progress bars"; and of the
first picture: "I want the progress bar in the button, hints at tapping the button to reveal the
progress bar otherwise looks good" (#818). This file holds the first part, "busy"; the fewer
notices that follow come in a second change.

## The rule (it also goes in the UI checklist, `docs/game-skins.md`)

1. **GameSlate is busy:** the bar in the cog's button, and a row at the top of Settings. No box,
   no other bar.
2. **Something waits on you, and the game goes on:** the number on the cog, and Needs you. Never a
   line on a page.
3. **The page can't show your game:** one line under the tabs, the most serious only, with its way
   out.
4. **You just did something:** one short message at the bottom.
5. **Something is missing from a page:** the page says why in that spot, once. A pop-up is only
   for a question the game can't start without, or one you opened.

## Busy

- **NOTICE-01** While a job runs, a bar lies inside the cog's button along its bottom, on every
  page, as full as the job is done. With no job, or the PC out of reach, there is no bar. _(#818)_
- **NOTICE-02** The cog's button is 44 × 44 px with and without a job, on a phone and an iPad. The
  gear is centred, and moves up 4 px in 0.2 s when a job starts and back when it ends. Nothing else
  in the header moves. _(#818)_
- **NOTICE-03** The bar is 3 px high, 8 px in from each side and 6 px from the bottom, so it never
  touches the border or the rounded corners. The number hangs off the top corner and covers
  neither gear nor bar, and above 9 it reads "9+". Gear and bar stand out at 3:1 or better on every
  game's colours, open or closed. Open, the border is red and the gear white. Amber is on the
  number only. _(#818)_
- **NOTICE-04** Until the parts are counted, a short piece slides along the bar. With reduced
  motion nothing slides or eases: the bar is still, striped and full width. _(#818)_
- **NOTICE-05** A map build of any game, not only the one on screen, is a job. A routine check
  for updates is not. _(#818)_
- _NOTICE-06 (not built: the PC lists one job, a map build; it needs an sdk field in
  `GET /api/plugins` that ships with the bar) A plugin being added or updated, and GameSlate's own
  update being fetched or installed, are jobs too, and two jobs are two rows, the map build first,
  the cog's bar being the first row's, never an average._
- **NOTICE-07** Settings starts with the job: the home page's first row, above the header card, is
  "Building maps for <game>", "41 of 68, slowly while you play" when it is gentle, and a bar; it is
  the real `progressbar`. _(#818)_
- **NOTICE-08** The row opens the page of the game being built, in Games (SETTINGS-550; it was the
  plugin's page, and the plugin's page still shows the job the same way). There the job is the first
  thing under the plugin's name and state, in view at 390 × 844 with no scroll, with Cancel only
  for a screen that may change plugins. It replaces that page's lower bar, its "Building…" button
  and its "Working…". _(#818)_
- **NOTICE-09** When a job ends: done, the bar fills and goes after a second, with no message;
  failed, the bar goes and Needs you has "The maps for <game> didn't build" with Try again, which opens the game's page in Settings, where its Build is (the
  reason is on that page); cancelled, the bar goes and nothing is said. _(#818)_
- **NOTICE-10** The cog's name says "busy" beside how many wait. A screen reader hears the start
  and the end once each and never the count; the end of a job that didn't finish is said in words
  about the build ("Map building stopped" when it was cancelled, "Map building failed" when it
  failed), never "GameSlate stopped", which reads as the app closing. A screen that isn't paired sees the bar and the row,
  and no number. The demo website's own build uses the same bar. _(#818)_
- **NOTICE-11** The building box (the count and its bar over the pages, and its failure line) is
  gone: nothing else says a map build is under way or that it failed. _(#818)_
