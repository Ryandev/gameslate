# Pairing: https, and the devices that may change the PC

Once other devices may connect (`network-access.md`), GameSlate talks to them over https. The
PC makes its own certificate authority, GameSlate's certificate, and a server certificate it
signs; each device installs and trusts GameSlate's certificate from the http landing page (an
iPhone or iPad must; elsewhere it's offered). Any device may view. Only a **paired** device may
change what the PC runs or reads: installing, updating or removing plugins, building maps, and
updates. The **primary** is the PC's own browser (a loopback page): it pairs the others, and
always may. No device on the network manages devices. Issue #17.

Built: the certificate maker (PAIRING-28, 29), https on GameSlate's port and the landing page
(PAIRING-01..05, 30, 32..34), the address fallback (PAIRING-36), the Origin rule on TLS
(PAIRING-25), and pairing from the PC's own page: Add a device, the Devices list, Remove,
Reset, the cookie, and what needs a paired device (PAIRING-10..18, 21..23, 26, 27), and where it
stands, in `gameslate status`, the start-up lines and Share (PAIRING-20, 39), and what the
review of it asked for: a removed device dropping its buttons, work left running, and a
refused code kept on screen (PAIRING-40..42), and what the 2026-12-19 security audit asked
for: who may use each route and message, written on each (PAIRING-43), the cookie renewed only
by the app's who-am-I (PAIRING-15), plugins' files sandboxed (PAIRING-44), and a settings carry taken only by an address not
used yet (PAIRING-45), and the landing page checking the device before it shows the steps, in
the app's colours (PAIRING-46), and the gaming PC's "Reset GameSlate pairing" Steam shortcut
(PAIRING-19). Every other criterion is in italics until it is
built with its test (`README.md`).

## Decided (the maintainer, 2026-12-12, #17)

- **Step A only:** a self-signed certificate made on the PC. A certificate authority installed
  on each device (option B) gets its own ticket later, once A has proven itself. _Replaced on
  2026-12-18 (below): the PC makes a certificate authority, and the landing page installs it._
