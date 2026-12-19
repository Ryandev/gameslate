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
  app shows the demo's recording of Freedoom's first level (BSD), and saves the Map and Inventory
  pages. Freedoom is the only game in them (`data-licensing.md`). A build without the
  pictures fails the page check.
- **Every claim is something that ships.** Each card names its sources in `page.mjs`. What is
  newer or narrower is said so: Windows reads PlayStation games so far, and the self-update is the
  Windows build's. macOS is ruled out (2026-12-18) and is not named.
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
