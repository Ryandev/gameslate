# Who can connect: this computer, or the network too

GameSlate answers only the computer it runs on until the player lets other devices connect, with
a switch in Settings → Share with another device.

## Decided (the maintainer, 2026-12-18)

- **Default: GameSlate answers only this computer** (localhost), on every system. Nothing on the
  network can reach it, so Windows shows no firewall prompt at install or at first run.
- **A Settings switch, "Let other devices on this network connect"**, makes GameSlate reachable
  on the network.
- **No system-specific network detection.** GameSlate doesn't read Windows' Private or Public
  network type, or anything like it on another system.
- **Once the switch is on, a note shows under it:** Windows may ask to allow "Node.js JavaScript
  Runtime": choose Allow; on public Wi-Fi anyone on that network could open GameSlate, so turn it
  off there. Plain words, and per system only where the system really differs (only Windows
  asks). Since GameSlate.exe (`windows.md`, WINDOWS-27, the same day) the prompt names
  GameSlate, and the note says so.

## Decided here (2026-12-18)

- **Who may flip it.** On only from the PC itself, judged by the connection's socket (its remote
  address is loopback), never by a header. Off from any device that can connect. While it's off
  only the PC can connect anyway; the route checks it all the same.
- **The gaming PC keeps it on by a daemon setting in its service unit**,
  `Environment=GAMESLATE_NETWORK_ACCESS=always` in `deploy/gameslate.service`, which both
  `yarn deploy:chimeraos` and `install-chimeraos.sh` copy. Chosen over a value the deploy writes
  into the settings: on ChimeraOS the PC's own browser is the TV's (GNOME Web, not yet checked
  under gamescope), so a phone that turned a saved setting off might find no way back on; with
  the unit's setting the switch can't be turned off there, and Settings says why. The release's
  `gameslate.service` is the same file, with those lines between `# gaming-pc-only` markers: the
  one-step Linux install (`linux-install.md`, LINUXINSTALL-26) writes it without them, so a
  desktop follows the switch (off until the player turns it on, and they can turn it off);
  `deploy-chimeraos` and `install-chimeraos.sh` copy it whole.
- **The PC's own browser opens `http://localhost:<port>/`**: the tray's Open GameSlate, a second
  launch (`gameslate open`) and the first start. It answers either way. Share's QR code on that
  page draws the PC's network link, which the PC gives. A tester whose browser had the page on
  the network address (the WINDOWS-13 of before) finds its page settings, AI key included, on
  that address, not on localhost: they're set again once.
- **Pairing (#17) is the switch's next step.** Since 2026-12-18 the network gets https and a
  landing page (`pairing.md`, PAIRING-01..05), and pairing: on, every device that can connect gets only the unpaired page, and only a device the PC paired
  sees or changes anything of the player's (PAIRING-69 to 71). The switch stays the outer gate (no listener on the network at all while
  off), and turning it on stays a PC-only act, as adding a device is (PAIRING-27).

## What leaves the PC (`security-design.md`)

