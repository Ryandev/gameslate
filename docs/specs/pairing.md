# Pairing: https, and the devices that may change the PC

Once other devices may connect (`network-access.md`), Mabel talks to them over https. The
PC makes its own certificate authority, Mabel's certificate, and a server certificate it
signs; each device installs and trusts Mabel's certificate from the http landing page (an
iPhone or iPad must; elsewhere it's offered). A device that is not paired gets the unpaired page and
nothing else (only-paired.md). Only a **paired** device may see or change anything of the player's,
what the PC runs or reads included: plugins, map builds and updates. The one exception is the very first device to open Mabel on a new install or after a factory reset: it becomes the primary device. Open Mabel on the PC first and that is the PC. The **primary** is the first device to load Mabel, from anywhere on the network
(decided 2026-12-22, #194, PAIRING-59): it pairs the others, and always may. Issue #17.

Built: the certificate maker (PAIRING-28, 29), https on Mabel's port and the landing page
(PAIRING-01..05, 30, 32..34), the address fallback (PAIRING-36), the Origin rule on TLS
(PAIRING-25), and pairing from the PC's own page: Add a device, the Devices list, Remove,
Reset, the cookie, and what needs a paired device (PAIRING-10..18, 21..23, 26, 27), and where it
stands, in `mabel status`, the start-up lines and Share (PAIRING-20, 39), and what the
review of it asked for: a removed device dropping its buttons, work left running, and a
refused code kept on screen (PAIRING-40..42), and what the 2026-12-19 security audit asked
for: who may use each route and message, written on each (PAIRING-43), the cookie renewed only
by the app's who-am-I (PAIRING-15), plugins' files sandboxed (PAIRING-44), and a settings carry taken only by an address not
used yet (PAIRING-45), and the landing page checking the device before it shows the steps, in
the app's colours (PAIRING-46), and the gaming PC's "Reset Mabel pairing" Steam shortcut
(PAIRING-19), the install opening the PC's page, or printing its link (PAIRING-47..49, 52..55, 58), and the first device to load Mabel claiming the primary, what the primary may
and may not do, and where it stands (PAIRING-59..61, 63, 64, 66; #194, slice A). Every other criterion
is in italics until it is built with its test (`README.md`).

## Decided (the maintainer, 2026-12-12, #17)

- **Step A only:** a self-signed certificate made on the PC. A certificate authority installed
  on each device (option B) gets its own ticket later, once A has proven itself. _Replaced on
  2026-12-18 (below): the PC makes a certificate authority, and the landing page installs it._
- **http stays only for a landing page.** The QR code uses the http address, which
  always opens, and show a short "Before you continue" page: why the browser will warn about the
  certificate, how to accept it (Safari and Chrome, with pictures), why it matters (other
  devices on the Wi-Fi can't read the traffic or install plugins), and a "Continue to the secure
  app" button. Once a device has been through it, the page goes straight on to https. _The
  "how to accept it" part is replaced on 2026-12-18 (below): the page gives the steps to install
  and trust Mabel's certificate._
- **The whole app is on https**, with pairing (a key for each device, a Devices list with
  Remove). Plugin installs and map builds need a paired device.
- **An honest notice:** the connection is encrypted, but the certificate isn't verified. That
  keeps out casual users on the network, not a determined attacker, until option B. _Since
  2026-12-18 this holds only for a device that continued past the warning; the notice says both
  (PAIRING-21)._
- **Optional:** a short fingerprint code to compare with the browser's certificate details.
  _Settled on 2026-12-18 (below): shown on the PC's own page, as an optional check._
- **The first device claims the PC** and pairs as the **primary**, with its own key in its
  browser. Claiming is open only for the first 10 minutes after Mabel starts on the PC.
  After that, claiming again needs a restart. _Replaced on 2026-12-18 (below): the primary is
  the PC's own browser, and nothing is claimed over the network._
- **Only the primary adds devices.** "Add a device" shows a QR code with a one-time pairing code
  in the https link. The code is valid for 15 minutes (it was 5 until 2026-12-28, PAIRING-75) and
  works once. Each device gets its own key. _Stands, with the primary now the PC's own browser._
- **The primary manages devices:** a Devices list (name, last seen) with Remove, which cuts the
  device off at once and closes its connection. Pending codes are listed too, and can be
  cancelled. _Stands, on the PC's own page._
- **Reset on the primary** removes every device and pending code, clears the primary's own key,
  and returns the PC to unclaimed. _Replaced on 2026-12-18: a reset removes every paired device
  and pending code; the PC's own browser stays the primary, with no key to clear and nothing to
  claim._
- **Reset on the PC itself**, for when the primary is lost: an SSH command and a Steam shortcut
  now. On Windows it is also an item in the tray. _The primary can't be lost since 2026-12-18:
  these stay as the ways to reset from the PC (PAIRING-18, 19)._
- **The address is `<hostname>.local` (mDNS), not the IP.** The device keys and the certificate
  are tied to that name, so a router handing out a new IP doesn't unpair every device. Where a
  browser can't resolve `.local`, fall back to the IP with a note. _The 2026-12-18 spike found
  that an iPad can't use https by IP at all, so the IP fallback serves Android and computers
  only (PAIRING-36)._

## Decided (the maintainer, 2026-12-18)

- **The primary is the PC's own browser.** The maintainer: "I think the primary device is the
  PC itself via the default browser." On every system the primary is the PC's own page, on
  loopback (PAIRING-10). There is no network claim: no claim window, no "Claim this PC", and no
  device on the network adds, removes or resets devices (PAIRING-27). This replaces the
  2026-12-12 "the first device claims the PC" and settles the "tap or first open" question this
  spec asked. _Revised on 2026-12-22 (below): the primary is the first device to load Mabel,
  from anywhere on the network (PAIRING-59); the PC itself keeps the powers only it has
  (PAIRING-10)._ On the gaming PC (ChimeraOS), adding a phone means opening Mabel in the PC's
  browser on the TV (its default is GNOME Web, which runs under gamescope and is taken as the PC:
  open question 4, checked headless on 2026-12-21), or `mabel pairing` over SSH as the
  fallback (#17, 2026-12-18).
- **Self-hosted AI on http is not a requirement.** The maintainer: "I don't run any
  self-hosted AI server, I wouldn't put that as a requirement (not yet anyway)." Mabel
  doesn't require a self-hosted server to serve https, and doesn't relay. Once the app is on
  https, a phone or tablet can't reach a plain-http self-hosted server; the PC's own browser,
  on loopback http, still can. Chat's setup says so (PAIRING-38). This closes the open question
  on self-hosted AI.
- **Uninstalling deletes Mabel's certificate's key.** The maintainer: "your suggestion
  sounds good". The Windows installer's uninstall and the gaming PC's removal steps delete the
  certificate authority's key, and the last page says: "On each iPhone or iPad you set up,
  remove the Mabel profile: Settings → General → VPN & Device Management → Mabel →
  Remove." Specified in `uninstall.md` (UNINSTALL-, INSTALLER-13). This closes the open question
  on uninstalling.
- **The tray gets "Reset pairing…"** (TRAY-13, `windows-tray.md`). _Renamed "Factory reset" on
  2026-12-22 (below, PAIRING-18)._
- **On Windows the first run opens the laptop's own browser**, and under pairing that browser
  is the primary (`windows-tray.md`). _Since 2026-12-22 it is the primary only because it is
  normally the first device to load Mabel (PAIRING-59)._
- **The landing page is the steps to install Mabel's certificate.** The maintainer asked:
  "Can the http link read like instructions prompting the user to install and trust the
  certificate before clicking the redirect link?" So the http landing page gives, for the device
  it's opened on, the steps to download Mabel's certificate (the PC's own certificate
  authority), install it, trust it, and then Continue. This replaces the 2026-12-12 "self-signed
  only, a certificate authority is option B later". Why: on the maintainer's iPad (iPadOS 16.6,
  Safari), the self-signed certificates the spike tried, our own maker's included, didn't get
  past the warning ("visit this website" does nothing; one with no usage limits loaded once,
  after a reopen), while a server certificate signed by a trusted local authority
  loaded by the `.local` name (#17, the 2026-12-18 spike).
- **"Accept both risks, document but accept."** The two risks of a local certificate
  authority, written under "Risks" below:
  - (a) its private key lives on the PC, and a device that trusts it would trust any site that
    key signs. No name constraints are required on it;
  - (b) Mabel's certificate is downloaded over plain http, so someone on the Wi-Fi could
    swap it before it's installed.
- **The fingerprint is an optional check, not a step.** It shows on the PC's own page (and in
  `mabel status` and the log), to compare with the certificate's details on the device. The
  landing page's steps don't ask for it.

## Decided (the maintainer, 2026-12-22, #194)

The six decisions, in the maintainer's order. They revise 2026-12-18's "the primary is the PC's
own browser" (above) and replace the 2026-12-21 "install opens the page, paired" design's token.

1. **The first device to load Mabel becomes the primary.** From anywhere on the network, not
   only the PC's loopback page, and with no key or token to earn it. (An earlier answer of the
   same day kept the PC's page as the primary with a set-up record; the maintainer revised it.)
   PAIRING-10 no longer says the primary is the PC's page (PAIRING-59, 60).
2. **No token.** Install opens the PC's browser, so the PC is normally that first device, but
   nothing about the load must come from loopback. PAIRING-50, 51, 56 and 57 (the token, its
   presenting, the port-squatting nonce and the token's path) are withdrawn.
3. **When install can't open a browser** (an SSH deploy, a game running, no display), it prints
   the link, and the first device to load it becomes the primary, however long that takes: no
   time limit (PAIRING-52, 54, 61).
4. **Reset is a factory reset that lives with the PC**: the tray, the daemon's commands and the
   gaming PC's shortcut, for when the player has no access to the primary. It removes every
   device, the primary included; Mabel is then fresh, and the next device to load it becomes
   the primary. It must not need the primary's page (PAIRING-18, 62).
5. **It is called "Factory reset"**, in the tray and on the page, not "Reset pairing". The tray's
   message box says every device is removed, the primary one too, and that the next device to open
   Mabel becomes the primary device; the page's button also asks for confirmation on a tap
   (PAIRING-18, 62; TRAY-03, 13).
6. **Windows' Finish page and first run just open the PC's browser** (TRAY-07, INSTALLER-04, 05);
   a silent install opens nothing, so the first device to load the page becomes the primary
   (decision 3).

**The security consequence, plainly (for the review).** Until someone loads Mabel for the
first time, **any device that can connect to the PC can take the primary**: there is no token,
key or code to stop it, and a network device that loads first wins over the PC's own browser.
What bounds it, and what doesn't:

- *The window* opens when Mabel is first installed (or after a Factory reset) and closes at
  the first load. It has no time limit (decision 3), so a PC nobody opens stays claimable
  indefinitely. On Windows the install normally closes it within seconds, by opening the PC's own
  browser; a silent install, an SSH deploy and an install while a game runs open nothing, and
  leave it open.
- *Who can reach it:* only a device that can connect. With the network switch off (the default,
  NETWORK-01) that is the PC itself (and any account on it), so the window is open to the network
  only once the player turns the switch on (PC only, NETWORK-03), or on the gaming PC, which keeps
  it on always. A device on the same Wi-Fi, a guest on it and anything that can route to the port
  can load the page; Mabel can't tell a person's browser from a script.
- *Who sees the link:* the printed link is in the terminal that ran the install, and in whatever
  keeps it (the SSH client's scrollback, CI or deploy logs, the daemon's journal and
  `Mabel.log`, `mabel status`). It carries no secret, so seeing it is not what lets a
  device claim: knowing the PC's name and port is enough.
- *What a primary can do* (the part most needing review; the table in PAIRING-16): add a device
  (a pairing code the primary's page shows to whoever it pleases), see and remove every device,
  and Factory reset; and, as a paired device, install, update and remove plugins
  (a plugin's code runs in the PC's Mabel, as the player, and reads game memory), start map
  builds, change the update channel and install an update. Plugin installation is the reach into
  the PC's account: a stranger who becomes the primary can run their own plugin there. Nothing here is new for a paired
  device (PAIRING-16); what is new is that the one who wins the race holds them and the
  management of the others, with nothing proving they are the player.
- *What stays the PC's alone* (PAIRING-27, 63): uninstalling, remaking the certificate, turning
  the network switch on and reading a plugin's own error messages. The primary doesn't gain them,
  so a claimed primary can't uninstall Mabel or open the PC to the network.
- *Detection and recovery:* the Devices list marks the primary device, `mabel status` and the
  start-up lines say whether there is one (PAIRING-64), and the tray's and CLI's Factory reset
  removes a wrong primary at once (decision 4), after which the window is open again, to the
  stranger too, though the PC's browser opens at once so the player is the likely first claimer
  (decision 7, PAIRING-65; see "Not covered").
- *Not covered:* a stranger who claims first can't be told from the player, and **Factory reset
  does not stop a device scripted to claim**, on any network that can reach the PC. Such a device
  reconnects when the reset closes its connection, POSTs `/api/pairing/claim` the moment the PC
  has no primary, and wins that race after every reset: the player can't load faster than a loop.
  The gaming PC keeps the network switch on always (NETWORK-01), so this is its case, not a rare
  one. Only turning the network switch off (PC only, NETWORK-03) closes it, where it can be
  turned off. A time limit, a code on the PC's screen or the first load having to come from
  loopback are not in what the maintainer decided (decision 3 chose no time limit, decisions 1
  and 2 no token).

  **Decision 7 (the maintainer, 2026-12-22, #194): no narrowing.** A factory reset is a factory
  reset: from every entry point (the tray, `mabel pairing reset`, the Steam shortcut, the
  primary's page) it removes every device, the primary included, and the next device to load
  Mabel becomes the primary. A reset started on the PC opens the PC's browser again with a
  first-boot message (PAIRING-65), so the player is normally the one who claims. That makes the
  player the **likely** first claimer; it does **not** stop a scripted claimer that reconnects
  faster, which the paragraph above still holds.

## Decided here (2026-12-18, for review)

- **The network switch stays the outer gate.** These rules are agents' choices in
  `network-access.md` ("Decided here"), which #17's 2026-12-18 comment proposes for pairing; the
  maintainer didn't decide them. While the switch is off, nothing listens on the network, so no
  device can reach Mabel to pair. Turning it on stays an act only the PC can do. Turning it
  off is allowed from a paired device or the PC (PAIRING-82), and it cuts every network
  connection (NETWORK-04).
- **How the gaming PC approves a device.** That comment left this "to settle when #17 is
  designed". Settled by the maintainer on 2026-12-18 (above): the PC's own browser is the
  primary; on the gaming PC that is its browser on the TV, or `mabel pairing` over SSH.
- **A loopback page is the PC, and the PC is the primary.** _(Revised 2026-12-22: the PC is no
  longer the primary by being the PC, PAIRING-59; it keeps these powers as the PC, PAIRING-10.)_
  It adds and removes devices,
  resets, and installs and builds, with no key. It stays on plain http: loopback never
  crosses the network, and browsers already count it as a secure context. This is how the
  Windows laptop's browser is the primary (2026-12-18), and it gives the gaming PC's "approve on
  the PC" to anything that reaches its loopback: its browser on the TV, SSH, or
  `mabel pairing`.

  "The PC" takes all three of these:
  - the connection's socket is loopback (`127.0.0.0/8`, `::1`, or either as IPv4-mapped IPv6);
  - the Host is a loopback name (`localhost`, `127.x`, `[::1]`, with the port);
  - no proxy header is present (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, any
    `Tailscale-*`).

  The request must still pass the Host allowlist (`allowsHost`) and the Origin check
  (`fromOwnPage`). The header rule is there because a proxy on the PC (`tailscale serve`, a
  reverse proxy) makes network requests arrive on loopback.
- **The Tailscale tier is unsupported under pairing until it has its own design.** That is the
  "optional secure tier" in `architecture.md`, C3: `tailscale serve` on the PC. Its requests
  carry the proxy headers, so they count as a network device that isn't paired.
- **Decided (the maintainer, 2026-12-19): the network switch keeps listening on every network
  the PC is on, a VPN's included.** On, Mabel takes every IPv4 address (NETWORK-02), so a
  device on the PC's tailnet reaches the landing page. It can't use the secure app: the
  certificate names only private home-network addresses and `.local` names (`certificate.ts`),
  and a tailnet's `100.64.0.0/10` address is neither, nor does `.local` resolve over it. So a VPN
  device sees that Mabel runs and can open the landing page, nothing more, and can change
  nothing without pairing. Asked "every network, or the home network only?", the maintainer:
  "every network would be easier". Remote use stays the Tailscale tier's own design.
- **On a PC several people sign in to, every program any of them runs reaches loopback.** So
  any of them is "the PC". This is the trust boundary NETWORK-03 already has: Mabel is the
  player's own PC. It is said here, not fixed.
- **Narrowed outside this spec (#46, 2026-12-18):** NETWORK-03 used to check only the socket,
  so a proxy on the PC (`tailscale serve`) could turn the switch on from the network. It now asks
  `isThisComputer` (`packages/daemon/src/network/access.ts`): socket, Host and no proxy header, the rule
  this spec uses for "the PC". That stops a proxy that says it is one (`X-Forwarded-*`,
  `Forwarded`, `Via`, `Tailscale-*`). A forwarder that says nothing (a TCP forward such as
  `ssh -L`, an nginx `proxy_pass` that rewrites Host to loopback) still looks like the PC to a
  tool with no Origin: the same "any program on the PC is the PC" boundary as above.
- _Replaced on 2026-12-18 by the maintainer's "the primary is the PC's own browser": the
  10-minute claim for a PC with no screen, claiming by a tap, and a reset from the primary not
  reopening claiming. Nothing is claimed._
- **The device key is a cookie named `__Host-mabel-device`** (`Secure`, `HttpOnly`,
  `SameSite=Strict`, `Path=/`, no `Domain`). The `__Host-` prefix makes browsers refuse it
  unless it is set over https with those attributes. A cookie doesn't keep scheme or port apart:
  every page on that host name can make the browser send it. The Origin rule below is what keeps
  the http landing page from using it. The cookie holds a random secret, and the PC keeps only
  its hash. Chosen over a key in
  `localStorage` or IndexedDB for two reasons:
  - The page's own script can't read the cookie, so injected text can't lift it.
  - WebKit caps the storage a page's script writes at 7 days without a visit, and a cookie the
    server sets is outside that cap.

  The cookie also goes with the `wss` upgrade with no new protocol. Browsers keep a cookie at
  most 400 days, so the PC renews it each time the app asks who it is (PAIRING-15).
- **Secrets:**
  - the link's pairing code and device secrets are at least 128 bits from `crypto.randomBytes`
    (the typed code of PAIRING-75 is eight digits: what holds it is PAIRING-77's cap of 5 wrong
    tries in total and the address limit, never its size);
  - they are compared in constant time;
  - wrong code spends are slowed;
  - pairing always issues a new secret and never adopts a cookie the browser already sent.
- **On TLS, the Origin must be the https page itself.** A change or a `wss` upgrade over TLS is
  taken only with no Origin, or an Origin exactly `https://<host>[:port]` (the full origin,
  scheme included). Today's `fromOwnPage` compares only the host. With the shared port, the
  http landing page has the same host, and Safari and Firefox send a `SameSite=Strict` cookie
  from it, since both count as one site.
- **One https name per system.** It is avahi's published name on Linux and
  `mabel-<pc>.local` on Windows. The landing page, Share and Add a device all use it. https
  opened on the PC's other `.local` name redirects to it, so a device's cookie and settings live
  in one place. https by IP is the one exception (PAIRING-36): it isn't redirected, because the
  device using it is one that can't resolve the name.
- **The fingerprint is shown only where an attacker can't rewrite it:** on the PC's own page
  (loopback), in `mabel status`, and in `Mabel.log`. It isn't shown on the http landing
  page. Whoever swaps the certificate in the middle can rewrite an http page as well, so a code
  shown there proves nothing. It is Mabel's certificate's fingerprint (the authority's),
  which stays the same while the server certificate is remade, and which the device shows in the
  installed certificate's details.
- **Mabel's certificate lasts 20 years** (7300 days, as public roots run: ISRG Root X1 is
  2015 to 2035). Every new one makes every iPhone and iPad install and trust a profile again, so
  it is made once and kept. Apple's 825-day limit is for server certificates only. Its private
  key never signs anything but Mabel's own server certificates, and its path length is 0, so
  nothing it signs can sign in turn.
- **On Android and computers, Continue comes first and the certificate is offered.** The spike
  proved Chrome on Android and on a Mac go past the warning (Android by IP too), while installing
  a certificate authority there is buried in system settings whose names differ by maker and
  system, and Firefox ignores one the system trusts unless a hidden setting is on. On iPhone and
  iPad the certificate is required: Safari on iPadOS 16 can't go past the warning.
- **The steps follow the device the page is opened on**, with a way to pick another. iPadOS
  Safari reports itself as a Mac, so a "Mac" with a touch screen is taken as an iPad.
- **Add a device's pairing code stays off http.** A device that hasn't installed Mabel's
  certificate can't open the code's https link, so Add a device also gives the landing link, to
  open first. The code never goes through the http page, whose script anyone in the middle could
  rewrite to read it (PAIRING-12).
- **https and http share Mabel's port** (4310 by default). The first byte of a connection
  tells TLS (`0x16`) from http. The landing link and the app's link then differ only in scheme,
  the NETWORK listeners stay as they are, and there is no second port for a firewall to ask
  about.
- **The names in the server certificate:** the `.local` name avahi actually publishes
  (`chimeraos.local` today, `chimeraos-2.local` when a second ChimeraOS PC took the name first),
  Mabel's own mDNS name (`mabel-<pc>.local`, NETWORK-07), and the PC's IP when the
  certificate is made. The IP doesn't help an iPad (nothing works by IP there, not even a
  trusted authority's certificate), but it does Android and computers that can't resolve
  `.local`. The server certificate is remade when the avahi name or the IP changes: a device
  that trusts Mabel's certificate notices nothing, and one that went past the warning sees
  it once more.
- **Windows has no avahi.** There the https name is `mabel-<pc>.local`, which Mabel
  answers itself while the switch is on. Windows resolves `.local` (the 2026-12-18 spike).
  Whether Windows publishes its own `<pc>.local` isn't something Mabel controls, so it isn't
  relied on.
- **The switch can be turned off from the landing page's address.** `POST /api/network` with
  `{ "lan": false }` stays answered over network http as well as https. A device that never
  accepted the certificate can then still shut the network out (NETWORK-04 unchanged). It is
  the one change http takes from the network, and it only takes Mabel off the network.
  `{ "lan": true }` over the network stays refused (NETWORK-03).
- **What an unpaired device may still change:** pins, notes, the spotlight and what other
  screens show, a page's own problem report, and turning the network switch off. These are
  everyday play on a shared screen, and the maintainer's list of what needs pairing names
  plugin installs and map builds. Everything that runs new code, fetches from the internet or
  reads new files needs a paired device:
  - every POST under `/api/plugins/`, including preview, install, update, remove,
    hide, auto-update, feature and check;
  - `/api/jobs/start` and `/api/jobs/cancel` (map builds), and `/api/maps/delete` (deleting built maps);
  - every POST under `/api/updates/`;
  - the pairing routes, which only the PC may use, except spending a code.

## Decided here (2026-12-18, building https and the landing page, for review)

Where the criteria left a choice open, the simplest was taken:

- **The https name comes from avahi itself.** Mabel asks avahi over D-Bus
  (`busctl --system call org.freedesktop.Avahi / org.freedesktop.Avahi.Server GetHostNameFqdn`)
  every minute, so its rename to `chimeraos-2.local` is noticed. Where there is no avahi to ask
  (Windows, macOS, a Linux without it), the https name is Mabel's own `mabel-<pc>.local`.
  Once avahi has given a name, avahi gone (restarting) or not answering in 5 seconds, or a name
  a certificate can't hold, fails that minute's check, said in the log, and the name and
  certificate in use stay, so devices aren't moved to the other name and back. The log says
  why; Share and `mabel status` say only that the check failed (PAIRING-39). The address is
  the one the start-up lines already give (`getPrimaryLanIp`). An address outside a home network's ranges is left out of the server
  certificate, which still serves both names.
- **Network http is told from loopback by the connection's socket alone**, as NETWORK-11's
  loopback always was: a loopback socket gets the whole app over http, whatever its Host or
  proxy headers. So a proxy on the PC (`tailscale serve`) still reaches the app over its own
  transport, as before #17; that tier waits on its own design (above).
- **TLS is answered only while the switch is on.** Off, a TLS handshake is closed even on
  loopback, and nothing makes a certificate.
- **The files:** `tls/authority.pem` and `.key`, `tls/server.pem` and `.key` in the settings
  folder, each written 0600 through a new file moved into place. A Mabel's certificate that
  can't be read, or is half there, stops the switch turning on, and says to restore it or remove
  the folder (saved on, Mabel starts on this computer only and Settings says why; kept on by
  the service, the start fails): it is never remade quietly, since every iPhone and iPad would have to install it
  again. A server certificate that can't be read is remade. `<date made>` is the PC's own date.
- **The landing page is one page the daemon writes**, with its style and script inline and
  allowed by hash in its own policy, not part of the web app's build: network http then serves
  no file of the app at all. Mabel's certificate is at `/mabel.crt`, the probe image at
  `/tls-probe.png`. The page's text names no game and no plugin.
- **The landing page has no pictures yet.** PAIRING-31's "a picture each" is PAIRING-37, not
  built: they need screenshots from a real iPhone and iPad.
- **The landing page continues to the one https name** whatever name it was opened on (the
  server certificate holds no other), and by address to the same address. Over network http
  only a GET is sent on to the landing page; anything else is refused there.
- **The Share link is the PC's on every device** (PAIRING-05): a device on https by the name
  shares the landing link too, not its own https address, which a new device can't open yet.
  A device that can't resolve `.local` (Android with a VPN on, Firefox for Android) takes
  PAIRING-36's "If that doesn't open" line instead.
- **The address in that line is the one the server certificate holds**: the PC's address on a
  home network (PAIRING-29's ranges). With none, Share gives no such line, since https by that
  address would warn about a name the certificate doesn't hold. Opened by address, the landing
  page asks the name's https first on each try, then the address's, and goes to whichever loads
  first in that order (an iPhone or iPad asks only the name); its Continue button goes to the
  address.

## What this replaces (sweep it in the same change that builds it)

**Decided (the maintainer, 2026-12-12): "GameSlate stays http only, with no pairing token"**
(`docs/architecture.md`) is replaced over the network by this spec. On loopback it stands:
plain http, no key. Its "trusts the home network" threat model and its "Accepted until #17"
paragraph go too. Sweep:

_Swept with pairing (2026-12-18): `architecture.md`'s paragraphs and diagram, SETTINGS-04, 22 and
23 and their tests, network-access's paragraph, README's step 4, `cli/commands.ts`, the review
lens, the `security-audit` skill and the template's skill (its sync to the plugin repos is
separate); `windows-tray.md` with TRAY-13. Swept after it (2026-12-18): SETTINGS-08 (the link
opens the landing page) and 29 (http reached only from the PC's own page), NETWORK-09 and 14
(what Share shows; NETWORK-10 already said it), Chat AI's help pages (a phone's https page can't
call a plain-http server; PAIRING-38's message at setup built 2026-12-19),
`plugin-architecture.md`'s plugin routes, `updates.md`'s table, `plugin-files.md`'s accept, the
`MABEL_REQUIRE_TOKEN` start-up line, and the comments in `access.ts`, `http/file-routes.ts` and
`game-folders/game-folders.ts`. Left: the live checks, below._

- `docs/architecture.md`: those three paragraphs, the CSP header it quotes, and "LAN HTTP/WS"
  in the diagram. The C3 table (http vs Tailscale) and the "Optional Secure Tier" in the diagram
  say the Tailscale tier is unsupported under pairing until its own design.
- `docs/specs/settings.md`:
  - SETTINGS-22 (the "unsecured" notice) is replaced by PAIRING-21's text.
  - SETTINGS-23 ("No pairing token anywhere") is retired with its tests: `server-access.test.ts`,
    `http-routes.test.ts`, `cli-commands.test.ts` (`pair`, `MABEL_REQUIRE_TOKEN`),
    `appConfig.test.ts`, `usePlugins.test.tsx`, `PluginPage.test.tsx` and
    `SettingsPage.test.tsx`. Its old-link stripping and old-`auth` tolerance stay, under new
    PAIRING ids, so an old link is still read.
  - SETTINGS-04 stays withdrawn, and its id unused.
  - SETTINGS-08's Share and its http note, and SETTINGS-29's "http stays open for a server of the
    player's own": it stays open on the PC's own (loopback) page only, and Chat's setup says so
    on https (PAIRING-38, decided 2026-12-18).
- `docs/specs/network-access.md`:
  - NETWORK-09 and NETWORK-14 (what Share shows).
  - NETWORK-10 (the link today is the IP first; under pairing it is the http landing link on the
    `.local` name).
  - The "Pairing (#17) is the switch's next step" paragraph.
- `docs/specs/windows-tray.md`:
  - TRAY-13 is built (PAIRING-18). Its text becomes "removes every paired device and pending
    code"; nothing is claimed (2026-12-18).
  - TRAY-02's "the same address its QR code gives" and the security table's "the daemon's own
    LAN address" become `http://localhost:<port>/`, which the code already opens (NETWORK-11).
  - The table's "the three menu ids" row gains the fourth, Reset pairing, with its message box.
- `README.md` Install step 4 (the "unsecured plain http" text), and `packages/daemon/src/cli/commands.ts`
  (`pair` says there is no pairing).
- `.claude/agents/review-security.md` (its "plain http with no pairing token" premise), and the
  `security-audit` skill (its trust model, and its lines on no token and the journal's links).
- `tools/ui-check.mjs` and `tools/ui-check-network.mjs`. A live check against the PC over the
  network lands on the landing page, so it goes through an SSH tunnel to loopback, or a device
  the check pairs from loopback. _Done 2026-12-19: `ui-check-network.mjs` is offline (the demo's
  PC, on 127.0.0.1) and needs nothing. `tools/ui-check.mjs` and `tools/pc.mjs` (`yarn pc
  observe`, the fixture capture) open the PC through `tools/pc-tunnel.mjs`: an
  `ssh -L 127.0.0.1:<free port>:127.0.0.1:4310 "$MABEL_PC" 'cat > /dev/null'` the tool
  starts, waits on until ssh itself holds the local port (read from `/proc`, so a process that
  took the free port first is never handed the page) and the PC's `/healthz` answers through it
  (20 s), and stops by the child it started. ssh's stdin is a pipe from the check, so the tunnel
  ends with the check however it ends, SIGKILL included: while it's open, anything on the dev
  machine that reaches `127.0.0.1:<port>` is the PC to the daemon. They check as the PC's own
  page (`http://127.0.0.1:<port>/`, `ws://…/ws`), which may do everything; the old network
  address is gone, as it reaches only the landing page. The AI settings are
  seeded by an init script, which runs on the tunnel's origin; that origin is plain http, so a
  self-hosted AI server stays reachable from it. Not done: a check over
  `https://<name>:4310/` that also proves the certificate (it needs the certificate given to
  Chromium, and `.local` needs mDNS, which WSL doesn't give), and a check as a paired device
  (pair the check's browser from loopback, PAIRING-11), for when a live check needs one._
- The sdk template's `verify-mabel-plugin` skill ("no pairing token since Mabel
  2026-12-12"): it opens `localhost`, which stays open. Reword it and sync it with
  `yarn plugins:claude --write`.

## What the spike answered (2026-12-18, #17)

The spike served test certificates from the gaming PC to the maintainer's devices.

- **iPad (iPadOS 16.6, Safari):**
  - No self-signed certificate got past the warning, our maker's included: "visit this
    website" did nothing. One with no usage extensions loaded once, after the tap and a reopen.
  - A server certificate signed by a local authority, installed as a profile and trusted, loaded
    by the `.local` name.
  - **Nothing loaded by IP**, not even that one, whose SAN held the IP.
  - Once loaded: a secure context, and `wss` works. iPadOS 16 has no WebGPU.
- **Pixel (Android), Chrome:** by IP, the warning, then Advanced and Proceed, and the page
  loads: a secure context, `wss` works, WebGPU is offered.
- **MacBook, Chrome:** past the warning by `.local`: a secure context, `wss` and WebGPU.
- So #16 (on-device AI) can build on https wherever the browser offers WebGPU, and the wake
  lock and `crypto.randomUUID` the app polyfills today work on it. A device that trusts
  Mabel's certificate has no certificate error, so it can also register the offline shell's
  service worker (`architecture.md`, C3); one that went past the warning can't (Chrome
  registers none on a page with a certificate error).

## Open questions

1. **Does Android Chrome resolve `.local`?** Firefox for Android doesn't, and Chrome didn't while
   the Pixel's Tailscale VPN was on (`DNS_PROBE_FINISHED_NXDOMAIN`). With Tailscale off it's
   untested. Either way the IP path (PAIRING-36) serves it; the answer only says how often.
2. _Closed by the maintainer on 2026-12-18: self-hosted AI on http is not a requirement (see
   "Decided (the maintainer, 2026-12-18)")._
3. _Closed by the maintainer on 2026-12-18: uninstalling deletes Mabel's certificate's key
   and reminds the player to remove the profile (`uninstall.md`)._
4. _Answered on 2026-12-21, headless: **yes, GNOME Web runs under gamescope and opens
   Mabel's own page as the PC.** The run, on the gaming PC (GNOME Web 48.3, gamescope
   3.16.9), started `epiphany --private-instance http://localhost:4310/` in a headless gamescope
   (`gamescope --backend headless -W 1280 -H 720 -- …`), the way `gs-game headless` runs a
   shortcut's command, with no Steam and no display. What showed:_
   - _the app on loopback, with Settings → Share with another device as only the PC sees it:
     Mabel's certificate's fingerprint and "Add a device". Add a device answered with its QR
     code, and `mabel status` then said "1 pairing code waiting", so the PC-only routes took
     GNOME Web as the PC (PAIRING-10);_
   - _keys reach the page: Tab, Shift+Tab, Enter, Escape, Ctrl+L and Page Down did what they do
     on a desktop, and a page's `autofocus` button takes the first key;_
   - _GNOME Web asks "Set as Default Browser?" over the page on every start, even a private
     one (dconf's `ask-for-default`), and a dismissed dialog leaves the focus in the address
     bar. A launcher that sets `GSETTINGS_BACKEND=keyfile` with its own `XDG_CONFIG_HOME`
     holding `ask-for-default=false` stops it without touching the player's settings
     (`deploy/gs-reset-pairing`);_
   - _the window opens at 1024×720 and gamescope scales it to the screen;_
   - _a fresh (private) profile asks the app's first-run questions again (Spoilers), so a page
     opened from a shortcut is best a page of its own, as PAIRING-19's is._

   _Not checked headless: the controller. Under Steam, a non-Steam shortcut gets Steam Input's
   desktop configuration (ChimeraOS's shortcut file sets `AllowDesktopConfig`), whose default
   layout is expected to give a pointer on a stick, the arrow keys on the D-pad, and Enter and
   Escape on A and B; none of that was seen here. Whether it holds on the player's controller, how the window looks on the TV, and that Steam's "Exit Game" closes it are for
   the maintainer with the TV on. Nor was a Steam shortcut added: ChimeraOS adds PAIRING-19's at
   Steam's next start, and Steam is never restarted without a display (`gaming-pc.md`)._

   _Note, 2026-12-24 (#380): Steam's log for this shortcut shows a gamepad layout
   (`controller_generic_gamepad_joystick.vdf`), not the desktop one, so the page may get gamepad
   buttons and no keys. The page now reads the pad itself (PAIRING-68), so it answers either way;
   still for the maintainer with the TV on: that the real controller moves and presses it._

(The questions on claiming by a tap and where the fingerprint shows were settled on 2026-12-18.)

## Making the certificates (on Linux and on Windows)

Node 24 makes key pairs, signs, and parses certificates (`crypto.X509Certificate`), but it can't
write one. Windows has no openssl.

| Option | Publisher | Last publish | Weekly downloads | Install scripts | Licence | Installed, with its dependencies |
|---|---|---|---|---|---|---|
| Write the DER ourselves: Node's `generateKeyPairSync('rsa')`, the key's own SPKI export, `crypto.sign('sha256')` | the core | n/a | n/a | none | ours | none; about 150 lines |
| `@peculiar/x509` 3.1.0 (with WebCrypto) | PeculiarVentures (7 maintainers, PKI.js's authors) | 2026-10-27 | 29.5 M | none | MIT | 15 packages, 845 KiB (`tsyringe`, `tslib` 1, eleven `@peculiar/asn1-*`) |
| `node-forge` 1.4.5 | Digital Bazaar (3 maintainers) | 2026-12-14 | 59.6 M | none | BSD-3-Clause or GPL-2.0 | 1 package, 1.7 MiB of its own crypto in JavaScript |
| `selfsigned` 5.5.0 | 2 maintainers | 2026-01-12 | 24.6 M | none | MIT | 23 packages, 5.4 MiB (`@peculiar/x509` 1.x and `pkijs` 3, `@noble/hashes`, `reflect-metadata`) |
| openssl on Linux only | the system | n/a | n/a | n/a | Apache-2.0 | none on ChimeraOS; Windows still needs one of the above, so it means two ways to make a certificate |

Figures come from `yarn npm info`, the registry, and `api.npmjs.org` for the week to 2026-12-17.

**Pick: write the DER ourselves.** The job is two fixed shapes, Mabel's certificate (the
authority, PAIRING-28) and the server certificate it signs (PAIRING-29). Both have:

- version 3, a random 16-byte serial;
- `sha256WithRSAEncryption`, an RSA 2048 key;
- a common name as the only part of the subject;
- `notBefore` and `notAfter`, from an hour before the clock;
- the SPKI exactly as `KeyObject.export({ type: 'spki', format: 'der' })` gives it;
- a subject key identifier, the first 160 bits of the SHA-256 of that SPKI (RFC 7093's
  method 4, which needs no parsing of the key).

The authority adds `basicConstraints` CA true with path length 0 and `keyUsage` keyCertSign,
both critical, and is its own issuer. The server certificate adds the SAN (`dNSName`,
`iPAddress`), EKU `serverAuth`, `basicConstraints` CA false, `keyUsage` digitalSignature and
keyEncipherment, and an authority key identifier equal to the authority's subject key
identifier; its issuer is the authority's name.

That is a handful of DER types (SEQUENCE, INTEGER, OID, UTCTime, UTF8String, BIT STRING,
OCTET STRING, BOOLEAN, context tags), which is `code-quality.md`'s "a few lines we could write".
It runs the same on both systems with no dependency to vet, update or audit. Node checks it:

- `new X509Certificate(der)` must parse both, the server certificate's `checkHost` and
  `checkIP` must match every name, `verify(authority.publicKey)` and `checkIssued(authority)`
  must pass, and the dates must read back;
- a real TLS handshake in a test (`tls.connect` trusting only the authority, by each `.local`
  name and by the address) must succeed, and fail for a name it doesn't hold or a client that
  trusts another authority;
- where openssl is installed (CI's Linux job), `openssl verify -x509_strict -purpose sslserver
  -CAfile` must pass, and `openssl x509 -text` reads the extensions as a second parser.

If the lead or the maintainer would rather have a library, take **`@peculiar/x509`**: it is MIT,
has no install scripts, and is a third the size of `selfsigned`, which wraps it. Of its three
options, the parsing those packages add (CMS, CSR, PKCS#9, post-quantum) is the part Mabel
doesn't need. `node-forge` is one package, but it carries its own RSA and ASN.1 in JavaScript,
which have had advisories before, and it is dual-licensed with GPL. No dependency is added by
this spec: that is the maintainer's yes.

The server certificate's fixed parts follow Apple's rules for TLS server certificates on iOS:
RSA 2048, SHA-256, at most 825 days, the names in the SAN (iOS ignores the CN), and EKU
`serverAuth`. The authority's follow the shape mkcert installs on iPhones: CA true with no
intermediates, keyCertSign only, and no EKU, which would narrow what it may sign.

The maker is built, not yet wired (2026-12-18): `packages/daemon/src/tls/certificate.ts`'s
`makeAuthority` takes the authority's name and a clock; `signServerCertificate` takes the
authority's certificate and key, the `.local` names, the addresses, the lifetime and a clock.
Each gives the certificate, its PKCS #8 key and its fingerprint in groups of four. Signing
refuses a certificate that isn't a CA, a key that isn't the authority's, a public address, and a
lifetime that would outlast the authority's; it checks the result chains to the authority before handing it
back. The self-signed server certificate of 744d5a44 is gone: the spike found the iPad can't get
past its warning, and nothing in this design serves one.

## What leaves the PC (`security-design.md`)

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The landing page (its text, pictures and script) | the core (static, in the build) | any device on the network, and anyone watching the Wi-Fi: plain http |
| The landing page's https link (the system's one https name, the port) | the core: avahi's published name on Linux, `mabel-<pc>.local` on Windows; the name holds the PC's hostname, which the player set | the same; the name is already on the network through mDNS |
| Mabel's certificate (the authority's certificate: its name `Mabel on <pc> <date>`, public key and dates; never its key), downloaded from the landing page (PAIRING-30) | the core; the name holds the PC's hostname | the same: plain http. Anyone in the middle can swap it before it's installed, a risk the maintainer accepted (risk b below) |
| The server certificate: its names, the IP, public key and dates, and Mabel's certificate's name and key identifier as its issuer | the core; the names hold the hostname | every device that opens https, in the TLS handshake |
| The landing page's check of the https address (PAIRING-33): a GET for a small image every 2 seconds | the core | the PC over TLS; the device cookie goes with it, as with any request to that host, and the request changes nothing |
| The device cookie `__Host-mabel-device` (a random secret) | the core | that device's browser, set only over TLS. The browser sends it to any page on that host name, the http landing page included; the PC takes it only over TLS, with an `https://` Origin or none (PAIRING-25) |
| An Add a device code, in the https link `mabel pairing` prints (its fragment; no page shows the link, PAIRING-11) | the core (random, 15 minutes, once), and beside it a typed code of eight digits for the same pending code (PAIRING-75), which no size protects: PAIRING-77's cap of 5 wrong tries in total and the address limit do | whoever reads the PC's screen (the camera), or the PC's own terminal (`mabel pairing`), then the PC over TLS |
| The Devices list: each device's name, last seen, pending codes' expiry (never the codes) | the core; a **name** is made by the core from the device's own `User-Agent`, which that device controls | the PC's own page, over loopback, as text; `mabel pairing` and `mabel status` on the PC |
| Paired or not, for the device asking | the core | that device, over TLS |
| Mabel's certificate's fingerprint and end date | the core | the PC's own page (`GET /api/network`'s answer to the PC only), `mabel status` (loopback), the start-up lines, `Mabel.log` |
| That the minute check failed (PAIRING-39), with the https link in use | the core's own words; the reason (avahi's output, a file error) stays in the PC's log | every device that opens Share, in `GET /api/network`'s answer |
| Settings carried from the landing page's http address to the https app (the URL fragment, as `hostSwitch.ts` does between names) | the player; the http page carrying them can be rewritten by anyone in the middle | the https app on the same device; of the AI settings only the type, the model and whether there was a key travel (PAIRING-06): never the key, the address or the limits, and the https app starts a self-hosted address from its default (SETTINGS-27), so a rewritten carry can't choose where the key goes. Once carried, the http address's AI settings are deleted (PAIRING-24) |
| The first load's claim, and who is the primary (PAIRING-59, 60): a POST from the app's page, and the record in `pairing.json` (the device's key, its core-made name, the time, "primary") | the core; the name is made from the device's own `User-Agent`, which that device controls | the PC over TLS or loopback; the record is on the PC, and the Devices list and `mabel status` show the name. Nothing is sent anywhere else |
| An error's text | the core's own words | the device that asked |

**Anything a plugin controls is hostile.** No field above holds plugin text. Plugins never see a
request's cookies or the pairing state: they get no request at all. Both certificates' private
keys and the device list live in Mabel's settings folder, which no plugin may be offered
(SETTINGS-40..43). The landing page shows no game name, notice or plugin text.

**The receiver may be the plugin's author.** No pairing field goes to a plugin, its URLs, or a
report (REPORTS-) about it.

**A device being paired is not trusted yet.** Its `User-Agent` reaches the Devices list only as
the core's summary ("iPhone · Safari"), from a fixed list of words, shown as text. Anything not
on that list reads "Device".

**Risks: what the maintainer accepted, and what this doesn't stop** (said in the notice,
PAIRING-21):

- **(a) Mabel's certificate can vouch for any site. Accepted by the maintainer on
  2026-12-18** ("Accept both risks, document but accept"). Its private key lives on the PC, and
  a device that trusts it would trust a certificate that key signed for any name, a bank's
  included. Whoever gets the key (malware on the PC, a backup of the settings folder, another
  account that can read it) can then read that device's https traffic to any site, while it's on
  a network they can reach. Name constraints (only `.local` names and private addresses) would
  narrow this; the maintainer chose not to require them. What stands in the way of getting the
  key: it is readable only by the player's account (PAIRING-02), never logged or sent
  (PAIRING-22), and offered to no plugin. Against someone who has it, nothing on the PC helps:
  only removing the profile from each device ends that device's trust (PAIRING-35 says where).
  Mabel itself signs nothing with it but its own server certificates, and its path length of
  0 stops a certificate it signs from signing in turn; neither stops a thief signing a server
  certificate for any name.
- **(b) Mabel's certificate is downloaded over plain http. Accepted by the maintainer on
  2026-12-18.** Someone on the Wi-Fi can swap it for their own before it's installed. The
  device would then trust theirs, with risk (a)'s reach, and they could answer for the PC's
  `.local` name with no warning at all. On an iPhone or iPad the swap can be a whole
  configuration profile under the same name (a VPN, a proxy, device management), which the
  steps' Allow, Install and passcode would install too; PAIRING-31 has the player check the
  install screen lists only a certificate. On a computer it can be any file the steps then say
  to open. The fingerprint on the PC's own page (PAIRING-20) is the
  check, and it is optional: the steps don't ask for it.
- **An old certificate after a reset.** Remaking Mabel's certificate (PAIRING-35) deletes the
  old key from the PC, but each device keeps trusting the old certificate until its profile or
  entry is removed there. Risk (a) then holds for a copy of the old key taken before the reset.
- **Someone in the middle, on a device that continued past the warning.** Someone on the
  network can answer for the PC's `.local` name with their own certificate, or rewrite the http
  landing page to send the player to their own https page. If the player accepts that second
  warning too, the attacker's page receives the device's cookie, and they can use it on the real
  PC until the device is removed. They need no second warning to get a pairing code: if the
  warning the player went past on the first visit was already theirs, Add a device's https
  link opens their page with no warning, and its script reads the code from the fragment and
  spends it at the real PC first, pairing them. Installing Mabel's certificate (offered
  there, and asked for before Add a device, PAIRING-11) closes this for that device, within
  risk (b).
- **Uninstalling.** Uninstalling deletes Mabel's certificate's key (decided 2026-12-18,
  `uninstall.md`), and the last page reminds the player to remove the profile; each device
  keeps trusting it until its profile is removed.
- **The cookie on http.** The cookie can't be kept off the http landing page's requests (cookies
  ignore scheme and port). What stops a rewritten landing page using it is the PC's Origin rule
  on TLS (PAIRING-25). A browser that sent no Origin on a cross-scheme request would get past
  it; every current browser sends one on a POST and a WebSocket upgrade.
- **Unpaired devices.** Any device that can connect gets the unpaired page and no more: it sees
  and changes nothing of the player's (PAIRING-69).
- **Other accounts on the PC.** Anyone signed in to the PC reaches loopback, and loopback is the
  PC (PAIRING-10).
- **The first load wins (decided 2026-12-22, #194).** Until a device loads Mabel, any device
  that can connect can become the primary, with nothing to stop or tell it from the player; the
  plain statement is under "Decided (the maintainer, 2026-12-22, #194)". A primary can add and
  remove devices, Factory reset, and, as a paired device, install plugins and updates (PAIRING-16).
  Factory reset from the PC removes a wrong primary but reopens the window, and does not stop a
  device scripted to claim (see "Not covered").
- **Wrong codes from IPv6 privacy addresses. Accepted (2026-12-18, the pairing review).** The
  slowing of wrong codes counts by address (PAIRING-26), and a device on IPv6 can take a new
  privacy address whenever it likes, so it can step past the count. For the link's code it doesn't
  matter: that code is 128 bits, lives 15 minutes and pairs once, so guessing one is out of reach
  at any rate a network allows, and the count is a brake on a stuck script rather than the
  protection (so is its cap on addresses kept, the oldest dropped first, which lets a device that
  keeps changing address wipe other addresses' counts). **It does matter for the typed code**
  (PAIRING-75, eight digits, 15 minutes): there the address count protects nothing, and what holds
  is PAIRING-77's cap of 5 wrong typed tries in total from all addresses together, so a device
  that changes address cannot start the tries over. The accepted risk therefore rests on the cap
  for typed codes: loosening the cap, or counting it by address, reopens it. Being stored hashed
  adds nothing for eight digits.

## Criteria (#17: the certificate maker is built; the rest waits on wiring)

### The certificates (`packages/daemon/src/tls/`)

- **PAIRING-28** Mabel's certificate, the certificate authority the PC makes: a new RSA 2048
  key, SHA-256, a random positive 16-byte serial, self-signed under the name it's given as its
  only common name. `basicConstraints` CA true with path length 0 and `keyUsage` keyCertSign
  alone, both critical, no EKU, and a subject key identifier (the first 20 bytes of the SHA-256
  of its public key). Valid 7300 days from an hour before the clock, to the second. Its SHA-256
  fingerprint comes in groups of four. A name a device couldn't list plainly (empty, over 64
  characters, or holding anything but letters, digits, spaces, dots and hyphens, or starting
  with a space, a dot or a hyphen, or ending with a space) is refused. (Decided 2026-12-18, #17.)
- **PAIRING-29** The server certificate Mabel's certificate signs: a new RSA 2048 key each
  time, SHA-256, a random positive 16-byte serial, its first `.local` name as its common name,
  and Mabel's certificate's name as its issuer. `basicConstraints` CA false and `keyUsage`
  digitalSignature and keyEncipherment, both critical; EKU serverAuth; a SAN of every `.local`
  name and address it's given; its own subject key identifier, and an authority key identifier
  equal to Mabel's certificate's. Valid 1 to 825 whole days from an hour before the clock,
  and never past Mabel's certificate's end. It refuses a name outside `.local`, a bad
  address or lifetime, a "Mabel's certificate" that isn't a CA, and a key that isn't its
  own, and an address outside a home network's ranges (RFC 1918, link-local, loopback, IPv6
  unique local). Node verifies it against Mabel's certificate, a TLS client trusting only Mabel's
  certificate connects by each name and the address and is refused by any other name or when it
  trusts another authority, and `openssl verify -CAfile` passes where openssl is installed.
  (Decided 2026-12-18, #17.)

### https and the landing page (`packages/daemon/src/tls/`, `landing/`)

- **PAIRING-01** While other devices may connect, Mabel answers https on its
  port, with a server certificate (PAIRING-29) signed by Mabel's certificate (PAIRING-28),
  both made on the PC the first time they're needed:
  - Mabel's certificate is named `Mabel on <pc> <date made>` (`Mabel on chimeraos
    2026-12-18`), so an old one left on a device after a reset reads differently in its list
    (two made on one day, or a swapped one, read the same: the fingerprint is what tells them
    apart). `<pc>` is the hostname with any character PAIRING-28 refuses turned into a hyphen,
    cut so the whole name fits 64 characters;
  - the server certificate is valid 825 days, and its SAN names the PC's published `.local`
    name, `mabel-<pc>.local` and the PC's IP.

  The server sends the server certificate only, never Mabel's certificate with it: a device
  trusts Mabel's certificate from its own install, not from the handshake. The server takes
  TLS 1.2 or later, and on 1.2 only ECDHE key exchange, so a recorded session can't be read
  later with the key (the server certificate's keyEncipherment would otherwise allow plain RSA
  key exchange). A TLS handshake trusting only Mabel's certificate succeeds to the `.local`
  name, and a TLS 1.1 or an RSA-key-exchange-only client is refused.
- **PAIRING-02** Both private keys are kept in Mabel's settings folder,
  readable only by the player's account (`0600` on Linux). Neither appears in a log, a report
  or an answer. The server certificate is remade, with a new key, when its published `.local`
  name changes (avahi's rename to `chimeraos-2.local` is noticed within a minute), when the PC's
  IP changes (noticed within a minute), and 30 days before it expires. Remaking it never
  changes Mabel's certificate, so no device installs anything again.
- **PAIRING-03** Over the network, http answers only the landing page, its own
  files, Mabel's certificate (PAIRING-30), and `POST /api/network` with `{ "lan": false }`
  (turning the switch off, NETWORK-04). Any other path redirects to the landing page, and `/ws`
  is refused. On loopback, http answers the whole app as today (NETWORK-11).
- **PAIRING-04** The landing page, titled "Set up this device", says why it
  matters (other devices on the Wi-Fi can't read what Mabel sends or install plugins on
  the PC, PAIRING-16) and
  gives the steps for this device (PAIRING-31, PAIRING-32, PAIRING-34). It ends with a
  "Continue to the secure app" button to the https link. On a device that already trusts
  Mabel's certificate, or went past the warning before, the page goes straight on to https
  (PAIRING-33), without showing the steps first (PAIRING-46).
- **PAIRING-30** "Download Mabel's certificate" on the landing page serves
  Mabel's certificate, and only it (never a key, never the server certificate), as DER with
  `Content-Type: application/x-x509-ca-cert`, `Content-Disposition: attachment;
  filename="mabel-<pc>.crt"` and `Cache-Control: no-store`, over http and https alike. A
  test reads it back with `X509Certificate` and finds it equal to the one that signed the server
  certificate, and finds no `PRIVATE KEY` in the answer.
- **PAIRING-31** On an iPhone or iPad the certificate is required, and the
  landing page shows these steps, numbered (their pictures are PAIRING-37):
  1. Tap "Download Mabel's certificate". When Safari asks to allow a configuration profile
     download, tap Allow, then Close. Beside it, whose devices it is for (PAIRING-21).
  2. Open Settings and tap Profile Downloaded, near the top. Check it is "Mabel on `<pc>`
     `<date>`" and that Contains lists only a certificate; if it lists anything else, tap
     Cancel. Tap Install, enter your passcode, tap Install again, then Done.
  3. Go to Settings → General → About → Certificate Trust Settings and turn on "Mabel on
     `<pc>` `<date>`", then tap Continue.
  4. Come back here. The page goes on by itself (PAIRING-33), or tap "Continue to the secure
     app".

  It offers no "continue past the warning" on these devices, since "visit this website" does
  nothing on iPadOS 16 (#17's spike). It says "If Safari warns about the certificate, step 3
  isn't done yet." (Opened by IP, it shows PAIRING-36's note instead of the steps.)
- _PAIRING-37 (not built: they need screenshots from a real iPhone and iPad) Each of
  PAIRING-31's steps has a picture of the screen it names._
- **PAIRING-32** On Android and on a computer, the landing page leads with
  "Continue to the secure app", and says the browser will warn once: in Chrome, "Your
  connection is not private", then Advanced, then "Proceed to `<name>` (unsafe)". Below that,
  under "Stop the warning coming back", it offers "Download Mabel's certificate" with the
  steps to install and trust it on Android, Windows and macOS, and says Firefox needs its own
  setting to use it. (Picked over requiring it, as on iPhone: see "Decided here".)
- **PAIRING-33** While it shows, the landing page tries to load a small image
  from the https address every 2 seconds, the first try as it opens (PAIRING-46). When one loads (the device trusts Mabel's
  certificate, or keeps an exception from going past the warning), the page goes on to the
  https app by itself, as Continue does. It says "If nothing happens after 'visit this website',
  come back here: this page goes on as soon as the secure address works." A test serves the
  image only once a flag is set and finds the page waiting before and gone on after.
- **PAIRING-46** On opening, the landing page says only "Checking this device…", with a
  spinner, while its first try of the https address (PAIRING-33) runs. When it loads, the page
  goes on to https with the steps never shown; when it fails, or hasn't answered in 3 seconds (a
  `.local` name that doesn't resolve can hang), the steps show, and the tries every 2 seconds go
  on as before. Opened by IP (PAIRING-36), the first try is the name and then the address (an
  iPhone or iPad, the name only), and the steps (an iPhone's or iPad's note) show only when they
  have all failed. Going on gives the next page another 3 seconds before the steps come back, so
  they don't flash in while it loads; if the page is still there then, going on failed, so the
  steps show and the next try that loads, or Continue, goes on again (the tries keep on until
  the page is left). Without a script (scripts off,
  or the script blocked) the page shows the steps and no checking line: they are hidden only by
  its script, which runs in the page's head before its body is read, so they're never drawn
  before the check, and which first sets the timer that shows them again, so a script that fails
  later still shows them. The page is in the app's stock dark theme from its first paint, dark
  only (no light scheme), with the browser's bar in its background colour: the page's
  background, text, notes, links, the Continue button and the device buttons take the app's own
  colours (`styles.css`), copied, as the daemon can't import the app's CSS, with a test that
  fails when they drift, and each reads at 4.5:1 or better. Its policy is unchanged: the script
  and style by hash, images from https only. _(the maintainer, 2026-12-19: "on load, we just
  show a checking... or something with a spinner that tests if the redirect works & then
  redirects otherwise it then loads in the instructions", and "Can we colour match too to the
  stock theme, so its not a harsh white->dark colour flicker." Chosen over a permanent 301 or
  HSTS, which would strand a device that doesn't trust the certificate yet, or any device after
  a certificate reset.)_
- **PAIRING-34** The landing page picks the steps from the device it's opened on:
  iPhone and iPad (an iPad that reports itself as a Mac, with a touch screen, included),
  Android, or a computer. "Not this device? Show the steps for: iPhone or iPad · Android ·
  Computer" switches them, the button of the steps showing marked in gold.
- **PAIRING-35** Mabel's certificate is remade only by `mabel certificate reset` on the
  PC. The command asks the Mabel running on this computer through loopback, as `mabel
  pairing reset` does, and only the PC itself may ask (`isThisComputer`, as the pairing routes):
  never a device on the network, paired or not, nor a page of another site. It asks "Make a new
  Mabel's certificate? Every device will warn about Mabel until it installs the new one.
  [y/N]" unless given `--yes`; anything but yes changes nothing. Then the running Mabel makes
  a new Mabel's certificate and a new server certificate it signs (only Mabel's
  certificate while https hasn't started: the old server certificate is deleted first, and a new
  one is made at the next start), and moves each new file, written 0600, over the old one, so the
  old keys are gone from the settings folder and no copy or half-written file is left. A write
  that fails leaves the old ones whole and says so; a move that fails partway says the folder is
  only partly replaced and to run the command again; a new certificate the running Mabel
  can't serve says to restart it. A reset also clears the "couldn't start https" problem a
  certificate that couldn't be read left on Share.
  **The running server serves the new server certificate to every new connection at once, with
  no restart** (decided here, 2026-12-19); a connection already open keeps the old one until it
  closes. The command prints the new certificate's name, fingerprint and end date, that the old
  key is deleted from Mabel's settings folder, then: every phone, tablet and computer will
  warn about Mabel until it installs the new certificate (with the landing link while other
  devices may connect), and should remove the old one, by its name, since until then it trusts
  anything signed with the old key: on iPhone and iPad, Settings → General → VPN & Device
  Management, the old "Mabel on `<pc>` `<date>`", Remove Profile; on Android, Windows and
  macOS, from the certificates it was trusted in. When the old certificate's file can't be read
  it says so, with why, and names "the old Mabel certificate"; when there was none, it says
  no device has one to remove; when the new one has the same name (made the same day), it says
  to remove the one whose SHA-256 differs. An answer it can't read (another version's) says the
  certificate may have been remade and that `mabel status` shows the one in use. Reset
  pairing (PAIRING-18) doesn't touch the certificates. When Mabel's certificate has less time
  left than a new server certificate needs (825 days from an hour before the clock), `mabel
  status` and the start-up lines say, under its fingerprint: "Mabel's certificate ends on
  `<date>`, sooner than a new server certificate would: after that day no device can open the
  secure app. Make a new one with `mabel certificate reset` on this PC; every device then
  installs it again." A server certificate is then signed only up to Mabel's certificate's
  end, kept through its last 30 days rather than remade every minute, and refused, naming the
  command, once less than a day is left.
- **PAIRING-05** The address Add a device and the Connect card show is the landing page's: by the
  PC's address (PAIRING-141, FIRSTRUN-103), with the system's one https name
  (`http://<name>:<port>/`: avahi's published name on Linux, `mabel-<pc>.local` on Windows) to
  try where that doesn't open, and the name alone where the PC has no home address. On the PC's own
  page it is still the network's, never `localhost` (as NETWORK-10). https opened on the PC's other
  `.local` name redirects to the same path on the one name; https by IP isn't redirected
  (PAIRING-36).
- **PAIRING-36** The landing page opened by the PC's address, as the QR code of Add a device and of
  the Connect card opens it (`http://192.168.1.250:4310/` in an example):
  - on an iPhone or iPad, sends it to the landing page on the name in place of the steps, since
    https by IP fails on iPadOS even with the certificate trusted (#17's spike), in PAIRING-144's
    words;
  - elsewhere, tries the name's https first (PAIRING-33) and continues there when it loads,
    and otherwise continues to https by IP. Android didn't resolve `.local` while a Tailscale
    VPN was on, and Firefox for Android doesn't at all.
- **PAIRING-06** The landing page, on `http://<name>:<port>/`, reads that address's
  stored settings and carries them to the https app in the link's fragment, as moving between
  names does today. This is the address the app's name switch already moved most devices to.
  The AI key isn't among them, nor the AI address or usage limits: of the AI settings only the
  type, the model and whether there was a key go (a Claude subscription token goes as SETTINGS-18's
  note, not as a key), and the https app says the key needs typing again (SETTINGS-27). AI
  settings the web app couldn't read stay behind and the rest still go. Settings stored on any
  other http address (the IP, the other `.local` name) aren't reachable from that page. They are
  set again once on the https app, as NETWORK's move to `localhost` already accepts. The landing
  page opened by IP (PAIRING-36) carries the IP address's settings the same way, to whichever
  https address it continues to. Carried AI settings never replace AI settings the https app
  already holds (SETTINGS-27), so a carry again can't drop a key typed there: since 2026-12-19
  a carry into an address with any settings is taken not at all (PAIRING-45).
- **PAIRING-45** A `#carry=` link is taken only by an address that holds none of the
  settings it carries yet: none of the panel, map, items, missions and chat options, and no AI
  settings. Arriving at one that holds any, it changes nothing, the address is tidied all the
  same, and the page says "This address already has its own settings, so it keeps them." The
  landing page's carry (PAIRING-06) and the name switch still arrive on an address not used
  yet, which is the address they go to the first time. (Decided here, 2026-12-19, from the
  security audit's Note 3: any site the player visits could open such a link and set the app's
  display options over the player's own, the chat's hint tier included.) What it leaves: a
  site could still set them on an address where no setting was ever changed, before the landing
  page's carry gets there, and that carry would then be kept out; and an address used once
  (a panel tapped) keeps out a later landing carry whole, its AI type and model with it, which
  the landing page has by then deleted on http (PAIRING-24): they are chosen again in Settings.
  Accepted: neither is a key or an address, and Settings shows each one to change back.
- **PAIRING-24** The landing page takes the AI key out of that http address's storage
  as soon as it opens (it never travels, so it only waits there to be read), and once it has
  carried the settings to the https app, deletes the rest of the AI settings, so nothing of
  them is left on an address any page in the middle can read. Carried means the https address
  has loaded on this device (PAIRING-33) and the page has gone on to it with them: after that
  the page carries nothing again. "Continue to the secure app" tapped before then carries the
  settings but keeps them, and doesn't count them carried, since the device may turn back at
  the browser's warning. A test seeds the http address with AI settings and a key, runs the
  carry, and finds them gone there and the rest arrived on https.

### The primary, and the PC (`packages/daemon/src/pairing*.ts`)

- _PAIRING-07, PAIRING-08 and PAIRING-09 (claiming the PC from the network, its 10-minute
  window, and the PCs that never claim) are withdrawn and their ids stay unused: the PC's own
  browser is the primary on every system (the maintainer, 2026-12-18)._
- **PAIRING-10** A page whose connection is the PC itself can do all of the
  following, with no key:
  - everything a paired device can;
  - everything only the PC or the primary can (PAIRING-60): Add a device, the Devices list,
    Remove, Cancel, Factory reset;
  - everything only the PC can (PAIRING-16's PC rows).

  "The PC" means all three:
  - the connection's socket is loopback;
  - the Host is a loopback name;
  - no proxy header is present (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, any
    `Tailscale-*`).

  The request must also pass the Host allowlist and the Origin check.

  Test rows: a network socket with a Host of `localhost`; a loopback socket with a `.local`
  Host; a loopback socket carrying each proxy header; a loopback socket with a foreign Host; and
  a loopback socket with a foreign Origin. Each is refused what only the PC may do.

  _Changed 2026-12-22, the maintainer, #194: this said "the primary is the PC's own page". The
  primary is now the first device to load Mabel, from anywhere (PAIRING-59); the PC itself
  stays what these three checks say it is, and keeps its powers because the tray, `mabel
  pairing`, the Steam shortcut's page and the PC-only routes need them with no primary's page
  (decision 4). The test rows are unchanged, and the code now says so._
- **PAIRING-25** Over TLS, a change (a POST) or a `wss` upgrade is taken only with
  no Origin, or an Origin exactly `https://<host>[:port]`, scheme included. An Origin of
  `http://<same host>:<port>`, as the http landing page sends, is refused, cookie or not.
- **PAIRING-26** The device cookie is named `__Host-mabel-device` and set
  with `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/` and no `Domain` (moved here from
  PAIRING-25 on 2026-12-18, with the rest of pairing's secrets). The link's pairing code and device secrets are at least 128 bits from
  `crypto.randomBytes` (a typed code is eight digits, held by PAIRING-77's cap, not its size), and are checked in constant time against the stored hash. Wrong code
  spends from one address are slowed after a few tries. A device on https by IP (PAIRING-36)
  keeps its cookie and settings on that address, and pairs again if the IP changes. Spending a code always sets a new
  secret, and never adopts a cookie the browser already sent.
- **PAIRING-27** Add a device, the Devices list, Remove, Cancel and Reset are
  refused unless the request comes from the PC's own page (PAIRING-10): no device on the
  network manages devices, paired or not (the maintainer, 2026-12-18). A test has one row each
  for an unpaired device, a paired device, and the PC, against each route.

  _Changed 2026-12-22, the maintainer, #194: "unless the request comes from the PC's own page or
  the primary device (PAIRING-60); no other device manages devices, paired or not". The code and
  the test now take the primary, with rows for it and for a paired device that isn't it._
- **PAIRING-59** Mabel has no primary until a device
  loads it; the first device to load it becomes the primary. The device may be anywhere that can
  connect (the PC's own browser on loopback, or a phone or computer on the network over https),
  and nothing about the load needs to come from loopback. There is no key, token, code or time
  limit to earn it, however long the first load takes. What counts as a load is the app's own
  opening, which asks the PC to make it the primary (a POST to `/api/pairing/claim`, level
  anyone, PAIRING-43) when the PC says it has none; never a GET, the landing page's check of the
  https address (PAIRING-33), the certificate's download, `/healthz`, the port probe, `mabel
  status` or a plugin's asset, so a prefetch, a probe or the landing page can't take it. Over
  TLS the claim obeys PAIRING-25's Origin rule and, as the app's own page, passes the Host
  allowlist; on loopback, PAIRING-10's checks. The PC takes one claim and refuses the rest, even
  two at once (the first one the daemon handles wins, the others are ordinary unpaired devices
  and are told "Mabel already has a primary device."). The claim is written to `pairing.json`
  in the settings folder (where the devices already are, the player's own, PAIRING-22) before the
  claimant is answered: a write that fails claims nothing and the answer says so. A claim from
  the network is a device key as a pairing's (PAIRING-26) marked primary; one from the PC's
  loopback page needs no key (PAIRING-10 knows it) and records "the PC's own page". Tests: the
  first of two claims wins and the second is refused; a GET, the landing page's check and each
  probe above claim nothing; a failed write claims nothing; a foreign Origin, a foreign Host and
  a proxy header claim nothing; a primary survives a restart; the same rows hold for a claim
  from loopback and one over TLS.

  The primary device is never dropped by age: not after 400 days unseen,
  and not when the PC's clock jumps ahead at a start, since dropping it would reopen the claim to
  the next POST from anyone. Only a reset of everything takes it (PAIRING-18). A test sets the
  clock past 400 days and past a jump at start, and finds the primary device, its key and the claim
  kept while the other devices are dropped. A device that claims or pairs closes its own live
  WebSocket connections (those of its address and browser that had no key, and its own), so its
  page opens them again at its new level; a test has a phone claim after its socket opened, and
  its next socket is the primary device's.

  The app's shell makes that opening claim, so a first load of any page claims, not only
  Settings (#259); a page change in the same load asks nothing more. A test opens the app on the
  Map, on a page with no game live and on Settings, and finds one claim each, and none after a
  page change. The load's first answer decides whether it may claim: a page opened while a primary
  device exists never claims, not after a reset and a reconnect, nor when the PC's page polls and
  finds none (tests: both rows).
- **PAIRING-60** The primary does everything a paired
  device does and manages devices from its own page: Add a device, the Devices list (marking the
  primary device), Remove, Cancel and Factory reset (PAIRING-62), wherever this spec says the PC's
  own page has them (PAIRING-11, 13; the reset is the Danger zone's row, SETTINGS-422, 848, and takes the primary
  device too, as every other way of resetting does: PAIRING-62). The daemon's level for these is **primary**: the primary
  device, or the PC itself (PAIRING-10, so the tray, `mabel pairing`, `mabel status` and
  the Steam shortcut's page keep working with no primary's page). The primary's key is checked as
  a device's is (PAIRING-26) and is never taken from a cookie the browser merely sent on http. A
  removed primary can't happen (Remove of the primary is refused: it is Factory reset's job), so
  the player can't lock the primary out by one stray tap. `tests/route-levels.test.ts` has the
  level and its rows: an unpaired device, a paired device that isn't the primary, the primary,
  and the PC, against each route.
- **PAIRING-63** What a primary does **not** gain, so a
  claimed primary reaches no further than a paired device and the PC's devices: the routes with
  level PC in PAIRING-16 other than the four above stay the PC's alone: `POST /api/uninstall`,
  `POST /api/certificate/reset`, `POST /api/network` with `{ lan: true }` (NETWORK-03),
  `GET /api/problems/messages` and the fingerprint in `GET /api/network`'s answer. `GET
  /reset-pairing` stays the PC's (PAIRING-19). The test table of PAIRING-43 has each. Whether the
  primary should gain any of these is left to the maintainer (it is not decided here).
- **PAIRING-64** Where it stands names the primary device.
  `mabel status` and the start-up lines say "No primary device yet: the first device to open
  Mabel becomes it. Open `<link>`." (the link PAIRING-52 prints) or "Primary device: `<name>`"
  (a device's name as PAIRING-13, or "this PC's own browser"); the Devices list marks the primary
  device "Primary device" (PAIRING-13), or starts with "This PC" when that is the PC's own browser,
  and every other device's Share says to use the
  primary device or the PC to add one (SETTINGS-843). After a factory reset it says "No primary device yet" until a device loads
  Mabel (PAIRING-62, 65). PAIRING-20's line "This PC's own browser manages devices" becomes
  that line.
- **PAIRING-65** (decided 2026-12-22, #194, decision 7) A factory reset started on
  the PC opens the PC's browser again, as install's open does (PAIRING-47..49, 53), so the player
  is normally the one who claims (PAIRING-59). The entry points that open it: the tray's
  **Factory reset…** (TRAY-13), `mabel pairing reset` and the gaming PC's Steam shortcut
  (PAIRING-19), once the player has said Yes and the reset has been written. It opens
  `http://localhost:<port>/` (PAIRING-48) once, by the Os interface's opener (PAIRING-53). It
  follows install's rules: with no display (SSH, no `DISPLAY`, gaming mode, no opener), over SSH
  or while a game runs (PAIRING-52, 54) it opens nothing and prints the link as PAIRING-52 does
  (the CLI on its terminal, the tray's log line; the Steam shortcut's own page is already on the
  TV, so it says the same words in its page), and elevated it opens nothing (PAIRING-58). A
  reset that failed opens nothing. The page that loads is the app's first-boot screen: until it
  has claimed, it shows a notice under the bar, in these words (a draft for the maintainer to
  approve): "Mabel was reset. This device is now the primary device." once it has claimed, or,
  when another device claimed first, "Mabel was reset. Another device is now the primary
  device." Tests: each PC entry
  point opens the page once after a successful reset and none after a refused or failed one;
  no display, SSH, a game running and elevation open nothing and print the link; the first-boot
  words show for the claimer and for the one that lost. A reset started from the primary device's
  own page is PAIRING-67.
  Built 2026-12-23 for the PC's own page (#194, slice B2): the daemon keeps one in-memory flag,
  set by a reset started on the PC (the loopback route the command and the Steam page post, and
  the tray's own call) and never by the primary device's page; the PC's page asks for it once, on
  opening, on a route only the PC may use (`POST /api/first-boot`, `{ reset }`: a POST, because answering clears it), and asking
  clears it, so a restart forgets it and no device is told it. It is on no pairing view. The
  page then says who became the primary device, as above, once the PC's own view says so. The CLI
  and the tray reuse the install's opener and its facts (`hasScreen`, `elevated`, the Os's page
  opener), the tray's from its own process; a failed opener is said in Mabel's words
  (PAIRING-53). The Steam shortcut's page, already on the TV, says PAIRING-52's words under its
  own, with the PC's link and Share's, and after a few seconds loads Mabel's own page (a link
  to it too), so the PC's page claims at once. The command takes the facts as the tray does (no
  primary device), so a device that claimed in the meantime is told by the page, never "This PC is
  already set up." Elevated, the opening says "This reset runs with administrator rights, or
  isn't the account Mabel's settings belong to, so nothing was opened." and then PAIRING-52's
  words (PAIRING-58's lines, said of the reset, not "This install").
- _PAIRING-67 (not built: #251, the factory reset, builds it with PAIRING-62; split out of
  PAIRING-65 so that criterion claims only what is built) The primary device's own page's
  Factory reset: A reset started from the primary's page cannot open the PC's browser; that page shows,
  once the PC has answered, "Mabel was reset. Every device is removed, including this one.
  The next device to open Mabel becomes the primary device." with the link (the one Share gave),
  and it doesn't claim again by itself on that load, so a reset from a phone doesn't make the same
  phone the primary at once: it claims when reopened, like any device. Tests: a reset from the primary device's page opens nothing,
  shows its words with the link, and that page doesn't claim again by itself on that load._

### Adding and removing devices

- **PAIRING-11** The PC's own page has "Add a device" in Settings → Share with another device. A
  press makes a pairing code, valid 15 minutes, and opens the page of PAIRING-141, which sets the
  new device up first and then takes the code's eight digits (PAIRING-75). The https link of the
  same code is made and works, but no page shows it: only `mabel pairing` prints it (until
  2026-12-29 the page drew it as a QR code). Either half pairs that device with its own key, and
  the code is spent. A spent, cancelled or expired code pairs nothing, and the page says "That code
  didn't work. Check the eight digits, or get a new code on the PC." (PAIRING-132)
- **PAIRING-12** The pairing code never reaches the PC over http. It is in the https
  link's fragment, and the app sends it to the PC over https, then takes it out of the address
  bar.
- **PAIRING-13** The Devices list on the PC's own page lists each paired device:
  - its name (the core's summary of its browser, such as "iPad · Safari", and above it the name
    typed for it, if any: PAIRING-139);
  - "Last seen" (a time, or "Connected now").

  Below them, each pending code with its minutes left and Cancel (PAIRING-143).
- **PAIRING-14** Remove cuts the device off at once. Its open connections close,
  and its next change is refused. Its next visit finds it unpaired, with the unpaired page and nothing else (PAIRING-69).
- **PAIRING-40** A removed device finds out within a second or so, with no reload. Remove
  closes its live connection (PAIRING-14), the page connects again at once, and each time the
  connection comes back Settings asks the PC again who it is, and drops every button PAIRING-17
  keeps from an unpaired device. Settings also asks on opening, connected or not, and each time
  a pairing link pairs the page, so a device paired from a link in an open tab gets its
  buttons at once too. A read the PC refuses leaves the page unknown, offering no change. One that
  gets no answer at all (the Wi-Fi dropped for a moment) is asked again a second later, on every
  page; with none then either it keeps what the PC last said and says "The PC didn't answer. Check that
  it is on, and that this device is on its network.", never the browser's own words: what is half done on the page, a name being typed, stays, and the PC
  still refuses what a removed device tries. _(review, 2026-12-29: one lost answer closed the row
  being renamed, and the PC's page then stopped asking.)_ (Decided here, 2026-12-18,
  from the pairing review: until then it kept its buttons until Settings was opened again, and
  the PC refused each one.)
- **PAIRING-41** Remove and Reset don't stop a map build a device already started: it runs to
  its end, since the PC took the request while the device was paired. The PC's own page still
  shows the build and can cancel it. (Nor do they reach into a plugin install, update or
  removal the device asked for: each is one request the PC is already answering.) Remove doesn't undo what the device already did either (a plugin it
  installed, an update setting it changed, a plugin it hid): after removing a device you don't
  trust, look over Settings → Plugins and Updates on the PC. (Decided here, 2026-12-18, from the pairing review: a removed device can't
  start anything new, so what's running is what the PC already agreed to, and stopping it would
  need the PC to keep which device started each job for this alone.)
- **PAIRING-42** A code that pairs nothing (spent, cancelled, expired, wrong, slowed, or the PC
  out of reach) is said at the top of the page the link opened, under the bar, in the PC's own
  words (PAIRING-11's sentence for a spent, cancelled or expired code), with a × to dismiss
  it. It stays there, whichever page the player opens, until it's dismissed or a later code
  pairs this device. A pairing link opened in a tab already showing Mabel is taken too,
  though only its fragment changed. A code that pairs is said in a passing message, as
  before. (Decided here, 2026-12-18, from the pairing review: the refusal only flashed for
  2.2 seconds, so a player who looked up from the PC's screen a moment late saw nothing.)
- **PAIRING-81** A code that is refused on a device the PC already knows is not said: the device is
  paired, so there is nothing to do. When the PC doesn't say who the device is, the refusal is shown.
  And an icon added to a home screen opens Mabel's plain address, never the link it was added from
  (the manifest's `start_url`). Why: an iPad's icon added from a pairing link kept the link, so each
  opening tried the used code and said it had expired (the maintainer, 2026-12-28).
- **PAIRING-15** A paired device's key renews each time the app asks the PC who it is: on
  opening, each time its live connection comes back, and when a link pairs it (PAIRING-40). That
  answer (`GET /api/pairing`) is never cached, and it is the only one that renews the cookie: no
  other answer carries it, a file cached for a year least of all. One that hasn't connected in
  400 days, a browser limit, is unpaired, and the Devices list drops it, except the primary device,
  which never ages out (PAIRING-59). (Changed 2026-12-19,
  from the security audit's Low 2: every answer renewed it, `public, immutable` assets
  included, so a cache that keeps headers would keep the secret beside a public file.)

### What needs a paired device

- **PAIRING-16** _(Decided 2026-12-28, the maintainer, #929: "yes no pairing-token no access at all"; replaced by PAIRING-69 to PAIRING-82 in [only-paired.md](only-paired.md) when built. What follows is today's rule until then.)_ An unpaired device on https may view everything, and may change
  pins, notes, the spotlight and what other screens show, report its own page's problems, and turn
  the network switch off (NETWORK-04). These are refused to it with "Only a paired device can do
  this" (no WebSocket message does any of them today, and a future one that does is refused the
  same way):
  - every POST under `/api/plugins/`;
  - `/api/jobs/start`, `/api/jobs/cancel` and `/api/maps/delete`;
  - every POST under `/api/updates/`;
  - the pairing routes except spending a code (the rest only the PC may use: PAIRING-27).

  Who may use each, as the daemon marks it (PAIRING-43): **anyone** is any device that can
  connect, **paired** a paired device or the PC, **PC** the PC itself (PAIRING-10). _From
  2026-12-22 (#194): a fourth level, **primary**, is the primary device or the PC itself
  (PAIRING-60); the rows marked "primary (PAIRING-60)" below are that level._

  | Route or message | Who |
  |---|---|
  | Every GET but `/api/problems/messages`: packs, plugins, built maps, notices, problems, guides and their icons, updates, uninstall (`here: false` to all but the PC), network (the fingerprint only to the PC), pairing (each asker its own answer), host names, ping, the disc, `/healthz`, the certificate, the probe, `/local-assets/`, `/registry/` | anyone |
  | `POST /api/problems/page`, `/api/problems/reported` | anyone |
  | `POST /api/network` (`{ lan: false }` from anyone; `{ lan: true }` only from the PC, by its body: NETWORK-10) | anyone |
  | `POST /api/pairing/pair` (over TLS only, PAIRING-12) | anyone |
  | WebSocket: `resync`, `spotlight`, `trail`, `pin:done`, `pin:resetGame`, `pin:custom:upsert`, `pin:custom:delete`, and an old app's `auth` (ignored, PAIRING-23) | anyone |
  | `POST /api/guides`, `POST /api/guides/remove` (a guide saved makes the PC ask its site and changes the page's frame policy, GUIDES-10) | paired |
  | Every POST under `/api/plugins/` (preview, install, update, remove, auto-update, hide, check, feature, files), `/api/jobs/start`, `/api/jobs/cancel`, `/api/maps/delete` (a game's built maps, SETTINGS-690) | paired |
  | Every POST under `/api/updates/` (switch, check, install, accept) | paired |
  | `POST /api/pairing/add`, `/cancel`, `/remove`, `/reset` | PC; primary (PAIRING-60) |
  | `POST /api/pairing/claim` (PAIRING-59) | anyone, once: refused when Mabel has a primary |
  | `GET /reset-pairing` (PAIRING-19) | PC |
  | `GET /api/storage` (Settings → Storage, SETTINGS-413), `GET /api/permissions` | paired |
  | `POST /api/build-question` (whom the player said Not now to, FIRSTRUN-12; read in `GET /api/plugins`) | paired |
  | `POST /api/first-boot` (PAIRING-65), `POST /api/connect-card`, `POST /api/connect` (FIRSTRUN-04, 05): each a POST the PC alone may make, because answering clears what it tells | PC |
  | `POST /api/uninstall` (UNINSTALL-) | PC |
  | `GET /api/problems/messages` (a plugin's own words, REPORTS-26) | PC |
- **PAIRING-43** Every route and every WebSocket message says who may use it (anyone, paired,
  primary, or the PC), and the daemon refuses the rest on the route it matched, before the route runs: a
  route a later change adds isn't open because its path is new. A message refused is dropped.
  The level is checked before the route's own Origin check, so a refused device gets the
  level's refusal, and a path no route takes goes to the web app's 404.
  A test holds the whole table of PAIRING-16, so a route or message added without its level
  written there fails. (Decided here, 2026-12-19, from the security audit's Low 1: the gate was
  a list of path prefixes, and messages had none.)
- **PAIRING-44** What a plugin's code or data made, served under `/local-assets/` and
  `/registry/`, is sent with a policy that, if the file is opened as a page of its own, runs no
  script and reaches nothing: `sandbox; default-src 'none'; img-src 'self' data:; style-src
  'unsafe-inline'`. Maps and pictures still draw in the app. (Decided here, 2026-12-19, from the
  security audit's Low 3: since pairing, a script on the PC's own origin could add a device.)
- **PAIRING-89** The same files are sent with `Cross-Origin-Resource-Policy: same-origin`, on the
  file and on a 304 for it, so a page from another site open in the PC's own browser can't draw
  them and tell from whether a picture loads which games have maps built. The app and the
  guides' pictures are of the PC's own origin and still draw. (Decided here, 2026-12-28, from the
  lead's review of #940, low 5.)

  The landing page's "why it matters" (PAIRING-04) says so: "or install plugins on your PC".
- **PAIRING-17** On an unpaired device, Settings shows plugin installs, updates,
  switches and map builds unavailable, under "Only a paired device can change plugins or build
  maps. Add this device from Mabel on the PC: Settings → Share with another device → Add a
  device." It offers no button that would be refused.

### Reset

- **PAIRING-18** "Factory reset…" in the tray (TRAY-13), Factory reset in Settings' Danger zone and `mabel
  pairing reset` (on the PC, through loopback) asks first. Then it removes every paired device
  and pending code and closes their connections. The tray's item asks in a Windows message box. The
  command asks "y/N" unless given `--yes`.

  _Changed 2026-12-22, the maintainer, #194 (decisions 4 and 5): this was "Reset pairing…", which
  kept the PC's own browser the primary. It is a **factory reset**: it also removes the primary,
  and Mabel is then fresh, with no primary device, so the next device to load it becomes the
  primary (PAIRING-59). It is named "Factory reset" everywhere (the tray, the page's button, the
  command's words, the Steam page) and is not "Reset pairing". Built 2026-12-23 with PAIRING-62._
- **PAIRING-62** (decided 2026-12-22, #194) The factory reset lives with the PC and
  never needs the primary's page. Its ways in: the tray's **Factory reset…** (TRAY-13),
  `mabel pairing reset`, and the gaming PC's Steam shortcut (PAIRING-19), each through
  loopback as the PC (PAIRING-10); and **Factory reset** in Settings' Danger zone, on the
  PC's page and the primary's (PAIRING-60, SETTINGS-422, 848). It removes every device, the primary included, every pending code, and the
  primary record itself, and closes every connection (the primary's too). The write is one: if
  it fails nothing changes, every device and the primary stay, and the player is told. After it
  `mabel status` says "No primary device yet" (PAIRING-64) and the next device to load Mabel
  becomes the primary (PAIRING-59): a device that was removed finds itself unpaired, viewing
  only, and may claim like any other. The tray's message box, the command and the Steam
  page say the same words, in the app's voice (the app's popup is SETTINGS-422's): "Factory reset Mabel? Every device is removed, including
  the primary one. The next device to open Mabel becomes the primary device." (the maintainer's
  suggested text, 2026-12-22, with "primary" since PAIRING-136), with Yes and No, No the default. The app's popup asks
  with Factory reset and Cancel, Cancel the default, and one that is dismissed changes nothing. Tests:
  each of the four ways removes the primary and a paired device and leaves `pairing.json` fresh;
  a reset with no primary page open works; the popup's Cancel resets nothing; a failed write resets
  nothing; and after a reset the first of two claims wins. Every entry point does the same
  (decision 7, 2026-12-22: no narrowing); a reset started on the PC then opens the PC's browser
  (PAIRING-65).
- **PAIRING-19** A Steam shortcut "Reset Mabel pairing" on the gaming PC opens the PC's own
  Reset page in GNOME Web on the TV, which asks and resets as PAIRING-18 does (renamed "Factory
  reset Mabel", with its page's words, by the maintainer on 2026-12-22, #194; the page, its
  words and its failure page say "Factory reset" (PAIRING-62); the Steam shortcut's own name and
  `gs-reset-pairing` keep the old name until a rename that carries an installed shortcut over is
  decided), answered with
  only the keys Steam's desktop configuration gives a controller (open question 4):
  - _Replaced in Steam on 2026-12-29 by the entry that opens the app (`steam-entry.md`,
    STEAMENTRY-01)._ `install-chimeraos.sh` and the deploy still install `gs-reset-pairing`, so a
    press on the old shortcut opens this page until ChimeraOS drops it at Steam's next start, but
    no longer add the shortcut: the new entry's install marks its file (`chimera.mabel.yaml`)
    deleted, as `gs-reset-pairing shortcut remove` does. Nothing restarts Steam.
  - The shortcut opens `http://localhost:<the unit's port>/reset-pairing` in a private GNOME
    Web with its own settings, so the "Set as Default Browser?" question doesn't take the
    first press and the player's own settings are untouched; and only when the port's listener
    is Mabel's own service, so another program on the port can't fill the TV. When it
    can't (Mabel stopped, the port another program's, the service naming no port), it says
    why on the TV, in a page of its own words, and how to close it.
  - The page (`GET /reset-pairing`) is the PC's only (PAIRING-10, 43): another device, paired
    or not, gets "Only Mabel on the PC itself can do this" over https, and over plain http
    the landing page, as every path there does (PAIRING-03); nothing of what pairing holds.
    It says how many devices are paired (the primary one among them, or that this PC's own browser is
    the primary device) and codes wait (leaving out a count of none), asks PAIRING-62's question,
    "Factory reset Mabel? Every device is removed, including the primary one. The next device to
    open Mabel becomes the primary device.", and starts on "Keep them", so a stray press keeps them. Left and Up go to
    "Keep them", Right and Down to "Remove them all", Enter presses, Escape keeps. A press in
    the first half second after the page opens, shows again or the window gains focus is
    ignored. "Remove
    them all" posts PAIRING-18's own route (`POST /api/pairing/reset`); the page then says
    "Mabel was reset. Every device is removed, including the primary one. The next device to open
    Mabel becomes the primary device." (or that nothing changed, when it was
    kept or the PC refused; or, when the PC didn't answer, that it can't tell and to open the
    page again) and "To close this, press the Steam button and choose Exit
    Game." With nothing paired, no primary device and no code waiting it asks nothing.
  - Its policy allows only its own script and style (by hash) and requests to its own origin,
    and no page may frame it or keep a handle on it.

  (Decided here, 2026-12-21, from open question 4's run; the review lens read the design first.
  Until then PAIRING-19 waited on a window to ask in under gamescope.)

- **PAIRING-68** (#380, part 1) The Factory reset page answers a controller as well as keys, for
  when Steam gives the shortcut gamepad buttons and no keys (open question 4). While the page is
  visible and has the focus it reads `navigator.getGamepads()` every animation frame: the D-pad or
  the left stick (past half) moves to "Keep them" (left, up) or "Remove them all" (right, down),
  A presses the one in focus, B keeps. The keys go on working. Nothing is read while the page is
  hidden or unfocused, and nothing is sent to the controller. A button already held when the page
  loads, shows again or gains focus does nothing until it is let go, and a press in PAIRING-19's
  settle half second is ignored: the A that launched the shortcut never answers. A pad the browser
  lists late (an empty list is not a let-go) must let go of its buttons before it answers, which can
  cost the player one extra first press. A diagonal stick follows its stronger axis. B keeps
  before A is read, so A and B together keep; an A in the frame that moved the focus is dropped,
  so "Remove them all" is never pressed before its ring is drawn; with neither button in focus, A
  keeps. Its script stays allowed by hash, with no new permission. Tests (a fake `getGamepads` and
  animation frame, with the pad in any slot): the stick and the D-pad move the focus; A presses the
  focused button; B keeps; A held before the settle does nothing; a button held at load, at focus,
  at showing again or on a pad listed late needs a release first; a direction with A in one frame
  presses nothing; nothing is read while hidden or unfocused.

### Saying where it stands

- **PAIRING-20** `mabel status` asks the Mabel running on this computer, through
  loopback as `mabel pairing` does, and the daemon's start-up lines say the same. While
  other devices may connect, they give:
  - the landing link: "Set up a phone or tablet: http://`<name>`:`<port>`/", and under it
    PAIRING-36's "If that doesn't open: http://`<ip>`:`<port>`/" when the PC has a home address;
  - the https link: "The secure app: https://`<name>`:`<port>`/";
  - Mabel's certificate's fingerprint, as SHA-256 in groups of four, and the date it
    ends: "Mabel's certificate: SHA-256 `<fingerprint>`, valid until `<YYYY-MM-DD>`";
  - "This PC's own browser manages devices: `<n>` paired, `<n>` pairing codes waiting." (one
    device, one code: "1 paired", "1 pairing code waiting"); _from 2026-12-22 this line is
    PAIRING-64's, which names the primary device (#194)_;
  - the notice (PAIRING-21).

  While they can't, the lines are NETWORK-12's. When nothing answers on this computer's port,
  `mabel status` says "Mabel isn't running on this computer: nothing answered on port
  `<port>`." and exits 1.

  The fingerprint shows on the PC's own Help page too, while other devices may connect
  (SETTINGS-846): "To check a device has the right certificate, compare: `<fingerprint>`, valid until
  `<date>`". It is a check, not a step: the landing page's steps don't ask for it, and it shows
  neither there nor on another device's Help (the PC's answer to another device holds no
  fingerprint).
- **PAIRING-39** When the minute check (PAIRING-02) fails (avahi can't be asked or gives a name a
  certificate can't hold, or a new server certificate can't be made), Share with another device,
  on every device, and `mabel status` say: "Mabel couldn't check this PC's secure
  address just now, so it keeps using https://`<name>`:`<port>`/. It tries again every minute."
  The reason goes only to the PC's log. The next check that succeeds, or turning the switch
  off, takes the line away. As a refused turn-on is (NETWORK-09), it is said by the PC's answer
  to `GET /api/network`, never worked out on the device. (Decided here, 2026-12-18: a failed
  check left a working page saying nothing while the link could go stale.)
- **PAIRING-21** Behind the Connect card's "About this connection", and in the start-up lines, the
  app says (Share keeps to the short answers of Help, SETTINGS-846): "The connection is encrypted. On a device that installed Mabel's certificate,
  your browser checks it's really your PC: if it warns about the certificate there again later, don't
  continue. On one that went past the warning instead, it
  can't: that keeps out other people on your Wi-Fi who are only looking, not someone set on
  getting in. Install the certificate only from your own Wi-Fi, and only on your own devices: a
  device that trusts it would trust any site the PC signs for. A device sees nothing of Mabel until you pair it on the PC; only a paired device can open
  it, change pins and notes, or install plugins and build maps. Your AI key is never sent
  to the PC." This replaces SETTINGS-22. "Don't continue" is for a device that installed the
  certificate: on one that didn't, the browser asks again now and then with nothing wrong.
  What trusting the certificate gives away is also said where
  it is about to be done: beside every Download of the landing page, "Install it only on
  your own devices: a device that has it trusts any site this PC signs for."; and in Help, the same under
  "Android won’t open the certificate" (PAIRING-147). _(security review, 2026-12-29: the notice had left
  Share, and only the Connect card still said it; the lines moved from "Is it safe on public Wi-Fi?",
  2026-12-31)_
- **PAIRING-146** Help's "The browser says it isn’t safe" never says that a warning may be passed in
  general. In at most five lines: the warning is expected on Mabel's own page only, and why (the PC makes
  its own certificate); go on only after scanning the code on the player's own PC, on their own Wi-Fi,
  when the address is the one under the code, and nowhere else; the way past in Chrome, and that the
  device then can't check it is really the PC; that iPhone and iPad install the certificate, which on any
  device stops the warning and lets it check; and that a warning later, on a device that installed it, is
  one to stop at. The certificate to compare (PAIRING-20) is a line of its own under these, on the PC's
  own page only. _(the maintainer, 2026-12-31, of the drawing: "mock up looks good"; the limits on going
  on, and five lines: the lead)_
- **PAIRING-147** "Android won’t open the certificate" is a question of its own in Help: that is
  expected, for Android installs it from its own Settings (PAIRING-32); where: search "CA certificate",
  Install anyway, the file downloaded from Mabel's page on the player's own Wi-Fi; and only on their own
  devices, and why (PAIRING-21). Where the certificate to compare shows, it points to that line.
  _(#1347; the maintainer met it, 2026-12-31)_
- **PAIRING-148** On Android, the landing page's steps for the certificate say first that opening
  the downloaded file won't work, and that Android's own message says so ("must be installed in
  Settings"): Android 11 and later install a certificate authority only from the Settings app.
  Then come the Settings steps (search Settings for "CA certificate", as menu names differ by
  maker). "Continue to the secure app" stays first, and the page says Mabel works without the
  certificate, but the browser then can't check it's really the player's PC. _(#1347; the maintainer met it, 2026-12-31.
  Not yet read on a real Android phone.)_
- **PAIRING-149** The offline check of the landing page's first moments judges the first frame
  that has a body (something drawn inside it), never a frame drawn before the page's body is read:
  that frame has the right dark background and shows neither the checking line nor the steps,
  whatever the page does next. The first frame with a body must show the checking line and not the
  steps; a page that shows the steps first, or shows neither, still fails. A run with no frame that
  has a body fails and says so. _(#1644: the check failed once on a loaded laptop with a first
  frame of the right background and nothing shown.)_
- **PAIRING-22** The device secret, pairing codes and both certificates' private
  keys never appear in the journal, `Mabel.log`, a problem report or any answer but their
  own: a code only in Add a device's answer to the PC, a secret only in the answer that sets the
  cookie.
- **PAIRING-23** An old link's `#token=` is still stripped and a saved token
  dropped, and an old app's `{type:'auth', token}` is still taken and ignored (from SETTINGS-23,
  retired). Neither pairs anything.

### Chat on https

- **PAIRING-38** On an https page, when Chat AI's type is LiteLLM, Ollama / LM Studio or Other
  and its saved address is plain `http://`, Settings → Chat AI says under the address, as the
  address field's own note (not in red: the address may be the type's default): "This device
  opens Mabel securely (https), so it can't reach an AI server at an http:// address. Chat
  with this server from Mabel in the PC's own browser." Chat, the check of the address, the
  model list and the usage figures send nothing there. Chat says the same words, in place of a
  network error, before the usage limit and the game's state; in Settings the step stays open at
  the note, with no failed check beside it, so the words are said once.
  The PC's own page (plain http on loopback) says nothing and sends as before, and so does an
  https page whose address is the device's own loopback (`localhost`, `127.x.x.x`, `[::1]`),
  which a browser counts as secure. It doesn't ask for an https address, which SETTINGS-29
  refuses for a server of the player's own, and nothing relays (the maintainer, 2026-12-18: "I
  don't run any self-hosted AI server, I wouldn't put that as a requirement (not yet anyway)").

### Install opens the PC's own page; the first load makes the primary (#194; the opening built, the claim not)

The maintainer, 2026-12-21, on #194: "we force pairing at install time, they open the browser & on
page load its paired. issue solved, they can then add more devices from there if they wish."
Settled 2026-12-22 (above): the install opens the PC's browser, and **the first device to load
Mabel becomes the primary** (PAIRING-59), whichever device that is. There is no token, no
set-up record the install writes, and no nonce: the install only opens a page, and the page's
load is what claims. What the earlier design's token, hash file, fragment, POST presentation and
port-squatting proof (PAIRING-50, 51, 56, 57) protected, a claim only the install's page could
make, is not protected any more, by decision (the security consequence is under "Decided,
2026-12-22" above).

- **PAIRING-47** The install opens Mabel's own page, `http://localhost:<port>/`,
  in the PC's browser once, as its last step, and says so on its last screen or line: "Opening
  Mabel in your browser to set up this PC." The Windows installer's "Run Mabel now"
  (INSTALLER-05, which runs `Mabel.cmd --open`) is that step, and a silent install
  (INSTALLER-05: it runs nothing) is not: it opens nothing, and the first device to load the page
  becomes the primary (PAIRING-52); on Linux the install's own command is, when it runs in the PC's own
  desktop session as the player (PAIRING-52, PAIRING-58). It opens no other page and carries
  nothing in the address: a daemon start, an update, a restart, the tray's Open, a Start menu icon
  and the desktop icon open the page as they do now (INSTALLER-04).
  _Built for the install's own command, `mabel install-open`, which `install-chimeraos.sh`
  ends with (over SSH, so it prints). Windows' "Run Mabel now" still opens the page through the
  launcher's start (`Mabel.cmd --open`, WINDOWS-13), which doesn't yet ask PAIRING-49, 54 or 58:
  not built, because it shares that flag with the Start menu icon (INSTALLER-04) and can't be run
  here._
- **PAIRING-48** The opened address is `localhost` and Mabel's port, never
  a `.local` name, the PC's IP or an https address; the address has no path but `/` and no
  fragment. A browser that can't take it is told nothing further and the page's address is
  printed as PAIRING-52 does.
- **PAIRING-49** The install opens the page only when Mabel has no
  primary yet (PAIRING-59): a first install, or one after a Factory reset (PAIRING-62). An install
  over a PC that has one opens nothing new and changes nothing about who is paired; it says "This
  PC is already set up." and prints the page's address.
- _PAIRING-50, 51, 56 and 57 are withdrawn and their ids stay unused (the maintainer,
  2026-12-22, #194, decisions 1 and 2): the one-time token and the way it was made, presented and
  stored; the page presenting it by POST; the nonce proving the port's listener; and the token
  file's path._
- **PAIRING-52** When the install can't open a page, it opens none and prints
  the link, and the first device to load it becomes the primary, however long that takes: no time
  limit (the maintainer, 2026-12-22, decision 3). The cases are: an install over SSH (the
  gaming PC's `install-chimeraos.sh` and deploy, which run from another machine;
  `SSH_CONNECTION` or `SSH_TTY` set means no display, whatever `DISPLAY` says: under `ssh -X` an
  opener would show the page on the SSH client's screen, where `localhost` is another machine), a
  session with no `DISPLAY` and no `WAYLAND_DISPLAY`, a machine whose only session is gaming
  mode, an Os that has no opener, a game running (PAIRING-54), and a silent install. It prints, and
  says that it didn't open anything: "No screen to open Mabel on from here, so nothing was
  opened. The first device to open Mabel becomes its primary device. On this PC, open
  http://localhost:<port>/ in its browser; on another device, open <the link Share gives,
  PAIRING-05>." The second link is printed only while other devices may connect (NETWORK-12's
  lines say otherwise); on the gaming PC the Steam shortcut (PAIRING-19's) is the way to the
  page on the TV. The install exits 0: nothing opened is not a failure. The printed link has no
  secret in it (PAIRING-59's window is the consequence, under "Decided, 2026-12-22").
- **PAIRING-53** The opener is the Os interface's, one per supported OS
  and called by the install (OSDESK-01: `explorer.exe` on Windows, `xdg-open` on Linux; the
  install names neither); macOS stays unsupported and prints PAIRING-52's lines. An opener
  that fails or isn't there is not an install failure: the install prints PAIRING-52's lines,
  naming what failed in its own words (never the opener's output).
- **PAIRING-54** The install never opens a page while a game runs (the
  PC's own scan says one does: OSPROC-), since a browser over a game is what a player doesn't
  want; it prints PAIRING-52's lines instead, and the first device to load the link becomes the
  primary, however long that takes. Nothing the install opens is claimed by the install: a page
  load claims, as PAIRING-59 says.
- **PAIRING-55** Nothing leaves Mabel's own hands onto the network: the
  opened address and the install's printed lines hold no secret and go only to the PC's own browser
  and terminal. What is recorded, and where: the primary (PAIRING-59), in `pairing.json` in the
  player's settings folder (OSDIR-02), the player's own, with the devices; the install writes
  nothing of it. `mabel status` says whether there is a primary device (PAIRING-64) and no more
  (PAIRING-20). No network request of Mabel's, report, plugin or log carries more than the
  device's own name and the link (PAIRING-22 holds the keys).
- **PAIRING-58** The install never opens a page elevated. Run as root
  (uid 0), under `sudo` or `pkexec`, or as a Windows administrator elevated over the player,
  or with the settings folder owned by a different account than the session's (the opener would
  run as root and the page's load would land on the wrong account), it opens nothing, claims
  nothing and prints PAIRING-52's lines. A test has uid 0 and an owner mismatch, each opening
  nothing.
- **PAIRING-66** A Mabel paired before the primary device existed is factory-reset once (the
  maintainer, 2026-12-22, #194: "I dont care we are the only users. I'm happy you force a
  factory-reset"). On a daemon start that finds paired devices and no primary device, before anything
  listens, every device and pending code is removed and `pairing.json` is written; Mabel then
  has no primary device and the next device to load it claims (PAIRING-59), with no restriction. It
  prints one plain line, with no device name, to the console and the journal: "Mabel has a
  primary device now, so every device paired before was removed once: the first device to open
  Mabel becomes the primary device." It runs once: `pairing.json` carries a `migrated` mark, written with the reset and in
  every file written since, and the reset runs only when a file with devices and no primary device
  lacks it. So it never runs on a fresh install, never when a primary device exists, and not again
  when devices are added with no primary device yet (from the PC) or are left without one. A file that can't be written
  stops the start: nothing is served half-migrated. Tests: an old file with devices comes out
  empty with no primary device and says the line once; a fresh folder and one with a primary device are
  untouched and silent; a second start does nothing more; devices paired from the PC before any claim, and devices left with no primary device in a file marked done, survive a restart; a failed write aborts the start.
- **PAIRING-61** Nothing but a device's own load makes the primary: not the
  install, the daemon's start, an update, the tray's Open, `mabel open`, `mabel pairing`
  or `mabel status`. A PC with no primary is "fresh", the same state as after a Factory
  reset (PAIRING-62), and stays so, however long, until a device's page loads and claims
  (PAIRING-59). A test starts a daemon, restarts it, and runs `mabel status` and `mabel
  pairing`, and finds no primary. The install, an update, the tray's Open and `mabel open` have
  no code that claims (the install's opening of the page is #194's later slice), so no test runs
  them: when one is built, its test is added here.

**What stops a claim before the first load: nothing, by decision.** Under the 2026-12-21 design
the token proved that the page that loaded came from the address the install opened. The
maintainer chose, on 2026-12-22, to drop it: the first device to load wins, whoever it is. What
that means is under "Decided, 2026-12-22" above: who can reach the page (only a device that can
connect: the network switch, NETWORK-01), how long the window is (until the first load, with no
limit), who sees the printed link (anyone who can read the terminal or logs it went to, and the
link holds no secret), what the primary can do (the table in PAIRING-16, PAIRING-60's powers), and
what it can't (PAIRING-63). Factory reset from the PC removes a wrong primary
(PAIRING-62) but reopens the window, and does not stop a scripted claimer ("Not covered"
under the decisions above); the PC's browser opens at once so the player is the likely first
claimer (PAIRING-65).

## Names, and adding a device in two steps (the maintainer, 2026-12-29)

**Decided (the maintainer, 2026-12-29), from two pictures:** the Share page with nothing but its
switch, Add a device and the devices ("I dont want the help dumped here, do we have a help page"),
Add a device as a page of its own with one QR code ("much better"), the words "Primary device" for
what was only "main", and a name the player types ("can we get 'Joshuas iPhone' here?": a browser
tells no page the phone's name). The page itself is `settings.md`, SETTINGS-843 to 848.

### What a typed name sends, and to whom (`security-design.md`)

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The typed name (`givenName`, 1 to 40 characters, PAIRING-138) | whoever types it: the PC, the primary device, or a paired device for itself. **A paired device may not be the player's to trust with words**, so it is hostile text | the PC's own page (loopback), the primary device's page and that device's own page (TLS), as text; the PC's terminal, in `mabel pairing list` and `pairing main`, where an escape code could rewrite the y/N question. Nobody else (PAIRING-140) |
| The guessed kind (`name`, "iPhone · Safari") | the core, from its fixed list (PAIRING-13, 123) | the same, and always beside a typed name (PAIRING-139), so a device named "The PC" still reads "iPhone · Safari" |
| Which device is renamed (`id`, in the request) | the PC or the primary device | the PC. A paired device that is not the primary sends none: the PC takes it from the device's session (PAIRING-137) |
| The QR code of Add a device: `http://<the PC's address>:<port>/` | the core | whoever reads the screen. It holds no code: plain http could be read or rewritten on the way (PAIRING-12, 101) |
| The eight digits | the core | whoever reads the screen, typed over https (PAIRING-75, 76) |

- **PAIRING-136** The device that adds and removes others is called the **primary device** in every
  place at once: the app, the PC's answers, the terminal, the banners, the tray's log, the unpaired
  page, the README and these specs. None uses its old name, "main" and then "device". The command
  `mabel pairing main` keeps its name, as somebody may have it written down. Proved by: a scan
  of the tracked and new files for the old words (`tests/primary-device-words.test.ts`).
- **PAIRING-137** `POST /api/pairing/rename` gives a device a name. The PC and the
  primary device name any paired device, by its id. Any other paired device names itself only: the
  PC takes which one from the device's session, and a request of its that carries an id, its own
  included, is refused and changes nothing. An unpaired device is refused. An id that isn't paired
  any more is refused in those words. Proved by: route tests with a row for each asker.
- **PAIRING-138** The PC checks the name when it is saved, whatever the page checked:
  spaces at its ends are dropped, then it is 1 to 40 characters of plain text with something to
  see in it. A control character, a line break, a text-direction character or any other hidden
  character is refused, not removed, in the words "A name is 1 to 40 characters, with no line
  breaks or hidden characters." What emoji and some scripts can't be written without is kept, only where it
  does that: a joiner between two characters to see, the picker of a plain or colour picture right
  after it, the flags of England, Scotland and Wales. More than six accents piled on one letter are
  refused too: they would run over the lines around it. A name too long to be read at all gets the same words. An
  empty name takes the typed name away, and the device reads as the PC guessed it again. Proved
  by: a table of names, the escape codes of a terminal among them.
- **PAIRING-139** The typed name is kept apart from the guess, in a file of its own,
  `device-names.json` (each device's id and its name, for the player alone, written whole or not at
  all), and the guess is always shown beside it: in the devices list, in the questions
  that name a device, and in the terminal, where a quote in the name is escaped so it can't end its own. A rename changes nothing else of the device, lasts over
  a restart, and one that can't be written is refused and changes nothing. A name goes with its device: Remove, a
  factory reset and the age limit take it out of the file, and one that couldn't be taken out then goes at the next start.
  A names file that can't be read, or a name in it that breaks PAIRING-138's rule, shows the guess and
  unpairs nobody. `pairing.json` keeps the shape it had: an older Mabel reads it strictly and
  would not start on a field it doesn't know, and never opens the names. Proved by: store, command and page tests.
- **PAIRING-140** The typed name goes to the PC's page, the primary device's page, that
  device's own page and `mabel pairing`'s terminal, and nowhere else: not `mabel status`
  or the start-up lines (the PC's log keeps those), no log line, no problem report, and not to
  another paired device or an unpaired one. Proved by: tests that name a device and read each.
- **PAIRING-141** **Add a device** is a page of its own, `#settings/share/add`, in two
  numbered steps. 1, "Scan this with your phone's camera": one QR code, of the landing page by the
  PC's address (its `.local` name where the PC has none), the address under it, and in small print
  "Doesn't open? Try" the `.local` name. 2, "Type this code when it asks", "Follow the steps on
  your phone first": the eight digits, one to a box, and "Works once, for 15 minutes", which counts
  down as the PC does. Then Done.
  No code is in the QR code or in either address (PAIRING-12, 101). The page opens only on a code just made:
  its address alone makes none and shows Share. Done, a step back or leaving Settings takes the
  digits off the page; Done is itself the step back, so Back from Share doesn't return to a page
  that is over. When the code runs out while it is shown, the page goes and Share says once "That
  code ran out." The page goes too when this device may no longer add others. While the PC makes a code the button says
  "Making a code…", is dim and does nothing more; after five seconds with no answer it is itself again, with
  "The PC didn't answer…" (PAIRING-40) above it, which stays until the next press or the page is left. A code
  that comes after that is cancelled, and a code that comes after Share was left, or
  Help opened, is cancelled and opens nothing. Replaces PAIRING-11's and 115's page. Proved by: page tests and
  `tools/ui-check-add-device.mjs`.
- **PAIRING-145** A read of who is paired that began before this page's last change was answered
  (a code made, cancelled or replaced, a device removed, renamed or made the primary, a reset) says
  what the PC held before it, and is ignored: it never closes the page of a code just made nor
  brings back a removed device. Changes are counted with the reads: one that began before another's
  answer and is answered after it is not shown either, and the PC is asked again. Proved by: hook tests that answer out of order.
- **PAIRING-142** After five wrong tries (PAIRING-77) the boxes give way to "That code
  stopped working after five wrong tries." and **Make a new code**, which shows a new one and
  cancels the old, and waits for the PC as Add a device does (PAIRING-141). Proved by: a page test and a hook test.
- **PAIRING-143** A code still waiting after Done is one quiet row under the devices:
  "A code is waiting", its minutes left, and Cancel. Cancelled by a key or a controller, the focus
  goes to the nearest control above it that is still there, two cancelled quickly included, not to the top of the page. Proved by: a page test.
- **PAIRING-144** An iPhone or iPad that opens the landing page by address is told in
  plain words that one tap is left and where it goes: "One more tap: iPhone and iPad open
  Mabel by its name.", a button **Continue** to the landing page on the name, and under it
  what to check if that doesn't open. Proved by: landing page tests.

## Not in this slice

- Name constraints on Mabel's certificate (the maintainer accepted their absence,
  2026-12-18: risk a).
- Pairing over the Tailscale tier.
- On-device AI (#16), which can build on https where the browser offers WebGPU (the spike).
