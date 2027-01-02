# Guides: the player's own guide tab (#29)

The player brings their own guide: a web address saved for a game, shown as a tab. The idea is the
maintainer's (2026-12-13, #29). Rules held across it: Mabel is served over https (so a guide
is too); it never works round a site's refusal to be framed (no proxying the page, no stripped
headers); the AI chat never reads a guide; nothing is bundled or committed.

## What is built: the daemon's half

- **GUIDES-01** A guide address is https, on a public name: not an IP address or name on the home
  network, not carrying a user name or password, not on another port, and a plain web name
  (letters, digits and hyphens in dot-separated labels: `;`, `,` and `*` are refused, since a
  host goes into the page's policy). Anything else is refused with a reason the player can read. _(#29: the page is https, so a browser won't frame plain
  http; a frame must not reach the player's own network)_
- **GUIDES-02** An address is kept as the page would use it, without its `#` part, and is at most
  2048 characters; an empty one, or one that isn't a web address, is refused. _(#29)_
- **GUIDES-03** A guide's name is what the player typed, or the site's name (its host, without
  `www.`) when they typed none; at most 40 characters, and no markup or control characters.
  _(#29)_
- **GUIDES-04** Guides are kept per game, several allowed, at most 12; the same address twice for
  one game is refused, and another game may hold it. _(#29)_
- **GUIDES-05** A guide can be removed; removing one that isn't there changes nothing. _(#29)_
- **GUIDES-06** The page's `frame-src` holds exactly the origins of the saved guides (https only),
  beside `'self'`, and a CSP with none saved is the one it was. A saved value can't add a
  directive or a source of its own. _(#29: "frame-src stays closed except for the origins the
  player saved")_
- **GUIDES-07** A site that says it can't be framed (a CSP `frame-ancestors` that lists no open
  source, or `X-Frame-Options: DENY` or `SAMEORIGIN`) is `refused`; one that says nothing, or
  allows any parent, is `allowed`. A CSP's `frame-ancestors` decides when there is one. A
  redirect to another origin (ign.com to www.ign.com) is followed, and that origin is kept with
  the guide so the page may frame it too: the browser checks `frame-src` on each redirect. _(#29,
  checked on five real sites 2026-12-13)_
- **GUIDES-08** A check that fails (no answer, a timeout, a 403 from bot protection, any reply
  that isn't a success) is `unknown`, never `refused`: the tab tries the frame, and "Open in
  browser" stays one tap away. _(#29, 2026-12-13: IGN answered curl with 403 and browsers with the
  page)_
- **GUIDES-09** The check follows redirects, and every hop must pass GUIDES-01; a hop that
  doesn't, or more than five hops, is `unknown`. _(#29)_

- **GUIDES-10** Guides are saved on the PC, so every device sees them, and survive a restart: a
  save is a request from Mabel's own page, to this machine's own names, that checks the
  address (GUIDES-01), asks the site once whether it can be framed (GUIDES-07..09) and keeps
  the guide with what the site said; a remove, a list and a refusal of another site's page
  complete it. Saving and removing are for a paired device or the PC (PAIRING-16); reading is
  for any device. Every check that doesn't need the site (a duplicate, the limit, the name) runs
  before it is asked. A saved file is checked again when it is read: a guide that no longer
  passes GUIDES-01, a game that isn't a list, an id used twice or a game past the limit is left
  out with a line saying why, and the file is first kept beside itself as `guides.json.unreadable`
  (never over an earlier copy), so a list the player typed is never lost silently. A save that
  can't be written answers an error and changes nothing. _(#29)_

- **GUIDES-12** A guide's icon is made once, when the guide is saved, by the PC: the site's
  `/favicon.ico` (nothing else is asked, and no page is read for a `<link>`), through the same
  public-only fetch and held to GUIDES-01 at every redirect, taken only if it is a PNG or an ICO
  holding one, square, and re-encoded as a 64-pixel PNG made from its pixels alone (the site's
  bytes, text chunks and all, are never kept or served). It is served from Mabel's own
  address to Mabel's own page, and `img-src` gains no site. A site with no icon, or one that
  can't be read, leaves the guide without one, and its tab shows a letter. _(#29: "decoded and
  re-encoded as PNG, and served from our own origin")_
- **GUIDES-19** An icon file is read only if it is exactly what it says: at most 256 KB and 512
  pixels a side, not interlaced, its data the size its header gives (a file that inflates to more
  is refused, not inflated), every chunk and palette entry inside the file. Anything else is
  refused with its reason. _(#29)_
- **GUIDES-16** The page's `frame-src` follows the saved guides: a guide saved or removed changes
  the policy the next page load is served with (GUIDES-06), and every list, save and removal
  answer carries `frameOrigins`, what the page may frame now, because a page already open keeps
  the policy it was served with. _(#29)_
- **GUIDES-20** On the screen where a guide was just added, when the page's policy doesn't allow its
  site yet, Mabel loads itself again, by itself, and comes back on that guide's page, in front of
  Settings if that was open; the rest is as any reload leaves it (SHELL-64). It remembers the guide's
  id alone, in the tab's `sessionStorage`, for that one load. A site already allowed (a second guide of
  it), one that refuses to be shown (GUIDES-14) and an add that failed load nothing. An add answered after
  its box was closed (Cancel, Escape, a press outside) only lists the guide: nothing loads or comes in
  front, and a box opened since keeps what is typed in it. So it is too when the game stopped or
  changed while the PC was asking the site (the box went with it). A box still open when the game
  stops or changes goes with it: what comes back, on that game or another, is a closed box, and the
  address half typed in it is not shown again. "+" pressed again behind an
  open box is not a new box: the add still closes it. While something
  is half done (SHELL-65: a chat answer arriving, a message or a note not sent) it doesn't load by itself, and the guide's page has GUIDES-22's
  button. _(the maintainer, 2026-12-31: "I also tried the add guide feature and it works but I needed
  to close & reopen mabel for it?")_
- **GUIDES-21** It can't loop: only an add loads the page by itself, never anything the page finds as it
  opens. If the site still isn't allowed after the load, the guide's page has GUIDES-22's button.
- **GUIDES-22** A guide's page whose site the page's policy doesn't allow yet (another open screen, which
  never loads under somebody's hands) says "Mabel has to load again to show this guide." over a
  button, "Show it here", that does what GUIDES-20 does, and Open in browser. A Chat message typed and
  not sent is kept in the tab for that one load too, and is back in its box after it. While a Chat
  answer is arriving the button is greyed, its label as it was, and works once the answer is in. It is a button, never
  underlined text: only what opens the browser is underlined.

- **GUIDES-11** The header's last tabs, after the panels, are the game's guides: each the site's
  icon the PC kept (GUIDES-12) or, without one, the name's first letter on a tile, named for the
  guide to a screen reader, then a "+" that opens a box (the address, an optional name, Add).
  A guide's page is a thin bar (the site's name, Reload, Open in browser, Remove) over the guide
  in a frame. Reload loads the guide again from its saved address: another site's frame is closed
  to the page, so there is no Back (the maintainer approved the pictures on 2026-12-18; this
  one change is to report). A failed Remove says why on that guide's page only: opening another
  guide leaves it behind, and a removal that fails after the player moved on is never said on
  another guide's page. _(#29, design calls 1-3)_
- **GUIDES-13** The frame's sandbox is `allow-scripts allow-same-origin allow-popups
  allow-forms`, never `allow-top-navigation`, with `referrerpolicy="no-referrer"`. _(#29)_
- **GUIDES-14** A site the PC found refuses being shown is never framed: its page is one note
  and an Open in browser button. A site the check couldn't tell is tried in the frame, with Open
  in browser in the bar. _(#29)_
- **GUIDES-15** No guide's text, address or name enters the AI's context: the chat and prompt
  code never import the guides' code. _(#29)_
- **GUIDES-18** A guide saved or removed on one screen reaches the screens already open without a
  reload: the PC sends every screen a `guides:changed` message that names nothing (no address,
  name or id), and each screen reads the list again from the PC's own page. A save or removal
  that changed nothing (a refused address, a guide that isn't there) sends nothing. _(#29)_