- **http stays only for a landing page.** The QR code and link use the http address, which
  always opens, and show a short "Before you continue" page: why the browser will warn about the
  certificate, how to accept it (Safari and Chrome, with pictures), why it matters (other
  devices on the Wi-Fi can't read the traffic or install plugins), and a "Continue to the secure
  app" button. Once a device has been through it, the page goes straight on to https. _The
  "how to accept it" part is replaced on 2026-12-18 (below): the page gives the steps to install
  and trust GameSlate's certificate._
- **The whole app is on https**, with pairing (a key for each device, a Devices list with
  Remove). Plugin installs and map builds need a paired device.
- **An honest notice:** the connection is encrypted, but the certificate isn't verified. That
  keeps out casual users on the network, not a determined attacker, until option B. _Since
  2026-12-18 this holds only for a device that continued past the warning; the notice says both
  (PAIRING-21)._
- **Optional:** a short fingerprint code to compare with the browser's certificate details.
  _Settled on 2026-12-18 (below): shown on the PC's own page, as an optional check._
- **The first device claims the PC** and pairs as the **primary**, with its own key in its
  browser. Claiming is open only for the first 10 minutes after GameSlate starts on the PC.
  After that, claiming again needs a restart. _Replaced on 2026-12-18 (below): the primary is
  the PC's own browser, and nothing is claimed over the network._
- **Only the primary adds devices.** "Add a device" shows a QR code with a one-time pairing code
  in the https link. The code is valid for 5 minutes and works once. Each device gets its own
  key. _Stands, with the primary now the PC's own browser._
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
  spec asked. On the gaming PC (ChimeraOS), adding a phone means opening GameSlate in the PC's
  browser on the TV (its default is GNOME Web, which runs under gamescope and is taken as the PC:
  open question 4, checked headless on 2026-12-21), or `gameslate pairing` over SSH as the
  fallback (#17, 2026-12-18).
- **Self-hosted AI on http is not a requirement.** The maintainer: "I don't run any
  self-hosted AI server, I wouldn't put that as a requirement (not yet anyway)." GameSlate
  doesn't require a self-hosted server to serve https, and doesn't relay. Once the app is on
  https, a phone or tablet can't reach a plain-http self-hosted server; the PC's own browser,
  on loopback http, still can. Chat's setup says so (PAIRING-38). This closes the open question
  on self-hosted AI.
- **Uninstalling deletes GameSlate's certificate's key.** The maintainer: "your suggestion
  sounds good". The Windows installer's uninstall and the gaming PC's removal steps delete the
  certificate authority's key, and the last page says: "On each iPhone or iPad you set up,
  remove the GameSlate profile: Settings → General → VPN & Device Management → GameSlate →
  Remove." Specified in `uninstall.md` (UNINSTALL-, INSTALLER-13). This closes the open question
  on uninstalling.
- **The tray gets "Reset pairing…"** (TRAY-13, `windows-tray.md`).
- **On Windows the first run opens the laptop's own browser**, and under pairing that browser
  is the primary (`windows-tray.md`).
- **The landing page is the steps to install GameSlate's certificate.** The maintainer asked:
  "Can the http link read like instructions prompting the user to install and trust the
  certificate before clicking the redirect link?" So the http landing page gives, for the device
  it's opened on, the steps to download GameSlate's certificate (the PC's own certificate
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
  - (b) GameSlate's certificate is downloaded over plain http, so someone on the Wi-Fi could
    swap it before it's installed.
- **The fingerprint is an optional check, not a step.** It shows on the PC's own page (and in
  `gameslate status` and the log), to compare with the certificate's details on the device. The
  landing page's steps don't ask for it.

## Decided here (2026-12-18, for review)

- **The network switch stays the outer gate.** These rules are agents' choices in
  `network-access.md` ("Decided here"), which #17's 2026-12-18 comment proposes for pairing; the
  maintainer didn't decide them. While the switch is off, nothing listens on the network, so no
  device can reach GameSlate to pair. Turning it on stays an act only the PC can do. Turning it
  off stays allowed from any device that can connect, paired or not, and it cuts every network
  connection (NETWORK-04).
- **How the gaming PC approves a device.** That comment left this "to settle when #17 is
  designed". Settled by the maintainer on 2026-12-18 (above): the PC's own browser is the
  primary; on the gaming PC that is its browser on the TV, or `gameslate pairing` over SSH.
- **A loopback page is the PC, and the PC is the primary.** It adds and removes devices,
  resets, and installs and builds, with no key. It stays on plain http: loopback never
  crosses the network, and browsers already count it as a secure context. This is how the
  Windows laptop's browser is the primary (2026-12-18), and it gives the gaming PC's "approve on
  the PC" to anything that reaches its loopback: its browser on the TV, SSH, or
  `gameslate pairing`.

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
  the PC is on, a VPN's included.** On, GameSlate takes every IPv4 address (NETWORK-02), so a
  device on the PC's tailnet reaches the landing page. It can't use the secure app: the
  certificate names only private home-network addresses and `.local` names (`certificate.ts`),
  and a tailnet's `100.64.0.0/10` address is neither, nor does `.local` resolve over it. So a VPN
  device sees that GameSlate runs and can open the landing page, nothing more, and can change
  nothing without pairing. Asked "every network, or the home network only?", the maintainer:
  "every network would be easier". Remote use stays the Tailscale tier's own design.
- **On a PC several people sign in to, every program any of them runs reaches loopback.** So
  any of them is "the PC". This is the trust boundary NETWORK-03 already has: GameSlate is the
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
- **The device key is a cookie named `__Host-gameslate-device`** (`Secure`, `HttpOnly`,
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
  - pairing codes and device secrets are at least 128 bits from `crypto.randomBytes`;
  - they are compared in constant time;
  - wrong code spends are slowed;
  - pairing always issues a new secret and never adopts a cookie the browser already sent.
- **On TLS, the Origin must be the https page itself.** A change or a `wss` upgrade over TLS is
  taken only with no Origin, or an Origin exactly `https://<host>[:port]` (the full origin,
  scheme included). Today's `fromOwnPage` compares only the host. With the shared port, the
  http landing page has the same host, and Safari and Firefox send a `SameSite=Strict` cookie
  from it, since both count as one site.
- **One https name per system.** It is avahi's published name on Linux and
  `gameslate-<pc>.local` on Windows. The landing page, Share and Add a device all use it. https
  opened on the PC's other `.local` name redirects to it, so a device's cookie and settings live
  in one place. https by IP is the one exception (PAIRING-36): it isn't redirected, because the
  device using it is one that can't resolve the name.
- **The fingerprint is shown only where an attacker can't rewrite it:** on the PC's own page
  (loopback), in `gameslate status`, and in `GameSlate.log`. It isn't shown on the http landing
  page. Whoever swaps the certificate in the middle can rewrite an http page as well, so a code
  shown there proves nothing. It is GameSlate's certificate's fingerprint (the authority's),
  which stays the same while the server certificate is remade, and which the device shows in the
  installed certificate's details.
- **GameSlate's certificate lasts 20 years** (7300 days, as public roots run: ISRG Root X1 is
  2015 to 2035). Every new one makes every iPhone and iPad install and trust a profile again, so
  it is made once and kept. Apple's 825-day limit is for server certificates only. Its private
  key never signs anything but GameSlate's own server certificates, and its path length is 0, so
  nothing it signs can sign in turn.
- **On Android and computers, Continue comes first and the certificate is offered.** The spike
  proved Chrome on Android and on a Mac go past the warning (Android by IP too), while installing
  a certificate authority there is buried in system settings whose names differ by maker and
  system, and Firefox ignores one the system trusts unless a hidden setting is on. On iPhone and
  iPad the certificate is required: Safari on iPadOS 16 can't go past the warning.
- **The steps follow the device the page is opened on**, with a way to pick another. iPadOS
  Safari reports itself as a Mac, so a "Mac" with a touch screen is taken as an iPad.
- **Add a device's pairing code stays off http.** A device that hasn't installed GameSlate's
  certificate can't open the code's https link, so Add a device also gives the landing link, to
  open first. The code never goes through the http page, whose script anyone in the middle could
  rewrite to read it (PAIRING-12).
- **https and http share GameSlate's port** (4310 by default). The first byte of a connection
  tells TLS (`0x16`) from http. The landing link and the app's link then differ only in scheme,
  the NETWORK listeners stay as they are, and there is no second port for a firewall to ask
  about.
- **The names in the server certificate:** the `.local` name avahi actually publishes
  (`chimeraos.local` today, `chimeraos-2.local` when a second ChimeraOS PC took the name first),
  GameSlate's own mDNS name (`gameslate-<pc>.local`, NETWORK-07), and the PC's IP when the
  certificate is made. The IP doesn't help an iPad (nothing works by IP there, not even a
  trusted authority's certificate), but it does Android and computers that can't resolve
  `.local`. The server certificate is remade when the avahi name or the IP changes: a device
  that trusts GameSlate's certificate notices nothing, and one that went past the warning sees
  it once more.
- **Windows has no avahi.** There the https name is `gameslate-<pc>.local`, which GameSlate
  answers itself while the switch is on. Windows resolves `.local` (the 2026-12-18 spike).
  Whether Windows publishes its own `<pc>.local` isn't something GameSlate controls, so it isn't
  relied on.
- **The switch can be turned off from the landing page's address.** `POST /api/network` with
  `{ "lan": false }` stays answered over network http as well as https. A device that never
  accepted the certificate can then still shut the network out (NETWORK-04 unchanged). It is
  the one change http takes from the network, and it only takes GameSlate off the network.
  `{ "lan": true }` over the network stays refused (NETWORK-03).
- **What an unpaired device may still change:** pins, notes, the spotlight and what other
  screens show, a page's own problem report, and turning the network switch off. These are
  everyday play on a shared screen, and the maintainer's list of what needs pairing names
  plugin installs and map builds. Everything that runs new code, fetches from the internet or
  reads new files needs a paired device:
  - every POST under `/api/plugins/`, including preview, install, update, rollback, remove,
    hide, auto-update, feature and check;
  - `/api/jobs/start` and `/api/jobs/cancel` (map builds);
  - every POST under `/api/updates/`;
  - the pairing routes, which only the PC may use, except spending a code.

## Decided here (2026-12-18, building https and the landing page, for review)

Where the criteria left a choice open, the simplest was taken:

- **The https name comes from avahi itself.** GameSlate asks avahi over D-Bus
  (`busctl --system call org.freedesktop.Avahi / org.freedesktop.Avahi.Server GetHostNameFqdn`)
  every minute, so its rename to `chimeraos-2.local` is noticed. Where there is no avahi to ask
  (Windows, macOS, a Linux without it), the https name is GameSlate's own `gameslate-<pc>.local`.
  Once avahi has given a name, avahi gone (restarting) or not answering in 5 seconds, or a name
  a certificate can't hold, fails that minute's check, said in the log, and the name and
  certificate in use stay, so devices aren't moved to the other name and back. The log says
  why; Share and `gameslate status` say only that the check failed (PAIRING-39). The address is
  the one the start-up lines already give (`getPrimaryLanIp`). An address outside a home network's ranges is left out of the server
  certificate, which still serves both names.
- **Network http is told from loopback by the connection's socket alone**, as NETWORK-11's
  loopback always was: a loopback socket gets the whole app over http, whatever its Host or
  proxy headers. So a proxy on the PC (`tailscale serve`) still reaches the app over its own
  transport, as before #17; that tier waits on its own design (above).
- **TLS is answered only while the switch is on.** Off, a TLS handshake is closed even on
  loopback, and nothing makes a certificate.
- **The files:** `tls/authority.pem` and `.key`, `tls/server.pem` and `.key` in the settings
  folder, each written 0600 through a new file moved into place. A GameSlate's certificate that
  can't be read, or is half there, stops the switch turning on, and says to restore it or remove
  the folder (saved on, GameSlate starts on this computer only and Settings says why; kept on by
  the service, the start fails): it is never remade quietly, since every iPhone and iPad would have to install it
  again. A server certificate that can't be read is remade. `<date made>` is the PC's own date.
- **The landing page is one page the daemon writes**, with its style and script inline and
  allowed by hash in its own policy, not part of the web app's build: network http then serves
  no file of the app at all. GameSlate's certificate is at `/gameslate.crt`, the probe image at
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
`GAMESLATE_REQUIRE_TOKEN` start-up line, and the comments in `access.ts`, `http/file-routes.ts` and
`game-folders/game-folders.ts`. Left: the live checks, below._

- `docs/architecture.md`: those three paragraphs, the CSP header it quotes, and "LAN HTTP/WS"
  in the diagram. The C3 table (http vs Tailscale) and the "Optional Secure Tier" in the diagram
  say the Tailscale tier is unsupported under pairing until its own design.
- `docs/specs/settings.md`:
  - SETTINGS-22 (the "unsecured" notice) is replaced by PAIRING-21's text.
  - SETTINGS-23 ("No pairing token anywhere") is retired with its tests: `server-access.test.ts`,
    `http-routes.test.ts`, `cli-commands.test.ts` (`pair`, `GAMESLATE_REQUIRE_TOKEN`),
    `appConfig.test.ts`, `usePlugins.test.tsx`, `PluginsSection.test.tsx` and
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
  `ssh -L 127.0.0.1:<free port>:127.0.0.1:4310 "$GAMESLATE_PC" 'cat > /dev/null'` the tool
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
- The sdk template's `verify-gameslate-plugin` skill ("no pairing token since GameSlate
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
  GameSlate's certificate has no certificate error, so it can also register the offline shell's
  service worker (`architecture.md`, C3); one that went past the warning can't (Chrome
  registers none on a page with a certificate error).

## Open questions

1. **Does Android Chrome resolve `.local`?** Firefox for Android doesn't, and Chrome didn't while
   the Pixel's Tailscale VPN was on (`DNS_PROBE_FINISHED_NXDOMAIN`). With Tailscale off it's
   untested. Either way the IP path (PAIRING-36) serves it; the answer only says how often.
2. _Closed by the maintainer on 2026-12-18: self-hosted AI on http is not a requirement (see
   "Decided (the maintainer, 2026-12-18)")._
3. _Closed by the maintainer on 2026-12-18: uninstalling deletes GameSlate's certificate's key
   and reminds the player to remove the profile (`uninstall.md`)._
4. _Answered on 2026-12-21, headless: **yes, GNOME Web runs under gamescope and opens
   GameSlate's own page as the PC.** The run, on the gaming PC (GNOME Web 48.3, gamescope
   3.16.9), started `epiphany --private-instance http://localhost:4310/` in a headless gamescope
   (`gamescope --backend headless -W 1280 -H 720 -- …`), the way `gs-game headless` runs a
   shortcut's command, with no Steam and no display. What showed:_
   - _the app on loopback, with Settings → Share with another device as only the PC sees it:
     GameSlate's certificate's fingerprint and "Add a device". Add a device answered with its QR
     code, and `gameslate status` then said "1 pairing code waiting", so the PC-only routes took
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

(The questions on claiming by a tap and where the fingerprint shows were settled on 2026-12-18.)

## Making the certificates (on Linux and on Windows)

Node 24 makes key pairs, signs, and parses certificates (`crypto.X509Certificate`), but it can't
write one. Windows has no openssl.

| Option | Publisher | Last publish | Weekly downloads | Install scripts | Licence | Installed, with its dependencies |
|---|---|---|---|---|---|---|
| Write the DER ourselves: Node's `generateKeyPairSync('rsa')`, the key's own SPKI export, `crypto.sign('sha256')` | the core | n/a | n/a | none | ours (MIT) | none; about 150 lines |
| `@peculiar/x509` 3.1.0 (with WebCrypto) | PeculiarVentures (7 maintainers, PKI.js's authors) | 2026-10-27 | 29.5 M | none | MIT | 15 packages, 845 KiB (`tsyringe`, `tslib` 1, eleven `@peculiar/asn1-*`) |
| `node-forge` 1.4.5 | Digital Bazaar (3 maintainers) | 2026-12-14 | 59.6 M | none | BSD-3-Clause or GPL-2.0 | 1 package, 1.7 MiB of its own crypto in JavaScript |
| `selfsigned` 5.5.0 | 2 maintainers | 2026-01-12 | 24.6 M | none | MIT | 23 packages, 5.4 MiB (`@peculiar/x509` 1.x and `pkijs` 3, `@noble/hashes`, `reflect-metadata`) |
| openssl on Linux only | the system | n/a | n/a | n/a | Apache-2.0 | none on ChimeraOS; Windows still needs one of the above, so it means two ways to make a certificate |

Figures come from `yarn npm info`, the registry, and `api.npmjs.org` for the week to 2026-12-17.

**Pick: write the DER ourselves.** The job is two fixed shapes, GameSlate's certificate (the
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
options, the parsing those packages add (CMS, CSR, PKCS#9, post-quantum) is the part GameSlate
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
| The landing page's https link (the system's one https name, the port) | the core: avahi's published name on Linux, `gameslate-<pc>.local` on Windows; the name holds the PC's hostname, which the player set | the same; the name is already on the network through mDNS |
| GameSlate's certificate (the authority's certificate: its name `GameSlate on <pc> <date>`, public key and dates; never its key), downloaded from the landing page (PAIRING-30) | the core; the name holds the PC's hostname | the same: plain http. Anyone in the middle can swap it before it's installed, a risk the maintainer accepted (risk b below) |
| The server certificate: its names, the IP, public key and dates, and GameSlate's certificate's name and key identifier as its issuer | the core; the names hold the hostname | every device that opens https, in the TLS handshake |
| The landing page's check of the https address (PAIRING-33): a GET for a small image every 2 seconds | the core | the PC over TLS; the device cookie goes with it, as with any request to that host, and the request changes nothing |
| The device cookie `__Host-gameslate-device` (a random secret) | the core | that device's browser, set only over TLS. The browser sends it to any page on that host name, the http landing page included; the PC takes it only over TLS, with an `https://` Origin or none (PAIRING-25) |
| An Add a device code, in the QR code's https link (its fragment) | the core (random, 5 minutes, once) | whoever reads the PC's screen (the camera), or the PC's own terminal (`gameslate pairing`), then the PC over TLS |
| The Devices list: each device's name, last seen, pending codes' expiry (never the codes) | the core; a **name** is made by the core from the device's own `User-Agent`, which that device controls | the PC's own page, over loopback, as text; `gameslate pairing` and `gameslate status` on the PC |
| Paired or not, for the device asking | the core | that device, over TLS |
| GameSlate's certificate's fingerprint and end date | the core | the PC's own page (`GET /api/network`'s answer to the PC only), `gameslate status` (loopback), the start-up lines, `GameSlate.log` |
| That the minute check failed (PAIRING-39), with the https link in use | the core's own words; the reason (avahi's output, a file error) stays in the PC's log | every device that opens Share, in `GET /api/network`'s answer |
| Settings carried from the landing page's http address to the https app (the URL fragment, as `hostSwitch.ts` does between names) | the player; the http page carrying them can be rewritten by anyone in the middle | the https app on the same device; of the AI settings only the type, the model and whether there was a key travel (PAIRING-06): never the key, the address or the limits, and the https app starts a self-hosted address from its default (SETTINGS-27), so a rewritten carry can't choose where the key goes. Once carried, the http address's AI settings are deleted (PAIRING-24) |
| The install's one-time token, in the address the installer opens (PAIRING-47..55): the page's address `http://localhost:<port>/#install=<token>`, its fragment | the core (random, 128 bits at least, made by the install) | the PC's own browser, through the OS's opener (a command line the PC's other accounts can list while it runs); the browser's history, which keeps the full address, fragment included, and syncs it to the player's browser account if they sync (`replaceState` doesn't remove the stored visit); then the PC over loopback, by POST body (PAIRING-51). That is why the token is single use and lives 10 minutes: a copy in a command line or a synced history is spent by then. Never the network (the sync is the player's own browser's, not GameSlate's), a plugin or a report |
| An error's text | the core's own words | the device that asked |

**Anything a plugin controls is hostile.** No field above holds plugin text. Plugins never see a
request's cookies or the pairing state: they get no request at all. Both certificates' private
keys and the device list live in GameSlate's settings folder, which no plugin may be offered
(SETTINGS-40..43). The landing page shows no game name, notice or plugin text.

**The receiver may be the plugin's author.** No pairing field goes to a plugin, its URLs, or a
report (REPORTS-) about it.

**A device being paired is not trusted yet.** Its `User-Agent` reaches the Devices list only as
the core's summary ("iPhone · Safari"), from a fixed list of words, shown as text. Anything not
on that list reads "Device".

**Risks: what the maintainer accepted, and what this doesn't stop** (said in the notice,
PAIRING-21):

