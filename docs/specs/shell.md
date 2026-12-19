# Shell: the page, the bar, what every screen shows

- **SHELL-01** Every page the game offers is always shown. There are no switches to hide a page,
  and an old `#panels=` link is stripped from the address and ignored. _(the maintainer, 2026-12-09)_
- **SHELL-02** The bar holds the game's logo on the left, the page tabs in the centre and the
  Settings cog on the right, on every screen. _(the maintainer, 2026-12-09)_
- **SHELL-03** A tab is its icon alone, on every screen; the current one sits in its gold plate.
  The page's name is in its title strip (SHELL-08), not the bar. _(the maintainer, 2026-12-10;
  replaces 2026-12-09's "the current tab adds its name, a tablet names every tab")_
- **SHELL-04** At 360 px wide the logo, the tabs and the cog all show, and no tab runs under
  the cog. _(2026-12-10; replaces 2026-12-09's "the logo goes first", which tab names needed)_
- **SHELL-05** A tab shows the game's icon where the theme names one, and the app's own icon
  where it doesn't or the art isn't built. _(the maintainer, 2026-12-09)_
- **SHELL-06** Settings is a plain cog with no name beside it. _(the maintainer, 2026-12-09)_
- **SHELL-07** The bar never shows the place name. _(the maintainer, 2026-12-09)_
- **SHELL-08** Every page but the Map opens with a title strip: the page's name, and at its right
  end the page's options button where the page has options. The Map has no title (it's obvious)
  and keeps its options in its own toolbar. Options are never in the bar. The strip is the first
  thing in the page's scrolling column, scrolls away with its cards, and has no background of its
  own (the maintainer, 2026-12-10: "part of that column of cards that scrolls", not pinned).
  _(the maintainer, 2026-12-10; replaces 2026-12-09's "the options button sits in that page")_
- **SHELL-09** Pages don't change on a swipe; only the tabs change them (a swipe would fight
  the map). _(the maintainer, 2026-12-09)_
- **SHELL-10** Only a page's own content scrolls; the document itself never scrolls.
  _(the maintainer, 2026-12-09)_
- **SHELL-11** The offer to switch to the PC's `.local` name goes away once dismissed (×) or acted on
  (Check), and isn't made again on that screen. _(the maintainer, 2026-12-08; its "until then it
  may cover the tabs" is replaced by SHELL-21, 2026-12-19)_
- **SHELL-21** The offer to switch to the `.local` name never covers the bar: it sits under it, as
  a row in the page, so the logo, every tab and the cog can be tapped while it shows, at 360 to
  390 px wide too. It is drawn in the theme's own colours, its Check and × at least 44 px.
  _(found live on a Pixel, 2026-12-19: the offer, cream on the dark theme, covered the logo, every
  tab and the cog until it was dismissed; this replaces the maintainer's 2026-12-08 "it may cover
  the tabs" and awaits their confirmation)_
- **SHELL-22** The offer waits while a pop-up is open (the first-visit spoiler question, adding a
  guide): it shows once the pop-up closes, never on top of it. _(found live on a Pixel,
  2026-12-19: it showed over the spoiler question)_
- **SHELL-15** A page's options button is drawn the same height as the tool buttons beside it
  (the Map's Note and Nudge), its touch area still 44 px. _(the maintainer, 2026-12-10)_
- **SHELL-14** Nothing is pinned under the bar: a page's content, its options and Chat's hint style
  sit in the page's scrolling column, under its title. A pack's status strip (Majora's Mask's
  clock) shows on Items alone, under its title, and on no other page, Settings and the Map
  included (MAP-09). The one
  exception is a warning that must show on every page (no connection, no game, a game or pack
  that can't be read), and the one-time offer of the `.local` name until it is dismissed or acted
  on (SHELL-21). _(the maintainer, 2026-12-10: "I dont want stuff pinned underneath the
  header bar")_
- **SHELL-16** The tab you're on sits on a quiet plate: easy to find, never brighter than an icon
  in the theme's trim colour beside it. _(the maintainer, 2026-12-11: "just go easy on the
  highlight"; Donkey Kong 64's golden banana sat beside a strong gold plate)_
- **SHELL-17** In a theme whose sections are pages (a game's menu colours), the plate behind the
  tab you're on is tinted from the page's card colour, so the bar and the cards below agree; the
  page's heading keeps its own colour, so the plate no longer matches it. _(the maintainer,
  2026-12-12, design call (v): "plate from the card colour", the mismatch with the heading
  accepted; Mario Golf's gold plate sat over light blue cards)_
- **SHELL-13** Tab icons are 28 px and in full colour whether or not their page is shown: with no
  names in the bar, the icons alone say which page is which. _(the maintainer, 2026-12-10)_
- **SHELL-12** With no game running, the app says so and how to start one; it never presents
  a game as being played when it isn't. _(the maintainer, 2026-12-06)_
- **SHELL-18** A shortcut to GameSlate on an iPhone's or iPad's home screen shows the app's own
  icon: a 180 px PNG (`apple-touch-icon.png`, opaque, as iOS fills transparent corners black)
  drawn from `icon.svg` by `tools/make-app-icons.mjs`, never by hand; the SVG stays the favicon
  and the manifest's icon. _(the maintainer, 2026-12-18: iOS ignores an SVG there, so the
  shortcut showed a generated placeholder)_
- **SHELL-19** A live message from the PC that this page can't take (not JSON, or failing its
  schema) is never dropped silently: it is logged through `debug` (`gameslate:live`) with its type
  and the first schema issue's path, never its payload, and counted. _(#30, 2026-12-18)_
- **SHELL-20** When a rejected live message is one that doesn't heal itself (any known type but
  `state:patch` and `heartbeat`: the daemon sends those once, so the page would stay wrong), or the
  third rejected message of the page's life arrives (non-JSON, unknown types and patches count
  towards that), the page says "This page doesn't understand the PC's GameSlate (updated?).
  Reload the page." until it is reloaded, and the link no longer shows as connected. It never
  reloads itself (`gaming-pc.md`: no reload bar, decided 2026-12-12), and one stray patch,
  heartbeat, non-JSON or unknown message alone shows nothing. _(#30, 2026-12-18)_