| Field | Who controls it | Who receives it, how |
|---|---|---|
| GET `/api/network`: `lan`, `fixed` | the core (the switch, the service's setting) | any device that can connect, over the page's HTTP request |
| `link` (only while on) | the core: the PC's own network address (`getPrimaryLanIp`) or its `.local` name, and the port | the same; the PC's page draws it as the QR code and the Copy link text |
| `pcOs` (`windows` or `other`) | the core (`process.platform`) | the same |
| an error's text | the core's own words, or Node's listen error (`EADDRINUSE`, the address and port) | the device that asked |
| POST body `{ lan }` | the player | the PC, from GameSlate's own page only (`fromOwnPage`), to the PC's own names (`allowsHost`) |

Nothing a plugin controls is in either answer. A device that can connect already knows the PC's
address.

## Criteria (`packages/daemon/src/network/network-access.ts`, `listeners.ts`, `packages/web/src/panels/NetworkSwitch.tsx`)

- **NETWORK-01** Out of the box, on every system, GameSlate answers only this computer: its
  IPv4 and IPv6 loopback (`127.0.0.1`, `::1`). A connection to the PC's network address is
  refused, so Windows has nothing to ask about at install or first run.
- **NETWORK-02** Off, GameSlate listens on `127.0.0.1` and `::1` only; on, on every IPv4 address
  (`0.0.0.0`, as before the switch) and `::1`. A computer with IPv6 turned off listens on IPv4
  loopback alone, and says so.
- **NETWORK-03** Turning it on is taken only from GameSlate on this computer
  (`isThisComputer`), which takes all three: the socket's remote address is this computer's
  loopback (`127.0.0.0/8`, `::1`, or either as IPv4-mapped IPv6); the `Host` names loopback
  (`localhost`, `127.x.x.x`, `[::1]`, any port); and the request carries no proxy header
  (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, any other `X-Forwarded-*`, any `Tailscale-*`).
  A header never makes a request this computer's: from a network socket, a Host of `localhost`
  changes nothing. It is refused from another site's page (`fromOwnPage`), and a body other
  than `{ "lan": true | false }` is refused. Amended 2026-12-18 (#46): the socket alone let a
  proxy on the PC (`tailscale serve`), which connects from loopback, turn it on for every device
  behind it. Not covered, as it can't be: a forwarder on the PC that adds no proxy header (a raw
  TCP forward, `ssh -L`, an nginx `proxy_pass` that sets Host to the upstream) looks exactly like
  the PC to a tool sending no Origin; a browser behind one is still refused by `fromOwnPage`.
  Which connections are served while it's off (NETWORK-01) and which close when it's turned
  off (NETWORK-04) is still judged by the socket alone, before any header is read: a proxy on
  the PC that the Host allowlist (`allowsHost`) lets through is served while off, but can't turn
  it on.
- **NETWORK-04** _(Decided 2026-12-28, the maintainer, #929: turning it off is for a paired device or the PC, never an unpaired device; replaced by PAIRING-82 in [only-paired.md](only-paired.md) when built. What follows is the rule built.)_ Turning it off is taken from a paired device or the PC, never from an unpaired one. The answer goes
  first; then every connection from the network closes (the one that asked included) and new
  ones are refused, while this computer's stay. On a device other than the PC, Share says that
  turning it off disconnects that device too and that only the PC can turn it back on.
- **NETWORK-05** The switch is saved with GameSlate's other settings (`config.json`'s
  `lanAccess`, in the settings folder), and a GameSlate started with it saved on listens on the
  network.
- **NETWORK-06** A change takes effect at once, without a restart: only the listener on the
  changed address closes or opens; this computer's connections, the game readers and the
  launch wrappers carry on.
- **NETWORK-07** GameSlate answers mDNS (`gameslate-<pc>.local`) only while the switch is on: it
  starts answering when turned on and stops when turned off.
- **NETWORK-08** `GAMESLATE_NETWORK_ACCESS=always` (the gaming PC's service unit) keeps the
  switch on: GameSlate listens on the network from its start, and turning it off is refused.
  Any other value stops GameSlate's start, naming the value it takes.
- **NETWORK-09** Settings → Share with another device, on the PC with the switch off, offers the
  switch "Let other devices on this network connect" (a touch-sized row, off), its note, and no
  QR code or link; tapped, it turns on and the QR code and Copy link appear, with pairing's lines
  under them (`pairing.md`, since 2026-12-18): the link by address (PAIRING-36), Add a device and
  the Devices list on the PC's own page (PAIRING-11, 13), and what the connection protects
  (PAIRING-21); tapped again, they all go. On another device with the switch off (a page left open), no switch: Share says other
  devices can be let in only from GameSlate on the PC itself. A refusal or failure is said in
  the PC's own words, in the warning red, under the switch, which stays; so is a listener the
  PC should have and couldn't open (it says so at every `GET /api/network` until a change
  listens again), and turning off where the switch can't be saved still shuts the network out
  and says it will be on again at the next start.
- **NETWORK-10** While the switch is on, the QR code and Copy link carry the PC's network link
  as the PC gives it, never `localhost`, on a page opened on the PC itself (`localhost`, `127.x`,
  `[::1]`) and on another device alike. Since 2026-12-18 that link is the landing page on the
  PC's one https name (PAIRING-05, #17), where it used to be the network address, and another
  device used to share the address it had opened, which on https a new device can't open yet.
  "On the PC itself" is the PC's judgement of the asking request (`isThisComputer`, NETWORK-03:
  `here` in the answer), not the page's address.