- **(a) GameSlate's certificate can vouch for any site. Accepted by the maintainer on
  2026-12-18** ("Accept both risks, document but accept"). Its private key lives on the PC, and
  a device that trusts it would trust a certificate that key signed for any name, a bank's
  included. Whoever gets the key (malware on the PC, a backup of the settings folder, another
  account that can read it) can then read that device's https traffic to any site, while it's on
  a network they can reach. Name constraints (only `.local` names and private addresses) would
  narrow this; the maintainer chose not to require them. What stands in the way of getting the
  key: it is readable only by the player's account (PAIRING-02), never logged or sent
  (PAIRING-22), and offered to no plugin. Against someone who has it, nothing on the PC helps:
  only removing the profile from each device ends that device's trust (PAIRING-35 says where).
  GameSlate itself signs nothing with it but its own server certificates, and its path length of
  0 stops a certificate it signs from signing in turn; neither stops a thief signing a server
  certificate for any name.
- **(b) GameSlate's certificate is downloaded over plain http. Accepted by the maintainer on
  2026-12-18.** Someone on the Wi-Fi can swap it for their own before it's installed. The
  device would then trust theirs, with risk (a)'s reach, and they could answer for the PC's
  `.local` name with no warning at all. On an iPhone or iPad the swap can be a whole
  configuration profile under the same name (a VPN, a proxy, device management), which the
  steps' Allow, Install and passcode would install too; PAIRING-31 has the player check the
  install screen lists only a certificate. On a computer it can be any file the steps then say
  to open. The fingerprint on the PC's own page (PAIRING-20) is the
  check, and it is optional: the steps don't ask for it.
