# The first run: one button to connect a phone, two questions to play (#727)

The website's last page says "1 Install, 2 Scan, 3 Play" (#428). The maintainer: "3 steps sells it
as really easy, reading our instructions is not. I want scan simplified", and for step 3, "can we
get the game to present both popups for allow + build? (2 separate popups is fine)". Part of #308,
beside #707 (what goes wrong). **Spec first**: both parts change what a press
covers, so the security lens reads this before any code (`.claude/rules/security-design.md`).

**Not decided here, kept as it is:** the network's default stays off until turned on (the
maintainer, 2026-12-18, `network-access.md`). This spec is written for a press. Whether other
devices may connect from the start is the maintainer's, see "Open questions for the lead".

The Scan criteria (FIRSTRUN-01 to 09) and the Play criteria (FIRSTRUN-10 to 22) are built, bold,
each held by a test (the trace asks for it). A promise a criterion keeps back is said in italics
inside it as not built.

## What goes out, what changes (`security-design.md`)

| Field or change | Who controls it | Who receives it, how |
|---|---|---|
| The network switch turning on (`lanAccess`, then a listener on `0.0.0.0`) | the player, by pressing the PC's own button or the tray's entry | every device on the network can then reach GameSlate's page (http landing page, https app); the PC's own page and the tray are the only callers |
| The code card: the PC's network link and QR code (`link`, from `GET /api/network`) | the core (the PC's address or `.local` name, and the port) | any device that can connect already knows the address; the PC's page draws it |
| The tray's "Connect a phone or tablet" and `gameslate connect` | the player, at the PC (the tray: a call inside the daemon; the command: the loopback route with NETWORK-03's checks) | the daemon; with a primary device it turns the network on, with none it only opens the page (FIRSTRUN-04) |
| The card's one-time announcement: the daemon remembers that the PC just asked for the card (the tray's choice, `gameslate connect`) | the player, at the PC | only a page on this computer (`here`), once, for a minute (FIRSTRUN-04); no address asks for it |
| The build question's words: the game's name, the plugin's name, the file lines | the game and plugin names are the plugin's manifest text (shown as text, SETTINGS-30); the file lines are the core's own words built from the declaration (FILES-06) | the player, on the PC's page or a paired device's |
| The build question's time words | the core: fixed words, or an earlier build's own time on this PC; never a number or text from a plugin | the player, on the same screen |
| One press of **Build maps**: the plugin's file grants (FILES-08), then its map-building switch, then the start of the build, stopping at the first refusal | the player, on a screen that may change plugins (the PC's page, a paired device, the primary: PAIRING-16) | the PC, over the three routes that exist already, each judged as today |
| "Not now" for a game (FIRSTRUN-12) | the player | the PC, kept in its settings folder with the game's id only: no name, path or plugin text |

Nothing a plugin controls goes anywhere new: its text reaches only the player's own screen, as
text. The receiver of a phone connection is the player's own network; the receiver of a build is
the PC's own disk.

## Hostile cases (each is held by a test when built)

- **A website links to `http://localhost:<port>/…`** (any page can): opened by hand or from the
  link, the PC's page shows the card with the button and changes nothing. No address, query or
  fragment turns the network on; only a click on the button on the PC's own page, or a choice in
  the tray, does. A page of another site cannot press it either: the change is refused unless it
  comes from GameSlate's own page (`fromOwnPage`, NETWORK-03).
- **A second device presses the button** (a phone, a paired device, the primary): it has no
  button, and the change it asks for is refused by the PC (NETWORK-03: only the PC itself turns
  the network on, judged by the socket, the Host and the lack of proxy headers). A paired device
  that asks for the build question's press gets the build question (FIRSTRUN-13) and nothing
  about the network.
- **The tray entry**: the tray is the PC's own process, so choosing the entry is the PC's own act
  (FIRSTRUN-04). Nothing on the network can choose it, and a request that merely says "I chose it"
  is not accepted: the tray reaches the daemon the way it does for Factory reset (TRAY-13),
  never through the network's routes.
- **What a "Build the maps?" yes covers**: exactly the files its lines list, for that game, that
  plugin and that build of the plugin's asset code. It lasts: the grants stay and map building
  stays on, so by MAP-80 the PC may start a build by itself later when none exists, until the
  plugin asks for more (FILES-10) or the player turns it off (FIRSTRUN-14). It never covers a
  rebuild started by the question, a folder the lines did not show, or another plugin. A plugin
  cannot change what it covers after the press: the grants recorded are the ones the screen
  showed (FILES-08).
- **A plugin that fails to be asked again**: "Not now" is remembered by the core for the game, so
  a plugin cannot make the question come back by crashing or by changing its text.

## What it does to the criteria already written