- **NETWORK-11** The tray's Open GameSlate, a second launch (`gameslate open`) and the first
  start's page open `http://localhost:<port>/` in the PC's browser, which answers whether or not
  other devices may connect.
- **NETWORK-12** While other devices can't connect, GameSlate's start-up lines and `gameslate
  status` give this computer's link and say where the switch is, and no phone link.
- **NETWORK-13** The note under the switch, shown with the switch off and on: on Windows only,
  "Windows may ask whether to allow GameSlate on public and private networks. Choose Allow."; everywhere, "On public Wi-Fi (a café, a hotel, a train), anyone on that network could
  open GameSlate: turn this off there." It is light text on a dark plate.
- **NETWORK-14** Kept on by the PC (NETWORK-08), Share says: "Other devices on this network can
  connect: this PC keeps it that way, so a phone can't switch it off and lock itself out." It
  doesn't say the PC has no screen or browser of its own: the PC's own browser is the primary
  ("I think the primary device is the PC itself via the default browser", the maintainer,
  2026-12-18, `pairing.md`). It offers no switch, and shows the QR code with the same lines as
  the switch turned on (NETWORK-09). Devices are still added only from the PC's own page
  (PAIRING-10, 11: on the gaming PC, its browser on the TV, or `gameslate pairing` over SSH;
  decided 2026-12-18, `pairing.md`).
- **NETWORK-15** Nothing adds a firewall rule for the phone: not the installer, nor the zip's
  setup script, whose normal run only offers back an earlier setup's RetroArch changes; its
  `-Undo` still removes the phone rules an earlier setup added (WINDOWS-19). Windows asks
  itself when the switch is first turned on (NETWORK-13).
- **NETWORK-16** A one-shot query, asked from a port other than 5353, is answered straight back
  to that address and port as plain DNS (RFC 6762 §6.7): the query's ID, its question repeated,
  no cache-flush bit and a TTL of 10 s; a query from 5353 is answered to the group as before.
  Android's resolver asks this way and listens only on its own port, so without it no Android
  phone opened `gameslate-<pc>.local`. _(Found 2026-12-21, #17: a Pixel 7a on Android 17 asked
  from its own port and got no answer.)_
