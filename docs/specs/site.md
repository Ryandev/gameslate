# The Pages site's front page

The maintainer, 2026-12-19 (#86): "we need a split, we need a page to sell it, and another page to
demo it, the page to sell it should include all the features, the selling points & somewhere on
that page should be a demo online button with freedoom". The front page is at the site's root;
the live demo (`demo-page.md`) moved to its own folder, `demo/`.

## Design calls made while building (2026-12-19, for the maintainer's review)

- **Plain HTML and one sheet, no script.** The page is written by `tools/build-site.mjs` from
  `tools/site/page.mjs` and `tools/site/site.css`; its policy allows no script at all. It needs
  none, and a page with none is fast and has nothing to go wrong.
- **The app's own look, referenced, not copied.** The sheet starts with the first `:root` block of
  `packages/web/src/styles.css` (the stock theme's colours and fonts), taken at build, and the
  app's self-hosted fonts are served beside it.
- **The pictures are taken at build, never committed.** `tools/site-shots.mjs` opens the built demo
  in a phone-sized headless browser with the engine and the plugin's live code left out, so the
  app shows the demo's recording of Freedoom's first level (BSD), and saves the Map (Drawn, Outline,
  tilted, following), Inventory, Missions and Chat pages. Freedoom is the only game in them
  (`data-licensing.md`). A build without the pictures fails the page check.
- **Every claim is something that ships.** Each card names its sources in `page.mjs`. What is
  newer or narrower is said so: Windows reads PlayStation games so far, and the self-update is the
  Windows build's. macOS is ruled out (2026-12-18) and is not named.
- **A section per tab (2026-12-20, #95).** The maintainer: "sell the tiltable maps and the map
  outline on the front page, and sell each tab". The Map's section shows Tilt, Drawn or Outline,
  and Follow side by side, each its own picture; Inventory, Missions, Ref and Chat each sit beside
  theirs. Tilt and Follow are pictured with Follow on, close in, where the level reads; Outline as
  the whole level, to set beside the Drawn picture at the top. Tilted, the Map draws the level in
  3D whichever of Drawn and Outline is picked, so Tilt is pictured with Drawn on.
- **The pictures' plugin is the released one.** The recording the pictures show is taken with the
  plugin release `plugins.lock.json` pins, so its map is built with that release's asset code
  too, the one a player installs, even where the Pages build's live demo runs another commit's
  (`tools/demo-plugin/COMMIT`). Doom's level rows in Missions are built by the asset code.
- **Ref has no picture.** Doom's plugin has no Ref pages, so Ref is told as other games have it,
  with nothing said of Doom and no other game's art.
- **The Chat picture stops above the panel's foot.** There the demo says its chat is off (the
  demo's words, not the app's), and the app would show its question box. The Doom plugin's
  suggested questions, which the demo doesn't show with its chat off, are quoted in the words
  beside it, and the picture tool finds them in the pack's data first.
- **Old links.** The demo used to be the site's root: that address now opens this page, whose
  first button opens the demo.

## Fields that leave the browser

None. The page has no script and no form, and loads only its own origin's files.

## Criteria

- **SITE-01** The site's root is the front page and the live demo is at `demo/`; the front page's
  first button, "Try the live demo", opens the demo and is in the first screen at 1440 and at 390
  px wide. The demo's header links back to the front page (its "GameSlate", 44 px tall, the way back on a phone, and "About GameSlate" on a wider screen).
- **SITE-02** The front page names every feature that ships, in the app's own words: the Map
  following you, Inventory and Missions, your own guide in a tab, Ref, the hint chat with your own
  key, spoiler levels, phones and tablets on the home network, nothing about the player leaving the PC but what Chat sends (no sentence claims more), and what the daemon fetches, a plugin per
  game and console, signed updates, Windows and Linux. It never names macOS.
- **SITE-03** It says how to get GameSlate (the latest release, for Windows and for Linux, and the
  README's install steps) and links the source.
- **SITE-04** It is held to the demo's rules (DEMO-08): a policy `<meta>` as the first element of
  its `<head>`, allowing its own origin only and no script; no script element; no request leaves
  its origin; nothing is stored. Checked in a browser at 1440 and 390 px.
- **SITE-05** Its pictures are of the real app reading Freedoom, taken from the built demo at build
  time (never committed): each has a text alternative and loads.
- **SITE-06** It looks like the app: the stock theme's colours (the first `:root` block of the
  app's stylesheet) and the app's own fonts, self-hosted; every link in its bar and its footer and every button is at
  least 44 px tall (links inside a sentence are the exception WCAG allows); body text has a
  contrast of at least 4.5:1 with its background; nothing runs off the side at 390 px; the hero's text starts at the sections' left edge, with room under the bar.
- **SITE-07** The front page has a section for each of the app's tabs, by the tab bar's names and
  in its order: Map, Inventory, Missions, Ref and Chat, each saying what the tab does. Each but Ref
  has its own picture of the app on that tab reading Freedoom, and each picture loads at 1440 and
  390 px. Ref, which the Doom plugin doesn't fill, has no picture and says nothing of Doom.
  _(the maintainer, 2026-12-20, #95)_
- **SITE-08** The Map's section sells Tilt, Drawn or Outline, and Follow by the toolbar's own
  words, each with a picture of the Map in that state: tilted (the button reading its angle),
  Outline picked, and Follow on. The picture tool presses the toolbar's own buttons, by their
  titles, and takes no picture until each reads as the picture says. _(the maintainer,
  2026-12-20, #95)_
- **SITE-09** What the page quotes of a tab is on it: Missions' rows ("Find secret 1 of 4, about
  8 m north-west of the Strength Symbiote", the exit, On Map, Ask Guide) are on the Missions tab the picture
  shows, and Chat's suggested questions ("Where is the blue key?", "How do I reach the exit?")
  are in the pack's data the demo recorded; the picture tool takes no picture of a tab missing
  one. The Chat picture stops above the demo's note that its chat is off. _(#95)_