| Criterion | What this spec says of it |
|---|---|
| NETWORK-03, 04 (who may flip it) | Unchanged and relied on: the new button and the tray are two more ways for the PC to ask; the PC-only judgement stays the only gate. Turning off stays open to any device (NETWORK-04) and stays in Settings. |
| NETWORK-09 (the switch in Settings → Share) | Stays, under its own name, and turns it off again (FIRSTRUN-06). The button is a second way in, not a replacement. |
| NETWORK-11, 12 (the PC's browser opens localhost; status lines) | The tray entry and the install open the same localhost page, so NETWORK-11 holds for them. NETWORK-12's lines are unchanged. |
| NETWORK-13 (the note under the switch) | Said beside the button before the press (FIRSTRUN-01); the note under the switch is unchanged. |
| PAIRING-16 (who may use which route) | No level changes to the existing routes. `POST /api/network` stays "anyone" for off, the PC for on; the three build routes stay "paired". New rows: `POST /api/connect` and `/api/connect-card` (PC), and `POST /api/build-question` (paired; no GET: the record is in `GET /api/plugins`). |
| PAIRING-31 (the iPhone steps) | Unchanged; the number of steps is said before the first (FIRSTRUN-09). |
| PAIRING-59, TRAY-07 (the first load makes the primary; the first start opens the page) | Unchanged: the page the install opens is still the first load. |
| TRAY-03 (the menu's items and order) | Gains one item (FIRSTRUN-03), after Open GameSlate. |
| INSTALLER-04, 05; LINUXINSTALL-26 and its `install-open` (#194) | The install already opens the PC's page; this says the page it opens shows the Connect button (FIRSTRUN-02). LINUXINSTALL-26 (the install never opens the network) holds: the install opens nothing to the network, the player's press does. |
| SETTINGS-107, 108 (the read question: Allow, Not now, Never) | The read question stays first and unchanged (FIRSTRUN-11). Its "Not now" is forgotten at a restart (SETTINGS-108); the build question's "Not now" is remembered per game (FIRSTRUN-12): two different answers to two different questions, said so on each. |
| MAP-80..82, 84 (a build by itself; the Map's "Allow and build"; no route starts a build by itself) | MAP-84 holds: the question is a prompt for a press, never a build started by asking. Where this question applies (FIRSTRUN-10) it is shown in place of MAP-82's ask; MAP-82's ask stays for a plugin whose update asks for more (FILES-10), and its "Cancel" (hidden until the Map is opened again) is not "Not now". The lead answered this below. |
| FILES-06, 08, 09 | Reused as they are: the lines are FILES-06's words, the press records FILES-08's grants, and the daemon still refuses a build while a grant is not accepted (FILES-09). |
| GAMEDIR-07, 08 (a running game's own folder, "Use this folder") | Changed (the lead, #741, 27 Dec): the build question also asks for the folder the PC found the running game in, naming it, and one press agrees to it and starts the build (FIRSTRUN-90 to 94). The folder rules do not change: which folder may be offered is still GAMEDIR-03 to 06, 40 to 43 and FILES-27, and the answer is still the one POST of GAMEDIR-08, never a path. "Use this folder" in Settings stays as it is. |

### What must change when it is built (the sweep)

Tests and text to find and change in the same change as each criterion: the Settings → Share
tests that assume the switch is the only way on (NETWORK-09's); the tray menu's items and order
test (TRAY-03); the installer's and `install-open`'s expectation of which page opens
(INSTALLER-04, 05, PAIRING-52); the website's last page and the README's step lines (SITE-, README-)
once it is true; the Map's "Allow and build" tests (MAP-82) for a plugin that has never been
allowed; the offline checks that open Settings to turn the network on (`tools/ui-check-*.mjs`
that use `openSettingsPage(page, 'share')`); and the `settings.md` and `map.md` criteria that say
"Build maps then Allow" as the only route (MAP-45's wording, the cog's button): MAP-82 now says the Map's ask is quiet while the question is asked; MAP-45 and the cog's button are unchanged.

## The order

The player sees things in this order, and the spec holds it: the install opens the PC's page; the
PC's page shows **Connect a phone or tablet**; when a game starts, the read question comes first
(SETTINGS-107: Allow, Not now, Never); the build question comes only after the read question's
Allow, never over it and never before it (FIRSTRUN-11). The read question comes on every system: on
Linux the launch option is the player's yes to it, and the build question then follows alone.

## Criteria

### Scan: one button

- **FIRSTRUN-01** The PC's own page has a **Connect a phone or tablet**
  button where a first-time player sees it: the page the install opens, and the empty Map while no
  other device has ever connected. The press is the yes, so beside the button, before it, the page
  says what it does: "Devices on your network will be able to connect, but only a device you pair will see your game." and NETWORK-13's
  line about public Wi-Fi ("anyone on that network could open GameSlate: turn this off there"), and
  where to turn it off. One press lets other devices connect (the switch of NETWORK-03) and shows
  the code (the QR code and link of NETWORK-10). The code screen is kept simple (the maintainer:
  "reading our instructions is not" the way to sell it): "Scan this with your phone's camera", the
  code, its address, and **Turn off** (and **Close**, over a game) beside the code on a wide
  screen, one short line about public Wi-Fi and, on Windows, that Windows may ask (choose Allow),
  and the rest, "Devices on your network can now connect, but only a device you pair sees your game. Turn this off in Settings." and
  what the connection means, behind **About this connection**, closed. Over a running game the card
  is drawn as the scrolling pop-up the share sheet uses, so on a short screen its buttons are
  reached by scrolling and never lie off it. The button is offered only once the page's claim
  (PAIRING-59) has been answered (FIRSTRUN-04), and a press within half a second of the window
  getting focus is ignored (a page of another site cannot get it pressed by a double-click). Once a
  device has been paired the empty page offers a small button that opens the card instead of the
  whole card. The page reads the network's state once for everything on it, and again when the PC
  says in its heartbeat that it changed and when the window gets focus, so the card never says "will
  be" of a network that is on.
- **FIRSTRUN-02** The install ends by opening that page on the PC, on Windows
  (the installer's Finish) and on Linux with a desktop (`install-open`, #194), since the website
  says "GameSlate opens on your PC when it's installed". It opens the page and nothing more: no
  token or secret in the address, and the network stays off (LINUXINSTALL-26).
- **FIRSTRUN-03** The tray menu has **Connect a phone or tablet** (after Open
  GameSlate, TRAY-03). It opens GameSlate's own page on the PC, which shows the card, so the way in
  is still there after the first day. The tray has no room for the warning, so the page it opens
  says it (FIRSTRUN-01). The same words in the page's button and the tray, and never close to "Add
  a device" (pairing). Windows only, as the tray is.
- **FIRSTRUN-04** Choosing it in the tray is the player's yes, but it never opens
  the network before there is a primary device. With a primary device (PAIRING-59), the tray's choice
  (a call inside the daemon, as Factory reset, TRAY-13) turns the network on and opens the page
  with the code. **With no primary device**, the tray turns nothing on: it opens the PC's page, which
  claims (PAIRING-59), and the page's own button does the rest, so another device on the network
  cannot load GameSlate first and become the primary device. **The address alone never turns the
  network on**: the page opened by hand, or from a link on any website, with any query or
  fragment, shows the card with its button and changes nothing. There is no address that asks for
  the card: the daemon remembers that the PC just asked for it (the tray's choice, or `gameslate
  connect`) and tells only a page on this computer (`here`), once, for a minute, so the page shows
  the card; a page on another device is never told. The ask is spent when the empty page has
  shown the card, and the minute stops a card that has not been shown yet, so a game started later
  does not bring the card over it; a card that is up stays (the certificate steps on an iPhone take
  longer than a minute), and only Close, Done, Escape, a press outside or the game stopping ends it.
  The empty page is told of the ask too, so with a device already paired the tray's choice shows the
  whole card there, not the small button. A refusal the PC met when it was asked (the tray has no
  room to say it) is shown on the page while the network is still off and nothing has been pressed on the card since. This also covers a network that is already on. The daemon refuses to turn the network on
  while there is no primary device, inside the queued change and again just before it listens, so a
  Factory reset that lands between the press and the listening leaves it off. The refusal carries
  a code of its own (`no-main-device`); on the PC's own page only, a press refused with that code
  reads pairing again and claims. Another device's page never gets the right to claim back from a
  read or a refusal (PAIRING-59, 62). Tests: no primary device, choose the tray entry, the network is still off; the page at every
  address shape (`/`, `/#connect`, `/?connect=1`, a link from another origin) finds it still off;
  a page on another device is told nothing, and the PC's page is told once and not again after
  the minute. With a game showing, the card comes up over it, with a Close button, only when the
  PC says it just asked; with no game the empty page holds the card already, so it is never twice.
- **FIRSTRUN-05** On Linux the Linux installer writes no menu entry, so `gameslate
  connect` is the whole of this: it asks the daemon, over the loopback route with NETWORK-03's
  checks (as `gameslate pairing reset` asks today), for the same act as the tray's choice
  (FIRSTRUN-04, including doing nothing to the network while there is no primary device), and opens
  the page. Another program running as the player could send that too; it can already edit the
  settings file, so it gains nothing.
- **FIRSTRUN-06** Only the PC's own page can press the button, as with the switch
  today (NETWORK-03). The switch stays in Settings → Share with another device, under its own
  name ("Let other devices on this network connect"), and turns it off again. On another device
  the card is not drawn.
- **FIRSTRUN-07** Where the service keeps the network on (the gaming PC,
  NETWORK-08), the button only shows the code: it turns nothing on and says nothing that is
  false about being able to turn it off (NETWORK-14).
- **FIRSTRUN-08** The code card says when a device has connected: "A device connected." It is
  told by the PC's count of open screens that are not on the PC itself (a second tab on the PC is
  not a device) rising while the code is up: the baseline is the first count told after the code
  came up and falls with the count, so a device leaving and another joining is seen, and once said
  the line stays until the card is closed or the network turned off. It stays open, with a **Done** button, because scanning only
  connects (it does not pair, so there is no core-made name yet) and any device on the network can
  load the unpaired page, which shows nothing of the game. It names no device: a name a device sent is never shown, and the paired name
  (PAIRING-13) is not given to a card that appears before pairing.
- **SETTINGS-790** Under the code's QR code, the card says "Then press Add a device for its code."
  with an **Add a device** button. The first code only opens the set-up page on the phone
  (FIRSTRUN-08: scanning connects, it does not pair), and a phone that has not been paired shows
  "Pair this device" there (PAIRING-72); the code that pairs it is the second one, from
  Add a device. The card is drawn only on the PC's own page once GameSlate has a primary device
  (before it, the first load claims, PAIRING-59, and the card waits), so the words are true
  wherever it is shown. The button does what Settings → Share with another device → Add a device
  does: it opens that page and makes the code there (the same `POST /api/pairing/add`, nothing new
  sent); over a game, it closes the card first. (the lead's order, #988, 2026-12-29) Proved by: a
  web test that finds the sentence and the button under the QR code and that the press calls
  the handler once, none without a handler, and one that the shell's handler opens Settings at
  Share and makes the code.
- **FIRSTRUN-09** On an iPhone or iPad the certificate steps still follow the scan
  (PAIRING-31), and the landing page says how many there are before the first one ("4 short
  steps").
- _FIRSTRUN-103 (not built: with PAIRING-141) The Connect card's QR code (FIRSTRUN-01, 07) is the
  landing page by the PC's address, as Add a device's is, with that address under it and "Doesn't
  open? Try" the `.local` name; where the PC has no home address it is the name, and nothing is
  said to try instead. (the maintainer, 2026-12-29)_

### Play: two questions, one after the other

- **FIRSTRUN-10** When a game is being read, its plugin can build maps and none
  are built, GameSlate asks: "Build the maps for <game>?", saying what it will read (the lines
  of FILES-06, the same words as the build's own question today), how long ("You can play meanwhile: each map shows as soon as it's built.", never a number: FIRSTRUN-26), and
  **Build maps** / **Not now**. It is drawn as the scrolling pop-up the share sheet uses (a dialog
  that holds the rest of the page inert and takes the focus), so its buttons are reached by scrolling
  on a short screen (`tools/ui-check-build-question.mjs`). The PC decides whether to ask and from
  where: `GET /api/plugins` carries, per game, the folder a build would use (MAP-88's rule, a folder
  that holds the game's files, never a partial one), whether the player said Not now, and how the
  last run of this asset code ended; the page only draws it. Nothing is asked where map building is
  turned off (that is the player's choice), where the plugin's files are already allowed (the PC
  builds by itself as the game starts, MAP-80), after a cancelled or failed build (MAP-81, over a
  restart too), while another pop-up is up (the read question, adding a guide), nor over Settings,
  Chat or a guide. No answer is taken in the first 600 ms after it appears or changes, and its
  buttons are new ones for another plugin, game or set of files. One
  press does three things in this order and stops at the first refusal, saying it: it
  records the plugin's file grants the screen showed (FILES-08), then turns the plugin's
  map-building switch on, then starts the build (`/api/jobs/start`). A refused grant ("This plugin
  changed", FILES-08) leaves the switch off and starts nothing; a refused switch starts nothing;
  a refused start leaves the grants and the switch as the player just set them and says why. A Not
  now the PC could not keep says so and can be closed for now.
  It adds no power: these are the calls the cog makes today, each refused as today if its own
  rules refuse (a blocked game, a paused one, a folder blocked: SETTINGS-73, 76, 113). Tests
  refuse each step in turn. _Not built: an earlier build of that plugin on this PC giving its
  own time; the time words are the fixed ones only, since the PC keeps no build time to tell
  (it would need a new field)._
- **FIRSTRUN-11** It comes after the read question's Allow (SETTINGS-107), never on
  top of it and never before it: while the read question is unanswered, or answered Not now or
  Never, or before the game's state has arrived, the build question is not shown. Where the launch
  option is the yes to reading, nothing precedes it.
- **FIRSTRUN-12** "Not now" is remembered for that game (its id and the
  plugin's id, in the PC's settings, `build-question.json`, nothing else, atomically written and
  capped; an answer for a game no loaded plugin offers is refused): the question is not asked again
  by itself, after a restart too, and the PC does not build that game by itself on launch either (a
  yes to another game of the plugin does not undo it). The empty Map then
  shows the build's own ask as today (MAP-82's "Allow and build", or a Build maps button where
  that has nothing to ask), and the game's permissions page (Settings → Permissions, SETTINGS-595) says "You chose Not now" with
  **Ask again**. Pressing Build maps on the Map forgets the Not now once the build started (a refusal
  keeps it); so does Allow and build on the Map, and Ask again. A cancelled or failed build leaves the
  Map its own words and button, and the question is not asked again by itself. A damaged
  record is read as no one said Not now (the question asks; a build still needs a press).
- **FIRSTRUN-13** Only a screen that may change plugins sees the buttons (the PC's
  page, a paired device, the primary: PAIRING-16, 17). Any other screen sees the same question
  as one line on the Map ("Answer on the PC or a paired device."), never a pop-up it cannot close.
  The refusal is the PC's: the three routes the press uses are the ones PAIRING-16 marks "paired";
  the record of Not now is read by every screen in `GET /api/plugins` (one place) and written by a
  paired device or the PC (`POST /api/build-question`).
- **FIRSTRUN-14** Never for a rebuild: maps that are only out of date keep today's
  line (MAP-80: only "none built" starts by itself, and an older build is never replaced without
  the player's own Rebuild). The question itself starts nothing without a press. What the yes
  leaves behind is said plainly, in the question: the files stay allowed and map building stays
  on, so by MAP-80 the PC may later start a build by itself for any of the plugin's games that has
  no maps (they were deleted, say), until the plugin asks for more (FILES-10) or the player turns map building off.
- **FIRSTRUN-15** If the game's files are not found, the empty Map says so, in the core's words
  and naming nothing the plugin wrote (#707), instead of a build that would find nothing, with a way
  to the game's own page in Settings (FILES-32, SETTINGS-596). It is a line on the page, never a pop-up that blocks
  the way to what it points at, and nothing is remembered for it. Folders that exist but are
  blocked or empty (the PC says "not found" by what a paired screen would be offered), and an
  unreadable list of folders (FILES-19), are not "not found": nothing is said for them. A folder
  waiting for its own yes (GAMEDIR-07: the one the running game was found in) is not "not found"
  either: the build question asks for it (FIRSTRUN-90).

### The running game's own folder, asked in the question (#741)

- **FIRSTRUN-90** Where the PC has found a folder for a game it is reading, which may be the
  program's own or the one the plugin's data variable names, and offers it to this
  screen (GAMEDIR-07, 40; a paired screen or the PC's page only, GAMEDIR-16), and no other folder
  builds, the build question (FIRSTRUN-10) is asked for that folder, under the same conditions as
  FIRSTRUN-10, 11, 12 and 14 and in the same pop-up, with the same buttons and words. It names the
  folder as the PC names it to a screen that may be told (`~/…`, else its last part, GAMEDIR-07),
  in GAMEDIR-31's words, "Found a folder for <game>: <folder>" (never "is running from": the
  folder may be the data variable's), and adds the line of the files the plugin reads there, built by the PC from the manifest's
  declaration as an agreement adds it (FILES-06's words for that folder), so what is shown is
  what is allowed. It is asked even where the plugin's files are already allowed, since the PC
  builds by itself only from folders it already offers (MAP-80). A folder the manifest already
  offers is asked about as FIRSTRUN-10 says, never twice.
- **FIRSTRUN-91** One press of **Build maps** for it does, in this order, stopping at the first
  refusal and saying it: the player's yes to that folder (the one POST of GAMEDIR-08, naming the
  offer's id the PC listed, never a path); then the plugin's file grants the screen showed
  (FILES-08: the folder's line is what its agreement adds, so the grants are the manifest's as
  before), the map-building switch, and the build, from the name the PC gives the folder when
  asked again after the yes (`/api/jobs/start`, FILES-09; none offered now means nothing starts and
  the question says so). Nothing is read by the first step (GAMEDIR-07). A refusal after the first
  leaves the folder agreed, as "Use this folder" would. The Map's own Build maps (FIRSTRUN-12)
  asks with the folder's line before it does any of this. Each yes changes what the PC lists (the
  folder is agreed, the files are allowed), so the question pressed stays up, busy, until the press
  settles, and after a refusal at any step it stays with the PC's reason and live buttons, drawn
  from what the PC offers then (FIRSTRUN-97), until Close. The Map's own ask keeps the same way.
  (The lead's review of #915, 28 Dec: a refusal after the first step was lost.)
- **FIRSTRUN-97** A press sends exactly what the screen shows, never a newer fact: the offer id of
  the folder drawn and the lines of the files drawn right now. While a press goes, what is drawn
  is the question pressed. After a refusal what is drawn is what the PC offers now, with the
  reason still said and, in the pop-up, the buttons waiting out the quiet time of any new question
  (FIRSTRUN-10), so when the PC's list changed under the screen ("that folder is no longer the one
  offered", "This plugin changed: look at its files again") the new folder or lines are shown first
  and the next press agrees to those, never to ones the player has not seen. A PC that refuses a
  second yes to a folder it already holds is met by a retry that does not send it again. The
  Map's own ask draws and sends the same way. (The lead's round 2 review of #915, 28 Dec.)
- **FIRSTRUN-98** After a refused press the buttons work on what the PC offers now: a retry after
  a refused start, when the folder and the files are agreed by then, builds without sending the
  folder's yes again (the PC refuses a second one, and its reason would hide the real one); and one
  press of Close puts the question away, whatever the PC offered when it was refused. (The lead's
  round 2 review of #915, 28 Dec.)
- **FIRSTRUN-99** A refusal belongs to its moment: it is said only under the game it was said of,
  and is let go once the question it was said under is gone (the game closed, or another screen
  started the build), so it is not said again under a later question, in the pop-up and on the Map.
  (The lead's round 2 review of #915, 28 Dec.)
- **FIRSTRUN-92** No new route, no path and no text a plugin wrote: the question's folder is the
  `found` of `GET /api/plugins` as today, with its lines in the core's words. To a screen that is
  not paired the answer carries no `found` (GAMEDIR-16), so no folder or line for it leaves the PC
  for that screen; the whole-answer test (GAMEDIR-44's style) covers the new field.
- **FIRSTRUN-93** The question draws in full the lines of the folders that are on this PC, and the
  running game's own. The lines of folders the PC marks as not there (FIRSTRUN-95) are not dropped,
  because FILES-09 asks for all of them to be allowed: they sit under one closed line, "N more
  folders it looks in, none found on this PC; allowed too if they appear later", that opens to the
  same lines, so what the yes covers is still all on the screen. A line of every file is never put
  under it. A PC that does not say which are missing leaves every line open.
- **FIRSTRUN-95** The PC says which folders of the plugin's lines are not on it (`notHere`, with
  `files` in `GET /api/plugins`, no path beyond the lines already sent), over all the plugin's
  games, not only the one asked about: a folder is there when it exists, empty or not, or is
  agreed. It leaves `notHere` out while it cannot say where it looks (FILES-19), which is not
  "none are missing", and to a screen that is not paired (FIRSTRUN-92), to which it would tell
  which of the plugin's folders exist on the PC. So "none found on this PC" is never said of a folder another of the plugin's
  games has, or of one that is there but holds nothing. (The lead's review of #915, 28 Dec.)
- **FIRSTRUN-94** With the folders that are not on this PC under the closed line (FIRSTRUN-93),
  a plugin that names eleven folders draws only the lines of the ones that are there open, so the
  buttons are in view without scrolling in a 1366 by 680 window; the dialog still scrolls inside
  itself when the folders that are there are many (FIRSTRUN-10). A unit test holds what is drawn
  open. _Not built: the run in a 1366 by 680 window in `tools/ui-check-build-question.mjs`, which
  needs a browser (the lead's, on a machine with one)._
- **FIRSTRUN-96** Whenever the file lines are on the screen, **Build maps** sends the yes to them
  with the game's id, even where the list says the files are allowed: Remove permissions leaves
  them allowed and the PC asks again for that game only (SETTINGS-415), which the list does not
  say, so skipping the yes made every start be refused. Where the lines are not on the screen
  nothing is agreed to. (The lead's review of #915, 28 Dec.)

- **FIRSTRUN-100** When the PC found a folder for the game and refuses to read it (the game's page
  in Settings says why in a grey line: "that's your own files", for the Desktop, say), the empty Map
  does not say the files weren't found: it says once, in a sentence of its own, that GameSlate
  found a folder (or folders) for the game and won't read it, then the PC's reason for each
  folder as its own sentence (capitalised, one full stop, whether the PC's words begin "asks to
  read ~/x: ..." or end in a stop), then the way to the game's page. Only a game with no folder
  at all, found or refused, says "couldn't find this game's files" (FIRSTRUN-15). (#1000, the
  Desktop game on a Windows laptop, 29 Dec; the sentences, the lead's order after review of #1023.)

- **FIRSTRUN-101** The spoiler question's **Continue** takes no tap for the quiet time of the
  read and build questions (FIRSTRUN-10, FIRSTRUN-16: 600 ms from the question's appearing, and
  again for another game's question), shown as the other questions' buttons show it: a second
  tap of "Not now" on the question before it cannot land on Continue and answer a question
  nobody read. The level rows take taps at once; only Continue waits. _(#795, 1; the lead's
  review of #791)_
- **FIRSTRUN-102** The first device's page, between the PC's first answer ("not paired, no primary
  device") and the answer to its own claim, is not yet told who it is: the spoiler question is not
  drawn in that window, so a page that is about to be the primary device (and so asked to build,
  FIRSTRUN-10) never shows the spoiler question before the build question. The claim's answer is
  what the page then shows; a claim that is refused is followed by a new read, as before
  (PAIRING-59). _(#795, 2)_

### The two pop-ups, one after the other

- **FIRSTRUN-16** The read question (SETTINGS-107) of a game's first run is a pop-up, in place
  of the banner's link into Settings: on whatever page is open, for a screen that may change
  settings, over the whole app with the rest held inert and the focus in it (the build question's
  dialog, FIRSTRUN-10). It says the question's own words (SETTINGS-116) under the pop-up's
  heading, "Read <game>?", set as the build question's heading is, then the program, file and build lines of SETTINGS-110) and has **Allow**, **Not now** and
  **Never**, each a finger's size (44 px) and reached by scrolling on a short screen; Allow is the
  main button. An answer is the same call as in Settings (SETTINGS-107's first answer wins, and
  the pop-up closes on every other screen). No answer is taken in the first 600 ms after it
  appears or after anything it shows changes (SETTINGS-176). What an answer names is what was
  shown: the PC gives each question a random id, and a new one when what it asks changes (the
  plugin, its version, the program, the file, the build, a warning), so an id from before a restart
  or from another game names nothing ("that question was already answered"). A screen whose link
  dropped forgets the question: the PC does not say that one was answered meanwhile, so a question
  answered on the PC is not drawn again when the link returns. A refused answer says why in the pop-up and the question stays,
  with a **Close** that puts it away until what it shows changes: the banner's line and link are
  then the way on (FIRSTRUN-18).
- **FIRSTRUN-17** Never two at once, and the order is fixed: read, then build, then the spoiler
  question (SPOILERS-03), none between the other two. With a first-time read question and the build
  question both due, only the read question is up; the build question follows its Allow
  (FIRSTRUN-11), alone; the spoiler question comes after both, once the PC has said there is no
  build question or it is answered. The game's own pages still wait for the spoiler answer
  (SPOILERS-03), so nothing of the game is drawn behind any of the three. The two pop-ups wait for
  adding a guide and for Settings, Chat or a guide as the page (Settings has the question first on
  Plugins, in view, SETTINGS-174), never for the spoiler question. The build question names only
  the game's title, the plugin's file lines and fixed words: nothing the spoiler level would keep
  back. The tray's Connect card waits while any of them is up (SHELL-22).
- **FIRSTRUN-18** The banner's line and link ("Not read: <game> waits for your answer ...",
  SETTINGS-115) are for where the pop-up is not drawn: a screen that may not change settings, which
  sees the same question as that line and its link to the question without buttons (SETTINGS-107),
  and a page the pop-up waits on (FIRSTRUN-17). Where the pop-up is up the line is not also drawn
  for that question. An update's question (a plugin that wants more, SETTINGS-112), a paused
  game and a blocked one are not first-time questions: they keep the banner and the toast.
- **FIRSTRUN-19** A screen that may not answer gets one line on the Map for the build question
  (FIRSTRUN-13) and the read question's banner line (FIRSTRUN-18): never a pop-up it cannot close.
- **FIRSTRUN-20** The spoiler question (SPOILERS-03) waits on the same pages as the other two:
  while Settings, Chat or a guide is the page, or a guide is being added, it is not drawn, so the
  order (FIRSTRUN-17) is the same wherever the player is when the game starts. Back on the game's
  page the read question (if due), then the build question, then it come in turn. Chat is drawn
  while it waits, as Settings and a guide are: a page with something on it, never a tab bar over
  nothing (the game's other pages stay empty until it is answered, SPOILERS-03). A question put
  away with Close (FIRSTRUN-12) is not up, for the shell as for the player: the spoiler question
  is then asked.
- **FIRSTRUN-21** It is decided in one render, not corrected after the paint: the spoiler question
  is not drawn, not for a frame, while the PC has not yet said who this page is (the screen's own
  rights, PAIRING-17) nor, for a page that may answer, whether it asks to build (FIRSTRUN-10): a
  page that may answer is told "said" in the same commit that draws the build question, so no render
  has the build question said and not asked. "Said" is an answer received for this game after it
  was wanted: a failed request is not an answer, nor is the list kept from the game before. The wait is bounded: after 4 seconds of not being told
  (a PC that never answers) the spoiler question is asked all the same, since the game's pages
  stay held until it is answered (SPOILERS-03) and a blank page is never the outcome. The 4
  seconds count only while the Map is in front (Settings, Chat, a guide or the add-a-guide pop-up
  do not use them up). A later build
  question puts it away again, never beside it.
- **FIRSTRUN-22** After the read question's Allow, until the first data of the game arrives, or
  30 seconds, the page says "Waiting for <game>…" (the game's name as text; two games "A and B",
  more "A, B and 2 more") in place of "No game streaming" and the next steps, which would tell a
  player who just pressed Allow to start the game they started. After 30 seconds with no data (a
  plugin that fails, a build it can't read) the page says what it did before: no game streams, and
  what to start; and while a game the PC can't read is running, or its reading has stopped, that
  line says so, not this one. The PC says it: the first-time state names, as `reading`, each game it has allowed and is
  reading (nothing for Not now or Never, and nothing while it still asks); the line goes when the
  game streams, and with the link (a dropped link forgets it, FIRSTRUN-16). So that a screen can
  draw it, the PC sends every paired screen the first-time state while such a game is read, and
  once more when it stops: one message when the game is allowed, none while nothing changes, one
  at each refresh of the PC's files.
- **FIRSTRUN-23** While a game has not been asked about (the spoiler question, SPOILERS-03, is not
  answered), every consumer of the scope (Chat's suggestions, what the AI is told, the Map's pins,
  Missions) holds to what the player has found, as the level "Only what I've found" does, whatever
  the device's starting level: an open objective's name is in none of them. Once the question is answered, the player's level applies as before. Settings and
  the pop-up still show the level they would pre-select (the device's starting level).
- **FIRSTRUN-24** `gameslate run -- <command>` that cannot start the command says why in a player's
  words, once, and ends with the shell's code, never "Unhandled 'error' event" and a stack: a command
  not found is "Couldn't find <command>." with, for a bare name, "If it's in this folder, type
  ./<command>" (127); one that is not allowed to run says so and how to allow it, `chmod +x`
  (126); anything else "Couldn't start <command>: <why>" (126). Its output carries none of the
  core's "wasn't tested with core" notes for plugins (they stay in the daemon's log). _(#867, 1; the
  maintainer's first-run, 2026-12-27)_
- **FIRSTRUN-25** The Map's words for a game whose maps are not built point only at a button that is
  on that page: "press "Build maps" below." where the Map's own button, or MAP-82's "Allow and build" ask, is drawn (after "Not now",
  FIRSTRUN-12); nothing about a button where there is none; on a screen that may not change plugins
  only "Answer on the PC or a paired device.". Never "open the cog and press Build maps". _(#867, 2)_
- **FIRSTRUN-26** The build question says, in one sentence and no number of minutes, "You can play
  meanwhile: each map shows as soon as it's built." In its list of folders the one the game was
  found in is on top (a subfolder of a listed folder counts, a trailing slash does not matter).
  _(#867, 3)_
- **FIRSTRUN-27** With a game running that is not being read (the player chose Never, or it is
  blocked, or unsupported, which the PC says as the line under the bar; or its plugin's read failed, REPORTS-25), the Map's page does not list the steps to start a
  game. _(#867, 4)_
- **FIRSTRUN-30** A folder that isn't there holds no subfolders, so a `*` folder part reaches
  nothing in it and the search for a disc or a game's files says nothing about it: only another
  error (a permission, a file where a folder should be read as a folder) is a folder it couldn't
  read. On a home folder with none of the folders the plugins look in, no plugin's patterns make
  the disc search say "couldn't read" (#870).
- **FIRSTRUN-31** While no Windows program is listed, the first-time steps say what works there:
  "Start a PlayStation game in RetroArch or DuckStation. The first time, GameSlate asks to read
  it." instead of asking to start a game through GameSlate. When programs are listed the wording
  of FIRSTRUN-01's steps takes over (#870).
- **FIRSTRUN-32** On Windows, a plugin that has no game read inside an emulator and no program in
  the core's list of Windows programs says "Not read on Windows yet." on each of its games'
  permissions pages (Settings → Permissions), in place of "Follow the game live" and its on-state. The PC says it per plugin (`readsOnWindows` in
  `GET /api/plugins`); the page never decides it from the plugin's id (#870).
- **FIRSTRUN-33** On Windows the game's page, where it says no folder was found, doesn't offer `gameslate extract-assets …`, a command that install doesn't have (#870).

## Questions for the lead, answered (the lead's review of 204d06a1, #728)

1. **The network's default:** stays off until pressed, the recorded decision. The maintainer was
   told the button route is taken and has not asked for on-by-default.
2. **Linux:** the installer writes no menu entry, so `gameslate connect` is all of FIRSTRUN-05.
3. **How the tray and the command ask:** the tray is a call inside the daemon, as Factory reset;
   `gameslate connect` is the loopback route with NETWORK-03's checks, as `gameslate pairing
   reset` asks today (FIRSTRUN-04, 05).
4. **A fragment that asks for the card:** none. The daemon remembers the PC just asked and tells
   only a page on this computer, once, for a minute (FIRSTRUN-04).
5. **"About how long":** no number the first time and none from a plugin: "You can play meanwhile: each map shows as soon as it's built." (FIRSTRUN-26; it was
   "This can take from a few minutes to about an hour" until #867); with an earlier build on this PC,
   its own time (FIRSTRUN-10).
6. **MAP-82's own ask:** both exist, as one component on two occasions.
7. **GAMEDIR:** separate, as GAMEDIR-07 has it.
8. **Who closes the card:** neither: it says "A device connected." and stays open with Done,
   naming a device only when it is paired (FIRSTRUN-08).

Still open for the maintainer: only whether the first-run flow should ever connect other devices
without a press (the recorded decision says no).