- **NETWORK-17** No route reads a request's body except through `readRequestBody`, which stops at
  a size the route names: a body over it is refused, and nothing in the daemon's sources reads
  `req` another way (its `data` or `readable` events, `for await`, `pipe`, `read`,
  `stream/consumers`). _(The maintainer approved #233, 2026-12-22.)_
- **NETWORK-18** A device that opens a connection and sends nothing, starts a TLS handshake and
  stalls, or sends its request headers too slowly or never, is cut off after 15 s (a check runs every 5 s, so the cut can come up to 5 s late), and one
  that sends a request's body too slowly after 60 s; the http and the https server both, so idle
  sockets can't hold the daemon open. All the figures come from one place
  (`network/request-limits.ts`), the servers are made only there, and ESLint refuses
  `createServer` and `new http.Server` anywhere else in the daemon. _(#233.)_
- **NETWORK-19** A frame over 1 MiB on the live socket closes it (1009) as it arrives, before any
  of it is parsed; one of exactly 1 MiB is taken. _(#233; the cap was set 2026-12-12 in the
  security audit, L3.)_
- **NETWORK-20** A screen may send 50 messages at once and 25 a second after that; the one past
  its budget closes its socket (1008) before it is parsed, and nothing it sent after is handled.
  A screen that taps now and then is never near it. _(#233.)_
- **NETWORK-21** The live socket is refused (503) to a device that already holds 20 sockets (counted by address and who it is, so a
  proxy on the PC that makes every device 127.0.0.1 doesn't use up the PC's own), to
  an unpaired device while unpaired devices hold 60, and to anyone while the daemon holds 100; a
  socket that closes frees its place at once. Who is unpaired is the pairing's answer (not an
  address), so with the unpaired 60 taken the PC's own page and a paired device still open. A
  refused screen is said in the daemon's log, at most once a minute, since the page shows it as
  "PC offline". _(#233.)_
- **NETWORK-22** A page that finds a gap in the daemon's patches asks for the whole state once, and
  asks again only after the whole state (or a new welcome) has come, however many patches were
  queued behind the gap. _(#233: 60 queued patches sent 60 asks, over a screen's burst of 50.)_
- **NETWORK-23** A page that wakes (`visibilitychange` and `online` together) while its socket is
  still connecting opens no second one. _(#233.)_
- **NETWORK-24** A screen whose socket has more than 4 MiB the daemon sent and it hasn't read is
  cut off, but only when it is still over that line 5 s after it was first seen over, unless
  progress restarts that grace (NETWORK-42) (a welcome
  is over it as it is sent, and drains); until then it is sent nothing, and once its queue is down
  to 64 KiB (NETWORK-26) it is welcomed again, so it isn't left out of date. A `resync` is not answered while its
  queue is over the line or while it is skipped (NETWORK-26). A trail from a screen has at most 200 waypoints, and the trail's and the
  spotlight's labels and ids are bounded as a state's are, so the budget of messages also bounds
  what the daemon queues. The bound is per screen: the daemon's most is that times the sockets it
  allows.
- **NETWORK-25** Every welcome carries the pins, so they are bounded in all, on write and when
  read from the file: at most 100 games, 1,500 custom notes and 8,000 done marks, and no more than
  1.5 MiB (notes) and 1.25 MiB (marks) of JSON, which a count can't bound (a control character is
  six characters in JSON). A pin may name only a game a loaded pack provides, or one that already
  holds pins. Unpaired devices may fill 60% of each of those limits (games, notes, marks and JSON length), so the PC's and the paired devices' notes
  always have room; a mark that isn't kept is answered to its screen with the marks that are, a note
  as NETWORK-31 says. A file over the bounds is cut to its newest games and entries, and the file as it was is kept beside it
  (`.over-cap`) and said in the log. A game no pack provides is not dropped first: the packs aren't
  loaded when the file is read, and a plugin missing today keeps its notes. _(#233.)_
- **NETWORK-26** A screen that was skipped while over the line is welcomed again only once its queue
  is down to 64 KiB, not at once when it is under the line: a welcome that puts a slow screen back
  over the line would start it again. Until then it is sent nothing: a `resync` and the pins a
  refused note or mark is answered with are not sent either, as the welcome to come carries them
  (the first-time read prompt's one small message stays). Its 5 s grace (NETWORK-24)
  runs on from when it was first over, unless progress restarts it (NETWORK-42), so a screen that
  never drains that far is still cut off.
  _(#299: 0.9 MB of pins at 12 Mbit/s looped.)_
- **NETWORK-27** A note written or replaced is its game's newest, as a mark is, so a file read over
  the bounds cuts the oldest games and never the one just written in. _(#299.)_
- **NETWORK-28** When a file is cut to the bounds (NETWORK-25) and a copy `.over-cap` is already
  there, a different file is kept as `.over-cap.1`, `.2`, ... (at most 20 copies, then the log says
  it was not kept), and one the same as a copy is not kept twice, so the log's "kept" is true. _(#299.)_
- **NETWORK-29** A pins file (`completed-pins.json`, `custom-pins.json`) that is there but can't be
  parsed or fails its schema is not read as empty and then written over: it is first kept beside
  itself as `.unreadable` (a different file as `.unreadable.1`, `.2`, ... as for the guides, and
  one the same as a copy not twice), and the log says so. With 20 copies kept already the start
  fails, naming the file. A first run, with no file, keeps nothing. _(#464: after a power cut the
  next save would have lost every note.)_
- **NETWORK-30** A done mark that isn't kept is answered with the marks that are, as a refused note
  is answered with the notes, except to a skipped screen (NETWORK-26). _(#464.)_
- **NETWORK-31** A new note the daemon doesn't keep (NETWORK-25) is answered to its screen with a
  small `ui:pinRefused { gameId, pinId, savedAt }`, and the page drops only that note from what it
  shows, not with the whole note list (about 1 MB at the bounds). `savedAt` is the stamp the page
  put on that save of the note (it is a field of the note, later on every save); the page drops the note only if it is still the note's latest
  save, so a note saved again before the answer arrives (and perhaps kept) is not dropped. A page
  that sends no stamp (one from before this) is answered with the list, as it rejects an unknown
  message type. A refused edit of a note the daemon already holds is answered with the list, as the
  screen shows the edit and must get the kept note back; a refused done mark is too. The page
  drops nothing for a note it doesn't hold, and a skipped screen is answered nothing (NETWORK-26).
  _(#377: 36 ms and 0.94 MB per refusal.)_
- **NETWORK-32** When the page drops a note the daemon refused (NETWORK-31), it says so on the
  screen with a toast, "That note wasn't kept", so the note doesn't vanish unexplained. The
  refusal always drops that save, even before the page has rendered it; the toast is said only
  when the page was showing the note as that save: a refusal of a note saved again since, or not
  held, says nothing. _(#508; wording proposed, the maintainer to confirm.)_
- **NETWORK-40** A pins file the write bound (NETWORK-25) accepted, even at its JSON limit, is read
  back whole at the next start: the cut when reading counts the JSON length exactly as it is
  written (braces, commas and all), not a few characters more. A game whose list is empty holds nothing: the cut drops it without
  keeping a copy. _(#464: a file at the limit lost its oldest note; #510.)_
- **NETWORK-41** A game's list over the per-game limit (500 notes, 2,500 marks) is cut by the same
  cut as the other bounds, not by the file's schema first, so the file as it was is kept beside it
  (`.over-cap`, NETWORK-28) and said in the log. _(#464.)_
- **NETWORK-42** A screen over the line (NETWORK-24) whose queue has drained by at least 64 KiB since
  the last check, checks being at least 1 s apart, starts its 5 s grace again, so a phone reading steadily is not cut
  and does not reconnect; one that drains less than that is cut at the grace as before. _(#464: draining 4 MiB to
  64 KiB in 5 s needs about 6.6 Mbit/s; a phone reading at 5 Mbit/s was cut.)_
- **NETWORK-43** The grace restarting (NETWORK-42) has an overall limit: a screen still over the line
  (NETWORK-24) or skipped (NETWORK-26) 30 s after it was first seen over is cut off however much it has
  drained, so a screen that trickles forever does not hold its queue. _(#464.)_

**Decided (the maintainer, #233, closed here):** the ticket's "pairing codes" bullet is already
decided: PAIRING-26 gives a code 128 bits and slows wrong tries per address, so the ticket's
"six-digit code" is stale and nothing is built for it in this change.

## Proof on the laptop (Windows 11, 2026-12-18)

The tester's zip of this change (`yarn package:windows`), unpacked in a new folder under the
user profile and started with its own home folder and port, with no firewall rule for its Node:

- Started: no firewall prompt; it listened on `127.0.0.1` and `::1` only, and its start-up lines
  gave this computer's link and where the switch is (NETWORK-01, 12).
- `POST /api/network {"lan":true}` from `127.0.0.1`, as the page sends it: answered on, with
  the PC's network link; it listened on `0.0.0.0` and `::1` at once, no restart (NETWORK-02, 03).
  Windows' firewall prompt ("Do you want to allow public and private networks to access this
  app?") opened two seconds later: the prompt moves from install to this moment, as the note
  under the switch says (NETWORK-13).
- `POST {"lan":false}`: back to `127.0.0.1` and `::1` only (NETWORK-04).

## The Share page's words (the maintainer, 2026-12-29)

- _NETWORK-44 (not built: with SETTINGS-843) What Share says beside the switch is one line, by
  what is true now. On: "Turn this off on public Wi-Fi." and the i. Off, on the PC: "Turn this on
  to use GameSlate on a phone or tablet.", and on Windows that Windows may ask, and to choose
  Allow; no Add a device and no devices. Off, on another device: that only the PC can turn it on,
  and no switch. Kept on by the PC (NETWORK-08): "This PC keeps sharing on, so other devices can
  always connect." and the i, and no switch. That turning it off disconnects the device in hand,
  and what Windows asks, are also in Help (SETTINGS-846). Replaces the note of NETWORK-13 and the
  sentence of NETWORK-14 on this page. Proved by: page tests, one a state._