- **An old certificate after a reset.** Remaking GameSlate's certificate (PAIRING-35) deletes the
  old key from the PC, but each device keeps trusting the old certificate until its profile or
  entry is removed there. Risk (a) then holds for a copy of the old key taken before the reset.
- **Someone in the middle, on a device that continued past the warning.** Someone on the
  network can answer for the PC's `.local` name with their own certificate, or rewrite the http
  landing page to send the player to their own https page. If the player accepts that second
  warning too, the attacker's page receives the device's cookie, and they can use it on the real
  PC until the device is removed. They need no second warning to get a pairing code: if the
  warning the player went past on the first visit was already theirs, Add a device's https
  link opens their page with no warning, and its script reads the code from the fragment and
  spends it at the real PC first, pairing them. Installing GameSlate's certificate (offered
  there, and asked for before Add a device, PAIRING-11) closes this for that device, within
  risk (b).
- **Uninstalling.** Uninstalling deletes GameSlate's certificate's key (decided 2026-12-18,
  `uninstall.md`), and the last page reminds the player to remove the profile; each device
  keeps trusting it until its profile is removed.
- **The cookie on http.** The cookie can't be kept off the http landing page's requests (cookies
  ignore scheme and port). What stops a rewritten landing page using it is the PC's Origin rule
  on TLS (PAIRING-25). A browser that sent no Origin on a cross-scheme request would get past
  it; every current browser sends one on a POST and a WebSocket upgrade.
- **Unpaired devices.** Any device that can connect still sees everything, and changes pins,
  notes and the spotlight (PAIRING-16).
- **Other accounts on the PC.** Anyone signed in to the PC reaches loopback, and loopback is the
  PC (PAIRING-10).
- **Wrong codes from IPv6 privacy addresses. Accepted (2026-12-18, the pairing review).** The
  slowing of wrong codes counts by address (PAIRING-26), and a device on IPv6 can take a new
  privacy address whenever it likes, so it can step past the count. It doesn't matter: a code
  is 128 bits, lives 5 minutes and pairs once, so guessing one is out of reach at any rate a
  network allows. The count is kept as it is, a brake on a stuck script rather than the
  protection; for the same reason, its cap on addresses kept (the oldest dropped first) lets a
  device that keeps changing address wipe other addresses' counts.

## Criteria (#17: the certificate maker is built; the rest waits on wiring)

### The certificates (`packages/daemon/src/tls/`)

