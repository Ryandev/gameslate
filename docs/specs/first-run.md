# The first run: one button to connect a phone, two questions to play (#727)

The website's last page says "1 Install, 2 Scan, 3 Play" (#428). The maintainer: "3 steps sells it
as really easy, reading our instructions is not. I want scan simplified", and for step 3, "can we
get the game to present both popups for allow + build? (2 separate popups is fine)". Part of #308,
beside #707 (what goes wrong). **Spec first, nothing built**: both parts change what a press
covers, so the security lens reads this before any code (`.claude/rules/security-design.md`).

**Not decided here, kept as it is:** the network's default stays off until turned on (the
maintainer, 2026-12-18, `network-access.md`). This spec is written for a press. Whether other
devices may connect from the start is the maintainer's, see "Open questions for the lead".

Every criterion below is a promise not yet built, so it is in italics and the trace asks no test
of it (`README.md`, "A promise not built yet"); building one makes it bold, with its test, in the
same change.

## What goes out, what changes (`security-design.md`)

| Field or change | Who controls it | Who receives it, how |
|---|---|---|
| The network switch turning on (`lanAccess`, then a listener on `0.0.0.0`) | the player, by pressing the PC's own button or the tray's entry | every device on the network can then reach GameSlate's page (http landing page, https app); the PC's own page and the tray are the only callers |
| The code card: the PC's network link and QR code (`link`, from `GET /api/network`) | the core (the PC's address or `.local` name, and the port) | any device that can connect already knows the address; the PC's page draws it |
| The tray's "Connect a phone or tablet" | the player, a click on the PC's own tray | the daemon, from the tray process on the same PC; then the PC's browser opens `http://localhost:<port>/` |
| The page address's fragment that asks for the card (`#connect`) | anyone who can write a link | the PC's own page, which only **shows** the card for it: it changes nothing (FIRSTRUN-04) |
| The build question's words: the game's name, the plugin's name, the file lines | the game and plugin names are the plugin's manifest text (shown as text, SETTINGS-30); the file lines are the core's own words built from the declaration (FILES-06) | the player, on the PC's page or a paired device's |
| The build question's "about how long" | the core (see FIRSTRUN-10 and the open question): never free text from the plugin | the player, on the same screen |
| One press of **Build maps**: the plugin's map-building switch, the plugin's file grants (FILES-08) and the start of the build, in that order | the player, on a screen that may change plugins (the PC's page, a paired device, the primary: PAIRING-16) | the PC, over the three routes that exist already (`/api/plugins/feature`, `/api/plugins/files`, `/api/jobs/start`), each judged as it is today |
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
  plugin and that build of the plugin's asset code, once. It never covers a rebuild (FIRSTRUN-14),
  a folder the lines did not show, another plugin, or an update that asks for more (FILES-10).
  A plugin cannot change what it covers after the press: the grants recorded are the ones the
  screen showed (FILES-08).
- **A plugin that fails to be asked again**: "Not now" is remembered by the core for the game, so
  a plugin cannot make the question come back by crashing or by changing its text.

## What it does to the criteria already written

| Criterion | What this spec says of it |
|---|---|
| NETWORK-03, 04 (who may flip it) | Unchanged and relied on: the new button and the tray are two more ways for the PC to ask; the PC-only judgement stays the only gate. Turning off stays open to any device (NETWORK-04) and stays in Settings. |
| NETWORK-09 (the switch in Settings → Share) | Stays, under its own name, and turns it off again (FIRSTRUN-06). The button is a second way in, not a replacement. |
| NETWORK-11, 12 (the PC's browser opens localhost; status lines) | The tray entry and the install open the same localhost page, so NETWORK-11 holds for them. NETWORK-12's lines are unchanged. |
| NETWORK-13 (the note under the switch) | Said once more in the card, in one line (FIRSTRUN-01); the note under the switch is unchanged. |
| PAIRING-16 (who may use which route) | No level changes. `POST /api/network` stays "anyone" for off, the PC for on; the three build routes stay "paired". |
| PAIRING-31 (the iPhone steps) | Unchanged; the number of steps is said before the first (FIRSTRUN-09). |
| PAIRING-59, TRAY-07 (the first load makes the primary; the first start opens the page) | Unchanged: the page the install opens is still the first load. |
| TRAY-03 (the menu's items and order) | Gains one item (FIRSTRUN-03), after Open GameSlate. |
| INSTALLER-04, 05; LINUXINSTALL-26 and its `install-open` (#194) | The install already opens the PC's page; this says the page it opens shows the Connect button (FIRSTRUN-02). LINUXINSTALL-26 (the install never opens the network) holds: the install opens nothing to the network, the player's press does. |
| SETTINGS-107, 108 (the read question: Allow, Not now, Never) | The read question stays first and unchanged (FIRSTRUN-11). Its "Not now" is forgotten at a restart (SETTINGS-108); the build question's "Not now" is remembered per game (FIRSTRUN-12): two different answers to two different questions, said so on each. |
| MAP-80..82, 84 (a build by itself; the Map's "Allow and build"; no route starts a build by itself) | MAP-84 holds: the question is a prompt for a press, never a build started by asking. Where this question applies (FIRSTRUN-10) it is shown in place of MAP-82's ask; MAP-82's ask stays for a plugin whose update asks for more (FILES-10), and its "Cancel" (hidden until the Map is opened again) is not "Not now". See the open questions. |
| FILES-06, 08, 09 | Reused as they are: the lines are FILES-06's words, the press records FILES-08's grants, and the daemon still refuses a build while a grant is not accepted (FILES-09). |
| GAMEDIR-07, 08 (a running game's own folder, "Use this folder") | Unchanged. A folder offered by GAMEDIR is still shown and agreed on its own; this question lists only the files of the folders the manifest names, and says where a game's files are not found (FIRSTRUN-15). |

### What must change when it is built (the sweep)

Tests and text to find and change in the same change as each criterion: the Settings → Share
tests that assume the switch is the only way on (NETWORK-09's); the tray menu's items and order
test (TRAY-03); the installer's and `install-open`'s expectation of which page opens
(INSTALLER-04, 05, PAIRING-52); the website's last page and the README's step lines (SITE-, README-)
once it is true; the Map's "Allow and build" tests (MAP-82) for a plugin that has never been
allowed; the offline checks that open Settings to turn the network on (`tools/ui-check-*.mjs`
that use `openSettingsPage(page, 'share')`); and the `settings.md` and `map.md` criteria that say
"Build maps then Allow" as the only route (MAP-45's wording, the cog's button).

## The order

The player sees things in this order, and the spec holds it: the install opens the PC's page; the
PC's page shows **Connect a phone or tablet**; when a game starts, the read question comes first
(SETTINGS-107: Allow, Not now, Never); the build question comes only after the read question's
Allow, never over it and never before it (FIRSTRUN-11). On Linux, where the launch option is the
player's yes to reading, the build question is the only one.

## Criteria

### Scan: one button

- _FIRSTRUN-01 (not built: #727, spec first) The PC's own page has a **Connect a phone or tablet**
  button where a first-time player sees it: the page the install opens, and the empty Map while no
  other device has ever connected. One press lets other devices connect (the switch of
  NETWORK-03) and shows the code (the QR code and link of NETWORK-10). The card says, in one
  line: "Devices on your network can now see your game. Turn this off in Settings."_
- _FIRSTRUN-02 (not built: #727) The install ends by opening that page on the PC, on Windows
  (the installer's Finish) and on Linux with a desktop (`install-open`, #194), since the website
  says "GameSlate opens on your PC when it's installed". It opens the page and nothing more: no
  token or secret in the address, and the network stays off (LINUXINSTALL-26)._
- _FIRSTRUN-03 (not built: #727) The tray menu has **Connect a phone or tablet** (after Open
  GameSlate, TRAY-03). It opens GameSlate's own page on the PC with the code showing, so the way in
  is still there after the first day. The same words in the page's button and the tray, and
  never close to "Add a device" (pairing). Windows only, as the tray is._
- _FIRSTRUN-04 (not built: #727) Choosing it in the tray is the player's yes: the tray turns the
  network on itself, then the PC's browser opens the page with the code showing. **The address
  alone never turns the network on**: the page opened by hand, or from a link on any website, with
  or without the fragment that asks for the card, shows the card with its button and changes
  nothing. A test opens the page at every address shape (`/`, `/#connect`, `/?connect=1`, a link
  from another origin) and finds the network still off._
- _FIRSTRUN-05 (not built: #727) On Linux with a desktop the same entry goes on GameSlate's menu
  entry as a desktop action, if the installer writes a menu entry; otherwise `gameslate connect`
  does what the tray's entry does (turns it on from the PC's own command, opens the same page).
  Either way the act is the PC's own and no network request makes it (see the open questions)._
- _FIRSTRUN-06 (not built: #727) Only the PC's own page can press the button, as with the switch
  today (NETWORK-03). The switch stays in Settings → Share with another device, under its own
  name ("Let other devices on this network connect"), and turns it off again. On another device
  the card has no button and says the PC does it._
- _FIRSTRUN-07 (not built: #727) Where the service keeps the network on (the gaming PC,
  NETWORK-08), the button only shows the code: it turns nothing on and says nothing that is
  false about being able to turn it off (NETWORK-14)._
- _FIRSTRUN-08 (not built: #727) The code card closes by itself when a device connects, and says
  it worked ("Connected: <device name>", the core-made name PAIRING-13 uses, never text the
  device sent)._
- _FIRSTRUN-09 (not built: #727) On an iPhone or iPad the certificate steps still follow the scan
  (PAIRING-31), and the landing page says how many there are before the first one ("4 short
  steps")._

### Play: two questions, one after the other

- _FIRSTRUN-10 (not built: #727) When a game is being read, its plugin can build maps and none
  are built, GameSlate asks: "Build the maps for <game>?", saying what it will read (the lines
  of FILES-06, the same words as the build's own question today), about how long, and **Build
  maps** / **Not now**. One press covers the plugin's map-building switch, the Allow of its file
  grants (FILES-08) and the start of the build, for exactly the files the lines list, for that
  game, that plugin and that build of its asset code. It adds no power: it is the three calls the
  cog makes today, in that order, each refused as today if its own rules refuse (a blocked game,
  a paused one, a folder blocked: SETTINGS-73, 76, 113). The estimate is the core's: from builds
  this PC has already made of the same plugin, else not said; never free text from a plugin._
- _FIRSTRUN-11 (not built: #727) It comes after the read question's Allow (SETTINGS-107), never on
  top of it and never before it: while the read question is unanswered, or answered Not now or
  Never, the build question is not shown. On Linux, where the launch option is the yes to
  reading, it is the only question._
- _FIRSTRUN-12 (not built: #727) "Not now" is remembered for that game (its id and the
  plugin's id, in the PC's settings, nothing else): the empty Map keeps its own Build maps button
  (MAP-45, the cog) and the question is not asked again by itself, after a restart too. Pressing
  Build maps there asks the build's own question as today, and forgetting is by that press or
  Settings._
- _FIRSTRUN-13 (not built: #727) Only a screen that may change plugins sees the buttons (the PC's
  page, a paired device, the primary: PAIRING-16, 17). Any other screen sees the same question
  without buttons and "Answer on the PC or a paired device." The refusal is the PC's: the three
  routes the press uses are the ones PAIRING-16 marks "paired"._
- _FIRSTRUN-14 (not built: #727) Never for a rebuild: maps that are only out of date keep today's
  line (MAP-80: only "none built" starts, and an older build is never replaced without the
  player's own Rebuild). No build starts without a press, and no press is needed to be asked._
- _FIRSTRUN-15 (not built: #727) If the game's files are not found, the question says so, in the
  core's words and naming nothing the plugin wrote (#707), instead of offering a build that would
  find nothing; its "Not now" and the Map's button behave as in FIRSTRUN-12._

## Open questions for the lead

1. **The network's default.** This spec keeps off-until-pressed (the maintainer, 2026-12-18).
   Pairing guards changes, but an unpaired device may still look at everything (PAIRING-16), so on
   a shared network anyone could watch. Is the maintainer happy that the first-run flow always
   needs the press, or does he want it on from the start? Not changed here.
2. **Linux desktop action or `gameslate connect`** (FIRSTRUN-05). Does the Linux installer write a
   menu entry (a `.desktop` file) at all today? If not, the command is the whole of it.
3. **How the tray (and the command) turn it on.** The tray and `gameslate connect` are the PC's
   own processes. Which channel do they use to the daemon so that no network request can imitate
   them: the same one Factory reset uses (TRAY-13), or the loopback route with the PC-only checks
   of NETWORK-03? The latter is a request a local process can also send; a decision is wanted.
4. **A link that asks for the card** (`#connect`). Is it needed at all? Without it the tray opens
   `/` and the page shows the card by itself when the network was just turned on, which has no
   address to forge.
5. **"About how long"** (FIRSTRUN-10): no plugin or pack declares a time today and a first build
   has no past. Options: say nothing the first time; or a number in the plugin's manifest that the
   core bounds and prints as "about N minutes" (a plugin choosing the number is a lie it could
   tell, so a bound and a word like "up to" is needed). Which?
6. **MAP-82's own ask.** Is its "Allow and build" replaced by FIRSTRUN-10 wherever the plugin has
   never been allowed, or do both exist (this one first-run, MAP-82's for an update that asks for
   more)? The spec above says the latter.
7. **GAMEDIR** (a running game's own folder): when the only place the files are is the folder
   GAMEDIR offers, should FIRSTRUN-10 show that offer inside the same question, or stay a separate
   one as GAMEDIR-07 has it?
8. **Whether the card should close on any device that connects** (FIRSTRUN-08) or only on a
   paired one, since an unpaired device that just loads the page has not yet "set up".