- **PAIRING-28** GameSlate's certificate, the certificate authority the PC makes: a new RSA 2048
  key, SHA-256, a random positive 16-byte serial, self-signed under the name it's given as its
  only common name. `basicConstraints` CA true with path length 0 and `keyUsage` keyCertSign
  alone, both critical, no EKU, and a subject key identifier (the first 20 bytes of the SHA-256
  of its public key). Valid 7300 days from an hour before the clock, to the second. Its SHA-256
  fingerprint comes in groups of four. A name a device couldn't list plainly (empty, over 64
  characters, or holding anything but letters, digits, spaces, dots and hyphens, or starting
  with a space, a dot or a hyphen, or ending with a space) is refused. (Decided 2026-12-18, #17.)
- **PAIRING-29** The server certificate GameSlate's certificate signs: a new RSA 2048 key each
  time, SHA-256, a random positive 16-byte serial, its first `.local` name as its common name,
  and GameSlate's certificate's name as its issuer. `basicConstraints` CA false and `keyUsage`
  digitalSignature and keyEncipherment, both critical; EKU serverAuth; a SAN of every `.local`
  name and address it's given; its own subject key identifier, and an authority key identifier
  equal to GameSlate's certificate's. Valid 1 to 825 whole days from an hour before the clock,
  and never past GameSlate's certificate's end. It refuses a name outside `.local`, a bad
  address or lifetime, a "GameSlate's certificate" that isn't a CA, and a key that isn't its
  own, and an address outside a home network's ranges (RFC 1918, link-local, loopback, IPv6
  unique local). Node verifies it against GameSlate's certificate, a TLS client trusting only GameSlate's
  certificate connects by each name and the address and is refused by any other name or when it
  trusts another authority, and `openssl verify -CAfile` passes where openssl is installed.
  (Decided 2026-12-18, #17.)

### https and the landing page (`packages/daemon/src/tls/`, `landing/`)

- **PAIRING-01** While other devices may connect, GameSlate answers https on its
  port, with a server certificate (PAIRING-29) signed by GameSlate's certificate (PAIRING-28),
  both made on the PC the first time they're needed:
  - GameSlate's certificate is named `GameSlate on <pc> <date made>` (`GameSlate on chimeraos
    2026-12-18`), so an old one left on a device after a reset reads differently in its list
    (two made on one day, or a swapped one, read the same: the fingerprint is what tells them
    apart). `<pc>` is the hostname with any character PAIRING-28 refuses turned into a hyphen,
    cut so the whole name fits 64 characters;
  - the server certificate is valid 825 days, and its SAN names the PC's published `.local`
    name, `gameslate-<pc>.local` and the PC's IP.

  The server sends the server certificate only, never GameSlate's certificate with it: a device
  trusts GameSlate's certificate from its own install, not from the handshake. The server takes
  TLS 1.2 or later, and on 1.2 only ECDHE key exchange, so a recorded session can't be read
  later with the key (the server certificate's keyEncipherment would otherwise allow plain RSA
  key exchange). A TLS handshake trusting only GameSlate's certificate succeeds to the `.local`
  name, and a TLS 1.1 or an RSA-key-exchange-only client is refused.
- **PAIRING-02** Both private keys are kept in GameSlate's settings folder,
  readable only by the player's account (`0600` on Linux). Neither appears in a log, a report
  or an answer. The server certificate is remade, with a new key, when its published `.local`
  name changes (avahi's rename to `chimeraos-2.local` is noticed within a minute), when the PC's
  IP changes (noticed within a minute), and 30 days before it expires. Remaking it never
  changes GameSlate's certificate, so no device installs anything again.
- **PAIRING-03** Over the network, http answers only the landing page, its own
  files, GameSlate's certificate (PAIRING-30), and `POST /api/network` with `{ "lan": false }`
  (turning the switch off, NETWORK-04). Any other path redirects to the landing page, and `/ws`
  is refused. On loopback, http answers the whole app as today (NETWORK-11).
- **PAIRING-04** The landing page, titled "Set up this device", says why it
  matters (other devices on the Wi-Fi can't read what GameSlate sends or install plugins on
  the PC, PAIRING-16) and
  gives the steps for this device (PAIRING-31, PAIRING-32, PAIRING-34). It ends with a
  "Continue to the secure app" button to the https link. On a device that already trusts
  GameSlate's certificate, or went past the warning before, the page goes straight on to https
  (PAIRING-33), without showing the steps first (PAIRING-46).
- **PAIRING-30** "Download GameSlate's certificate" on the landing page serves
  GameSlate's certificate, and only it (never a key, never the server certificate), as DER with
  `Content-Type: application/x-x509-ca-cert`, `Content-Disposition: attachment;
  filename="gameslate-<pc>.crt"` and `Cache-Control: no-store`, over http and https alike. A
  test reads it back with `X509Certificate` and finds it equal to the one that signed the server
  certificate, and finds no `PRIVATE KEY` in the answer.
- **PAIRING-31** On an iPhone or iPad the certificate is required, and the
  landing page shows these steps, numbered (their pictures are PAIRING-37):
  1. Tap "Download GameSlate's certificate". When Safari asks to allow a configuration profile
     download, tap Allow, then Close.
  2. Open Settings and tap Profile Downloaded, near the top. Check it is "GameSlate on `<pc>`
     `<date>`" and that Contains lists only a certificate; if it lists anything else, tap
     Cancel. Tap Install, enter your passcode, tap Install again, then Done.
  3. Go to Settings → General → About → Certificate Trust Settings and turn on "GameSlate on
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
  under "Stop the warning coming back", it offers "Download GameSlate's certificate" with the
  steps to install and trust it on Android, Windows and macOS, and says Firefox needs its own
  setting to use it. (Picked over requiring it, as on iPhone: see "Decided here".)
- **PAIRING-33** While it shows, the landing page tries to load a small image
  from the https address every 2 seconds, the first try as it opens (PAIRING-46). When one loads (the device trusts GameSlate's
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
- **PAIRING-35** GameSlate's certificate is remade only by `gameslate certificate reset` on the
  PC. The command asks the GameSlate running on this computer through loopback, as `gameslate
  pairing reset` does, and only the PC itself may ask (`isThisComputer`, as the pairing routes):
  never a device on the network, paired or not, nor a page of another site. It asks "Make a new
  GameSlate's certificate? Every device will warn about GameSlate until it installs the new one.
  [y/N]" unless given `--yes`; anything but yes changes nothing. Then the running GameSlate makes
  a new GameSlate's certificate and a new server certificate it signs (only GameSlate's
  certificate while https hasn't started: the old server certificate is deleted first, and a new
  one is made at the next start), and moves each new file, written 0600, over the old one, so the
  old keys are gone from the settings folder and no copy or half-written file is left. A write
  that fails leaves the old ones whole and says so; a move that fails partway says the folder is
  only partly replaced and to run the command again; a new certificate the running GameSlate
  can't serve says to restart it. A reset also clears the "couldn't start https" problem a
  certificate that couldn't be read left on Share.
  **The running server serves the new server certificate to every new connection at once, with
  no restart** (decided here, 2026-12-19); a connection already open keeps the old one until it
  closes. The command prints the new certificate's name, fingerprint and end date, that the old
  key is deleted from GameSlate's settings folder, then: every phone, tablet and computer will
  warn about GameSlate until it installs the new certificate (with the landing link while other
  devices may connect), and should remove the old one, by its name, since until then it trusts
  anything signed with the old key: on iPhone and iPad, Settings → General → VPN & Device
  Management, the old "GameSlate on `<pc>` `<date>`", Remove Profile; on Android, Windows and
  macOS, from the certificates it was trusted in. When the old certificate's file can't be read
  it says so, with why, and names "the old GameSlate certificate"; when there was none, it says
  no device has one to remove; when the new one has the same name (made the same day), it says
  to remove the one whose SHA-256 differs. An answer it can't read (another version's) says the
  certificate may have been remade and that `gameslate status` shows the one in use. Reset
  pairing (PAIRING-18) doesn't touch the certificates. When GameSlate's certificate has less time
  left than a new server certificate needs (825 days from an hour before the clock), `gameslate
  status` and the start-up lines say, under its fingerprint: "GameSlate's certificate ends on
  `<date>`, sooner than a new server certificate would: after that day no device can open the
  secure app. Make a new one with `gameslate certificate reset` on this PC; every device then
  installs it again." A server certificate is then signed only up to GameSlate's certificate's
  end, kept through its last 30 days rather than remade every minute, and refused, naming the
  command, once less than a day is left.
- **PAIRING-05** Share's QR code and Copy link carry the landing link on the
  system's one https name (`http://<name>:<port>/`): avahi's published name on Linux,
  `gameslate-<pc>.local` on Windows. On the PC's own
  page they still give the network link, never `localhost` (as NETWORK-10). https opened on the
  PC's other `.local` name redirects to the same path on the one name; https by IP isn't
  redirected (PAIRING-36). (Add a device's QR code uses the same name: PAIRING-11.)
- **PAIRING-36** Under the QR code and the link, Share says "If that doesn't open, use
  http://`<ip>`:`<port>`/" (192.168.1.250 in an example). The landing page opened by IP:
  - on an iPhone or iPad, says "On iPhone and iPad, GameSlate works only by its name" with the
    landing link on the name, since https by IP fails on iPadOS even with the certificate
    trusted (#17's spike);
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

### The PC is the primary (`packages/daemon/src/pairing*.ts`)

- _PAIRING-07, PAIRING-08 and PAIRING-09 (claiming the PC from the network, its 10-minute
  window, and the PCs that never claim) are withdrawn and their ids stay unused: the PC's own
  browser is the primary on every system (the maintainer, 2026-12-18)._
- **PAIRING-10** A page whose connection is the PC itself can do all of the
  following, with no key:
  - everything a paired device can;
  - everything the primary can, which only the PC can: Add a device, the Devices list, Remove,
    Cancel, Reset pairing.

  "The PC" means all three:
  - the connection's socket is loopback;
  - the Host is a loopback name;
  - no proxy header is present (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, any
    `Tailscale-*`).

  The request must also pass the Host allowlist and the Origin check.

  Test rows: a network socket with a Host of `localhost`; a loopback socket with a `.local`
  Host; a loopback socket carrying each proxy header; a loopback socket with a foreign Host; and
  a loopback socket with a foreign Origin. Each is refused what only the PC may do.
- **PAIRING-25** Over TLS, a change (a POST) or a `wss` upgrade is taken only with
  no Origin, or an Origin exactly `https://<host>[:port]`, scheme included. An Origin of
  `http://<same host>:<port>`, as the http landing page sends, is refused, cookie or not.
- **PAIRING-26** The device cookie is named `__Host-gameslate-device` and set
  with `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/` and no `Domain` (moved here from
  PAIRING-25 on 2026-12-18, with the rest of pairing's secrets). Pairing codes and device secrets are at least 128 bits from
  `crypto.randomBytes`, and are checked in constant time against the stored hash. Wrong code
  spends from one address are slowed after a few tries. A device on https by IP (PAIRING-36)
  keeps its cookie and settings on that address, and pairs again if the IP changes. Spending a code always sets a new
  secret, and never adopts a cookie the browser already sent.
- **PAIRING-27** Add a device, the Devices list, Remove, Cancel and Reset are
  refused unless the request comes from the PC's own page (PAIRING-10): no device on the
  network manages devices, paired or not (the maintainer, 2026-12-18). A test has one row each
  for an unpaired device, a paired device, and the PC, against each route.

### Adding and removing devices

- **PAIRING-11** The PC's own page shows "Add a device" in
  Settings → Share with another device. It shows a QR code of the https link with a new pairing
  code, valid 5 minutes, and says: "Set up the new device first: open <landing link> on it and
  follow the steps, installing GameSlate's certificate, even where it's offered rather than
  asked. Then scan this code." (Without the certificate, the code can reach a page in the
  middle: see Risks.) The landing link is the one Share gives (PAIRING-05),
  never carrying the code. Opening the link pairs that device with its own key, and the code is spent. A
  spent, cancelled or expired code pairs nothing, and the page says "This pairing code has expired
  or was used. Ask for a new one on the PC."
- **PAIRING-12** The pairing code never reaches the PC over http. It is in the https
  link's fragment, and the app sends it to the PC over https, then takes it out of the address
  bar.
- **PAIRING-13** The Devices list on the PC's own page lists each paired device:
  - its name (the core's summary of its browser, such as "iPad · Safari");
  - "Last seen" (a time, or "Connected now").

  Below them, each pending code with its minutes left and Cancel.
- **PAIRING-14** Remove cuts the device off at once. Its open connections close,
  and its next change is refused. Its next visit finds it unpaired, viewing only.
- **PAIRING-40** A removed device finds out within a second or so, with no reload. Remove
  closes its live connection (PAIRING-14), the page connects again at once, and each time the
  connection comes back Settings asks the PC again who it is, and drops every button PAIRING-17
  keeps from an unpaired device. Settings also asks on opening, connected or not, and each time
  a pairing link pairs the page, so a device paired from a link in an open tab gets its
  buttons at once too. (Decided here, 2026-12-18,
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
  pairs this device. A pairing link opened in a tab already showing GameSlate is taken too,
  though only its fragment changed. A code that pairs is said in a passing message, as
  before. (Decided here, 2026-12-18, from the pairing review: the refusal only flashed for
  2.2 seconds, so a player who looked up from the PC's screen a moment late saw nothing.)
- **PAIRING-15** A paired device's key renews each time the app asks the PC who it is: on
  opening, each time its live connection comes back, and when a link pairs it (PAIRING-40). That
  answer (`GET /api/pairing`) is never cached, and it is the only one that renews the cookie: no
  other answer carries it, a file cached for a year least of all. One that hasn't connected in
  400 days, a browser limit, is unpaired, and the Devices list drops it. (Changed 2026-12-19,
  from the security audit's Low 2: every answer renewed it, `public, immutable` assets
  included, so a cache that keeps headers would keep the secret beside a public file.)

### What needs a paired device

- **PAIRING-16** An unpaired device on https may view everything, and may change
  pins, notes, the spotlight and what other screens show, report its own page's problems, and turn
  the network switch off (NETWORK-04). These are refused to it with "Only a paired device can do
  this" (no WebSocket message does any of them today, and a future one that does is refused the
  same way):
  - every POST under `/api/plugins/`;
  - `/api/jobs/start` and `/api/jobs/cancel`;
  - every POST under `/api/updates/`;
  - the pairing routes except spending a code (the rest only the PC may use: PAIRING-27).

  Who may use each, as the daemon marks it (PAIRING-43): **anyone** is any device that can
  connect, **paired** a paired device or the PC, **PC** the PC itself (PAIRING-10).

  | Route or message | Who |
  |---|---|
  | Every GET but `/api/problems/messages`: packs, plugins, built maps, notices, problems, guides and their icons, updates, uninstall (`here: false` to all but the PC), network (the fingerprint only to the PC), pairing (each asker its own answer), host names, ping, the disc, `/healthz`, the certificate, the probe, `/local-assets/`, `/registry/` | anyone |
  | `POST /api/problems/page`, `/api/problems/reported` | anyone |
  | `POST /api/network` (`{ lan: false }` from anyone; `{ lan: true }` only from the PC, by its body: NETWORK-10) | anyone |
  | `POST /api/pairing/pair` (over TLS only, PAIRING-12) | anyone |
  | WebSocket: `resync`, `spotlight`, `trail`, `pin:done`, `pin:resetGame`, `pin:custom:upsert`, `pin:custom:delete`, and an old app's `auth` (ignored, PAIRING-23) | anyone |
  | `POST /api/guides`, `POST /api/guides/remove` (a guide saved makes the PC ask its site and changes the page's frame policy, GUIDES-10) | paired |
  | Every POST under `/api/plugins/` (preview, install, update, rollback, remove, auto-update, hide, check, feature, files), `/api/jobs/start`, `/api/jobs/cancel` | paired |
  | Every POST under `/api/updates/` (switch, check, install, accept) | paired |
  | `POST /api/pairing/add`, `/cancel`, `/remove`, `/reset`; `GET /reset-pairing` (PAIRING-19) | PC |
  | `POST /api/uninstall` (UNINSTALL-) | PC |
  | `GET /api/problems/messages` (a plugin's own words, REPORTS-26) | PC |
- **PAIRING-43** Every route and every WebSocket message says who may use it (anyone, paired,
  or the PC), and the daemon refuses the rest on the route it matched, before the route runs: a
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

  The landing page's "why it matters" (PAIRING-04) says so: "or install plugins on your PC".
- **PAIRING-17** On an unpaired device, Settings shows plugin installs, updates,
  switches and map builds unavailable, under "Only a paired device can change plugins or build
  maps. Add this device from GameSlate on the PC: Settings → Share with another device → Add a
  device." It offers no button that would be refused.

### Reset

- **PAIRING-18** "Reset pairing…" on the PC's own page, in the tray (TRAY-13) and
  as `gameslate pairing reset` (on the PC, through loopback) asks first. Then it removes every
  paired device and pending code and closes their connections. The PC's own browser stays the
  primary. The tray's item asks in a Windows message box. The command asks "y/N" unless given
  `--yes`.
- **PAIRING-19** A Steam shortcut "Reset GameSlate pairing" on the gaming PC opens the PC's own
  Reset page in GNOME Web on the TV, which asks and resets as PAIRING-18 does, answered with
  only the keys Steam's desktop configuration gives a controller (open question 4):
  - `install-chimeraos.sh` and the deploy install `gs-reset-pairing` and write ChimeraOS's
    shortcut file for it (`chimera.gameslate.yaml`), which ChimeraOS adds to Steam at Steam's
    next start: nothing restarts Steam. `gs-reset-pairing shortcut remove` marks it deleted,
    which ChimeraOS takes out of Steam the same way (the gaming PC's removal steps,
    `uninstall.md`).
  - The shortcut opens `http://localhost:<the unit's port>/reset-pairing` in a private GNOME
    Web with its own settings, so the "Set as Default Browser?" question doesn't take the
    first press and the player's own settings are untouched; and only when the port's listener
    is GameSlate's own service, so another program on the port can't fill the TV. When it
    can't (GameSlate stopped, the port another program's, the service naming no port), it says
    why on the TV, in a page of its own words, and how to close it.
  - The page (`GET /reset-pairing`) is the PC's only (PAIRING-10, 43): another device, paired
    or not, gets "Only GameSlate on the PC itself can do this" over https, and over plain http
    the landing page, as every path there does (PAIRING-03); nothing of what pairing holds.
    It says how many devices are paired and codes wait (leaving out a count of none), asks "Remove every paired device and
    pending code?", and starts on "Keep them", so a stray press keeps them. Left and Up go to
    "Keep them", Right and Down to "Remove them all", Enter presses, Escape keeps. A press in
    the first half second after the page opens, shows again or the window gains focus is
    ignored. "Remove
    them all" posts PAIRING-18's own route (`POST /api/pairing/reset`); the page then says
    "Every paired device and pending code is removed." (or that nothing changed, when it was
    kept or the PC refused; or, when the PC didn't answer, that it can't tell and to open the
    page again) and "To close this, press the Steam button and choose Exit
    Game." With nothing paired and no code waiting it asks nothing.
  - Its policy allows only its own script and style (by hash) and requests to its own origin,
    and no page may frame it or keep a handle on it.

  (Decided here, 2026-12-21, from open question 4's run; the review lens read the design first.
  Until then PAIRING-19 waited on a window to ask in under gamescope.)

### Saying where it stands

- **PAIRING-20** `gameslate status` asks the GameSlate running on this computer, through
  loopback as `gameslate pairing` does, and the daemon's start-up lines say the same. While
  other devices may connect, they give:
  - the landing link: "Set up a phone or tablet: http://`<name>`:`<port>`/", and under it
    PAIRING-36's "If that doesn't open: http://`<ip>`:`<port>`/" when the PC has a home address;
  - the https link: "The secure app: https://`<name>`:`<port>`/";
  - GameSlate's certificate's fingerprint, as SHA-256 in groups of four, and the date it
    ends: "GameSlate's certificate: SHA-256 `<fingerprint>`, valid until `<YYYY-MM-DD>`";
  - "This PC's own browser manages devices: `<n>` paired, `<n>` pairing codes waiting." (one
    device, one code: "1 paired", "1 pairing code waiting");
  - the notice (PAIRING-21).

  While they can't, the lines are NETWORK-12's. When nothing answers on this computer's port,
  `gameslate status` says "GameSlate isn't running on this computer: nothing answered on port
  `<port>`." and exits 1.

  The fingerprint shows on the PC's own Share page too, under the link: "GameSlate's
  certificate: SHA-256 `<fingerprint>`, valid until `<date>`. Optional: compare this with the
  installed certificate's details on your device." It is a check, not a step: the landing
  page's steps don't ask for it, and it shows neither there nor on another device's Share page
  (the PC's answer to another device holds no fingerprint).
- **PAIRING-39** When the minute check (PAIRING-02) fails (avahi can't be asked or gives a name a
  certificate can't hold, or a new server certificate can't be made), Share with another device,
  on every device, and `gameslate status` say: "GameSlate couldn't check this PC's secure
  address just now, so it keeps using https://`<name>`:`<port>`/. It tries again every minute."
  The reason goes only to the PC's log. The next check that succeeds, or turning the switch
  off, takes the line away. As a refused turn-on is (NETWORK-09), it is said by the PC's answer
  to `GET /api/network`, never worked out on the device. (Decided here, 2026-12-18: a failed
  check left a working page saying nothing while the link could go stale.)
- **PAIRING-21** Under the link and the QR code, and in the start-up lines, the
  app says: "The connection is encrypted. On a device that installed GameSlate's certificate,
  your browser checks it's really your PC. On one that went past the warning instead, it
  can't: that keeps out other people on your Wi-Fi who are only looking, not someone set on
  getting in. Install the certificate only from your own Wi-Fi, and only on your own devices: a
  device that trusts it would trust any site the PC signs for. Any device on your Wi-Fi can see what GameSlate shows and change pins and notes; only
  devices you pair can install plugins or build maps. If your browser warns about the
  certificate again when you didn't change anything, don't continue. Your AI key is never sent
  to the PC." This replaces SETTINGS-22.
- **PAIRING-22** The device secret, pairing codes and both certificates' private
  keys never appear in the journal, `GameSlate.log`, a problem report or any answer but their
  own: a code only in Add a device's answer to the PC, a secret only in the answer that sets the
  cookie.
- **PAIRING-23** An old link's `#token=` is still stripped and a saved token
  dropped, and an old app's `{type:'auth', token}` is still taken and ignored (from SETTINGS-23,
  retired). Neither pairs anything.

### Chat on https

- **PAIRING-38** On an https page, when Chat AI's type is LiteLLM, Ollama / LM Studio or Other
  and its saved address is plain `http://`, Settings → Chat AI says under the address, as the
  address field's own note (not in red: the address may be the type's default): "This device
  opens GameSlate securely (https), so it can't reach an AI server at an http:// address. Chat
  with this server from GameSlate in the PC's own browser." Chat, Test, the model list and the
  usage figures send nothing there. Chat says the same words, in place of a network error,
  before the usage limit and the game's state; in Settings, Test answers "Not sent: see the note
  under Address." and the model field shows no "No model list" line, so the words are said once.
  The PC's own page (plain http on loopback) says nothing and sends as before, and so does an
  https page whose address is the device's own loopback (`localhost`, `127.x.x.x`, `[::1]`),
  which a browser counts as secure. It doesn't ask for an https address, which SETTINGS-29
  refuses for a server of the player's own, and nothing relays (the maintainer, 2026-12-18: "I
  don't run any self-hosted AI server, I wouldn't put that as a requirement (not yet anyway)").

### Install opens the PC's own page, paired (#194; not built)

The maintainer, 2026-12-21, on #194: "we force pairing at install time, they open the browser & on
page load its paired. issue solved, they can then add more devices from there if they wish."

**Premise to read first.** Since 2026-12-18 the PC's own page is the primary with no key
(PAIRING-10): nothing is claimed, so "paired at install" can't be a claim that someone wins or
loses. What install can do is put the PC's page in front of the player at the moment it
matters, show that the PC is set up, and put Add a device within reach. The criteria below
keep PAIRING-10 as it stands and add a **set-up record** (the PC's page has been opened by its
install) and a **token** that earns it. Whether the primary should instead become a real
credential is the first open decision (commit message, #194), and these criteria change if it
is.

- _**PAIRING-47** (not built: #194) The install opens GameSlate's own page, `http://localhost:<port>/`,
  in the PC's browser once, as its last step, and says so on its last screen or line: "Opening
  GameSlate in your browser to set up this PC." The Windows installer's "Run GameSlate now"
  (INSTALLER-05, which runs `GameSlate.cmd --open --setup`) is that step, and a silent
  install (INSTALLER-05: it runs nothing) is not: it opens nothing and mints nothing, and the
  player sets up from the PC's page as after PAIRING-54; on Linux the install's own command is,
  when it runs in the PC's own desktop session as the player (PAIRING-52, PAIRING-58). Nothing else opens it
  with the token: not a daemon start, an update, a restart, the tray's Open, a Start menu icon
  or the desktop icon (`GameSlate.cmd --open`, INSTALLER-04, never `--setup`), or the install's own reruns that found a set-up record (PAIRING-49)._
- _**PAIRING-48** (not built: #194) The opened address is the loopback page only: `localhost`
  and GameSlate's port, never a `.local` name, the PC's IP, or an https address; the address
  has no path but `/`. A browser that can't take it is told nothing further and the page's
  address is printed as PAIRING-52 does._
- _**PAIRING-49** (not built: #194) The install opens the page, and mints a token, only when
  this PC has no set-up record yet: a first install, or a reinstall after the settings were
  removed or the record was cleared by Reset (PAIRING-18, which keeps the PC the primary but
  clears the record, so the next install may set it up again). An install over a PC that has
  the record opens nothing new, mints no token, and changes nothing about who is paired; it
  says "This PC is already set up." and prints the page's address._
- _**PAIRING-50** (not built: #194) The token is made by the install's own process (the
  `--setup` run, PAIRING-57), at least 128 bits from `crypto.randomBytes`, carried only in the
  opened address's fragment (so it never reaches a request line, the daemon's log, `Referer` or
  the journal) and in the opener's argument, and the daemon keeps only its hash. It is valid for 10 minutes and works once: the first time the page presents it over
  loopback it is spent, whoever presents it, and a second presenting is refused with PAIRING-42's
  "expired or was used" words. It is checked in constant time. Wrong tries are slowed as PAIRING-26 slows
  codes, but the slowing only delays the answer to a wrong token and never refuses a correct one:
  every loopback presenter shares one address, so a stray or hostile local page's wrong tries
  must not lock the install's own page out. It is never in `gameslate status`, the start-up lines, `GameSlate.log`
  or a report (PAIRING-22)._
- _**PAIRING-51** (not built: #194) On load, the opened page presents the token to the PC
  by POST body, to one route that is PC-only (PAIRING-43), never in a query string, a path or a
  header the daemon logs, over loopback and through the page's own origin only (PAIRING-10's
  checks, PAIRING-25's Origin rule). `tests/route-levels.test.ts` has the route's row (the PC),
  and a test presents a token and a wrong one and reads the route's log lines and the
  daemon's log for any trace of either: a valid token writes the set-up record, the page takes the token out of the
  address bar (PAIRING-12's way) and says "This PC is set up. Add a phone or tablet from
  Settings → Share with another device → Add a device, whenever you like." A network device,
  a request with a proxy header, a foreign Host or Origin, or a page of another site cannot
  present it: the PC-only level (PAIRING-43) is on the route, and a test has the same rows as
  PAIRING-10 plus a spent token, an expired token and a wrong token. An opened page with a bad
  token still loads GameSlate, as the PC, and says "This PC wasn't set up by its install. Open
  Settings → Share with another device." Nothing is lost: the PC's page can do all it did._
- _**PAIRING-52** (not built: #194) With no display to open a page on, the install doesn't try
  to open one and doesn't mint a token. "No display" is: an install over SSH (the gaming PC's
  `install-chimeraos.sh` and deploy, which run from another machine; `SSH_CONNECTION` or
  `SSH_TTY` set means no display, whatever `DISPLAY` says: under `ssh -X` an opener would show
  the token's page on the SSH client's screen, where `localhost` is another machine), a session with no
  `DISPLAY` and no `WAYLAND_DISPLAY`, a machine whose only session is gaming mode, or an Os
  that has no opener. It prints, and says that it didn't open anything: "No screen to open
  GameSlate on from here, so nothing was opened. On this PC, open http://localhost:<port>/ in
  its browser. To pair a phone or tablet, use Settings → Share with another device → Add a
  device, or run `gameslate pairing` over SSH." On the gaming PC the Steam shortcut
  (PAIRING-19's) is the way to the page on the TV. The install exits 0: no display is not a
  failure._
- _**PAIRING-53** (not built: #194) The opener is the Os interface's, one per supported OS
  and called by the install (OSDESK-01: `explorer.exe` on Windows, `xdg-open` on Linux; the
  install names neither); macOS stays unsupported and prints PAIRING-52's lines. An opener
  that fails or isn't there is not an install failure: the install prints PAIRING-52's lines,
  naming what failed in its own words (never the opener's output), and revokes the token it
  minted at once (PAIRING-57), so no token outlives an open that failed._
- _**PAIRING-54** (not built: #194) The install never opens a page while a game runs (the
  PC's own scan says one does: OSPROC-), and the daemon never starts the opener with a token:
  it runs only from the install's own process (the daemon's own first-start open, INSTALLER-04,
  carries none). Before it mints anything the install checks for a game, a display (PAIRING-52)
  and an opener (PAIRING-53); if any is missing it mints no token, since nothing would present
  it. It prints PAIRING-52's lines instead; the address it prints holds no token, so a later
  open is the "wasn't set up by its install" page of PAIRING-51, and the player can set up
  from there._
- _**PAIRING-55** (not built: #194) Nothing leaves GameSlate's own hands onto the network: the
  opened address, the token, the set-up record and the install's printed lines are the PC's
  own, sent only to the PC's own browser and the daemon on loopback. The PC's browser keeps the
  opened address, token included, in its history, and syncs it if the player syncs: GameSlate
  can't remove that (`replaceState` doesn't remove the stored visit), so it keeps the token
  short-lived, single use and revoked when unused (PAIRING-50, PAIRING-57), and a token found
  in history is dead. No network request of GameSlate's, report, plugin or log carries the
  token (PAIRING-22 holds it). `gameslate status` says "This PC was set up by its install" or
  "This PC hasn't been set up yet", and no more (PAIRING-20)._
- _**PAIRING-56** (not built: #194) Before the install opens the page it proves, over
  loopback, that the listener on the port is its own daemon: the daemon answers a PC-only
  request (PAIRING-43) with the nonce the install wrote (PAIRING-57), and the install compares
  it in constant time. A listener that doesn't answer it (another account's process, another
  program, an old GameSlate that knows no nonce) is a foreign listener: the install opens
  nothing, mints and keeps no token, and prints PAIRING-52's lines with "something else is
  using port <port>" in its own words. This holds for INSTALLER-04's "opens that one's page"
  too, whenever the open carries a token; and a test has a foreign listener on the port, a
  daemon that answers wrongly, and the daemon that answers rightly._
- _**PAIRING-57** (not built: #194) The token's path, by name. The one process that mints it
  is the install's own `GameSlate.cmd --open --setup` run (Windows: Finish, INSTALLER-05; Linux:
  the install command), a short-lived process of the player's. It makes the token and a
  nonce, writes only their hashes and the nonce, with the token's end time, to a file in the
  player's settings folder (OSDIR-02) made 0600 (on Windows, readable by the player alone),
  tells the daemon to read it, and opens the page. The daemon is started by that run when none
  runs; one that runs already (a Linux `gameslate.service` too) is told over its IPC endpoint
  (OSDIR-05, the player's own), which carries no token, only "read the set-up file". The
  daemon reads the file and deletes it at once, keeping the hash in memory. A file that is not
  0600 or not the player's own is not read, and is deleted. The token itself is never on a
  command line of GameSlate's own processes (the `--setup` run and the daemon take none; the
  one place a command line holds it is the opener's argument, the address, which the notes'
  receivers row names), never in the file, the IPC message, the environment or a log. If the open fails or
  is refused, the run tells the daemon to forget the token (and deletes the file if unread),
  so a token nothing will present is not left live._
- _**PAIRING-58** (not built: #194) The install never opens a page elevated. Run as root
  (uid 0), under `sudo` or `pkexec`, or as a Windows administrator elevated over the player,
  or with the settings folder owned by a different account than the session's (the record would
  land on the wrong account, and the opener would run as root), it prints PAIRING-52's lines and
  mints nothing. A test has uid 0 and an owner mismatch, each opening nothing and writing no
  token file._

**What stops another account or a web page claiming first (the design, for the maintainer's
choice).** Under PAIRING-10 there is nothing to claim, so what is protected is the set-up record
and a clean first screen, not the PC's powers. The threat, by the notes above:
another account on the PC reaches loopback and is the PC already ("Other accounts on the PC"
below; accepted), so it could already open the page and add a device; and a web page in the
player's browser can't pass PAIRING-10's Host and Origin checks. What the token proves is narrower: a page that **loads with the token** came
from the address the install opened, so it tells that page from a web page or a stray load,
which don't have it. It does not tell it from another account on the PC: the opener's argument
shows in `/proc/<pid>/cmdline` on Linux while it runs, and a non-browser client sets any
Origin, and that account is the PC already (above). Recommended: a one-time token in the fragment, as above, single use, 10 minutes,
loopback only. Alternatives: (1) no token, the record is written on the first loopback load
after install: simpler, but another account's browser opening the page first writes it; (2)
the token in the query string: simpler for an opener, but it reaches the daemon's request log
and `Referer`; (3) a code printed in the terminal for the player to type: stronger for a
shared PC, but it fails the "they open the browser and it's paired" the maintainer asked for;
(4) a real primary credential (a cookie as `__Host-gameslate-device`, on loopback http it
can't be `__Host-` and `Secure`): this reverses the 2026-12-18 "PC's own browser is the primary,
no key" decision and needs the claim story this spec withdrew (PAIRING-07..09).

## Not in this slice

- Name constraints on GameSlate's certificate (the maintainer accepted their absence,
  2026-12-18: risk a).
- Renaming a device.
- A code typed on a phone instead of a QR code.
- Pairing over the Tailscale tier.
- On-device AI (#16), which can build on https where the browser offers WebGPU (the spike).
