# Pairing: https, and the devices that may change the PC

Once other devices may connect (`network-access.md`), GameSlate talks to them over https, with
a certificate it makes on the PC. Any of them may view. Only a **paired** device may change
what the PC runs or reads: installing, updating or removing plugins, building maps, and updates.
The **primary** device pairs the others. A loopback page (the PC's own browser) is the PC
itself: it always may. Issue #17.

Nothing here is built yet. Every criterion is in italics until it is built with its test
(`README.md`).

## Decided (the maintainer, 2026-12-12, #17)

- **Step A only:** a self-signed certificate made on the PC. A certificate authority installed
  on each device (option B) gets its own ticket later, once A has proven itself.
- **http stays only for a landing page.** The QR code and link use the http address, which
  always opens, and show a short "Before you continue" page: why the browser will warn about the
  certificate, how to accept it (Safari and Chrome, with pictures), why it matters (other
  devices on the Wi-Fi can't read the traffic or install plugins), and a "Continue to the secure
  app" button. Once a device has been through it, the page goes straight on to https.
- **The whole app is on https**, with pairing (a key for each device, a Devices list with
  Remove). Plugin installs and map builds need a paired device.
- **An honest notice:** the connection is encrypted, but the certificate isn't verified. That
  keeps out casual users on the network, not a determined attacker, until option B.
- **Optional:** a short fingerprint code to compare with the browser's certificate details.
- **The first device claims the PC** and pairs as the **primary**, with its own key in its
  browser. Claiming is open only for the first 10 minutes after GameSlate starts on the PC.
  After that, claiming again needs a restart.
- **Only the primary adds devices.** "Add a device" shows a QR code with a one-time pairing code
  in the https link. The code is valid for 5 minutes and works once. Each device gets its own
  key.
- **The primary manages devices:** a Devices list (name, last seen) with Remove, which cuts the
  device off at once and closes its connection. Pending codes are listed too, and can be
  cancelled.
- **Reset on the primary** removes every device and pending code, clears the primary's own key,
  and returns the PC to unclaimed.
- **Reset on the PC itself**, for when the primary is lost: an SSH command and a Steam shortcut
  now. On Windows it is also an item in the tray.
- **The address is `<hostname>.local` (mDNS), not the IP.** The device keys and the certificate
  are tied to that name, so a router handing out a new IP doesn't unpair every device. Where a
  browser can't resolve `.local`, fall back to the IP with a note.

## Decided (the maintainer, 2026-12-18)

- **The tray gets "Reset pairing…"** (TRAY-13, `windows-tray.md`).
- **On Windows the first run opens the laptop's own browser**, and under pairing that browser
  is the primary (`windows-tray.md`).

## Decided here (2026-12-18, for review)

- **The network switch stays the outer gate.** These rules are agents' choices in
  `network-access.md` ("Decided here"), which #17's 2026-12-18 comment proposes for pairing; the
  maintainer didn't decide them. While the switch is off, nothing listens on the network, so no
  device can reach GameSlate to pair. Turning it on stays an act only the PC can do. Turning it
  off stays allowed from any device that can connect, paired or not, and it cuts every network
  connection (NETWORK-04).
- **How a PC with no screen approves a device.** That comment left this "to settle when #17 is
  designed". This design's answer: the primary adds devices with Add a device, and the PC
  itself, through loopback, can do everything the primary can (below).
- **A loopback page is the PC, and it can do everything the primary does.** It adds and removes
  devices, resets, and installs and builds, with no key. It stays on plain http: loopback never
  crosses the network, and browsers already count it as a secure context. This is how the
  Windows laptop's browser is the primary (2026-12-18), and it gives the gaming PC's "approve on
  the PC" to anything that reaches its loopback: SSH, or `gameslate pairing`.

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
- **On a PC several people sign in to, every program any of them runs reaches loopback.** So
  any of them is "the PC". This is the trust boundary NETWORK-03 already has: GameSlate is the
  player's own PC. It is said here, not fixed.
- **Narrowed outside this spec (#46, 2026-12-18):** NETWORK-03 used to check only the socket,
  so a proxy on the PC (`tailscale serve`) could turn the switch on from the network. It now asks
  `isThisComputer` (`packages/daemon/src/access.ts`): socket, Host and no proxy header, the rule
  this spec uses for "the PC". That stops a proxy that says it is one (`X-Forwarded-*`,
  `Forwarded`, `Via`, `Tailscale-*`). A forwarder that says nothing (a TCP forward such as
  `ssh -L`, an nginx `proxy_pass` that rewrites Host to loopback) still looks like the PC to a
  tool with no Origin: the same "any program on the PC is the PC" boundary as above.
- **The 10-minute claim is only for a PC with no screen of its own**, the one whose service sets
  `GAMESLATE_NETWORK_ACCESS=always`. Anywhere else, the PC's own browser is already the primary
  (above), so another device joins only through Add a device. A network claim there would only
  open a 10-minute race with no benefit. The rule follows that setting, not the operating
  system.
- **Claiming is a tap ("Claim this PC"), not a side effect of opening the page.** The
  2026-12-12 design says the first device to open GameSlate claims it. A tool's page load
  (`tools/ui-check.mjs`), or a guest's phone opening the link in the first ten minutes, would
  take the PC silently. So the PC must be claimed on purpose, and `gameslate status` says by
  which device.
- **A reset from the primary doesn't reopen claiming.** Claiming needs a restart, or a reset on
  the PC itself, which opens a fresh 10 minutes as a restart would. Otherwise a reset on the
  primary would start a race on the Wi-Fi.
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
  most 400 days, so the PC renews it on each visit.
- **Secrets:**
  - pairing codes and device secrets are at least 128 bits from `crypto.randomBytes`;
  - they are compared in constant time;
  - wrong code spends are slowed;
  - claiming or pairing always issues a new secret and never adopts a cookie the browser
    already sent.
- **On TLS, the Origin must be the https page itself.** A change or a `wss` upgrade over TLS is
  taken only with no Origin, or an Origin exactly `https://<host>[:port]` (the full origin,
  scheme included). Today's `fromOwnPage` compares only the host. With the shared port, the
  http landing page has the same host, and Safari and Firefox send a `SameSite=Strict` cookie
  from it, since both count as one site.
- **One https name per system.** It is avahi's published name on Linux and
  `gameslate-<pc>.local` on Windows. The landing page, Share and Add a device all use it. https
  opened on any other of the PC's names (the IP, the other `.local` name) redirects to it, so a
  device's cookie and settings live in one place.
- **The fingerprint is shown only where an attacker can't rewrite it:** on the PC's own page
  (loopback), in `gameslate status`, and in `GameSlate.log`. It isn't shown on the http landing
  page. Whoever swaps the certificate in the middle can rewrite an http page as well, so a code
  shown there proves nothing. The landing page's script carries the current fingerprint, unshown,
  only to tell when the certificate has changed (PAIRING-04).
- **https and http share GameSlate's port** (4310 by default). The first byte of a connection
  tells TLS (`0x16`) from http. The landing link and the app's link then differ only in scheme,
  the NETWORK listeners stay as they are, and there is no second port for a firewall to ask
  about.
- **The names in the certificate:** the `.local` name avahi actually publishes (`chimeraos.local`
  today, `chimeraos-2.local` when a second ChimeraOS PC took the name first), GameSlate's own
  mDNS name (`gameslate-<pc>.local`, NETWORK-07), and the PC's IP when the certificate is made.
  The certificate is remade when the avahi name changes, never just for a new IP. A new
  certificate makes every device accept the warning again, and the `.local` link keeps working
  across new IPs. The Android question below may change the IP rule.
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
  - the pairing routes.

## What this replaces (sweep it in the same change that builds it)

**Decided (the maintainer, 2026-12-12): "GameSlate stays http only, with no pairing token"**
(`docs/architecture.md`) is replaced over the network by this spec. On loopback it stands:
plain http, no key. Its "trusts the home network" threat model and its "Accepted until #17"
paragraph go too. Sweep:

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
    player's own" (see the open question on self-hosted AI).
- `docs/specs/network-access.md`:
  - NETWORK-09 and NETWORK-14 (what Share shows).
  - NETWORK-10 (the link today is the IP first; under pairing it is the http landing link on the
    `.local` name).
  - The "Pairing (#17) is the switch's next step" paragraph.
- `docs/specs/windows-tray.md`:
  - TRAY-13 is built (PAIRING-18). Its text becomes "removes every paired device and pending
    code"; "returns the PC to unclaimed" doesn't apply on Windows, which never claims.
  - TRAY-02's "the same address its QR code gives" and the security table's "the daemon's own
    LAN address" become `http://localhost:<port>/`, which the code already opens (NETWORK-11).
  - The table's "the three menu ids" row gains the fourth, Reset pairing, with its message box.
- `README.md` Install step 4 (the "unsecured plain http" text), and `packages/daemon/src/cli-commands.ts`
  (`pair` says there is no pairing).
- `.claude/agents/review-security.md` (its "plain http with no pairing token" premise), and the
  `security-audit` skill (its trust model, and its lines on no token and the journal's links).
- `tools/ui-check.mjs` and `tools/ui-check-network.mjs`. A live check against the PC over the
  network lands on the landing page, so it goes through an SSH tunnel to loopback, or a device
  the check pairs from loopback.
- The sdk template's `verify-gameslate-plugin` skill ("no pairing token since GameSlate
  2026-12-12"): it opens `localhost`, which stays open. Reword it and sync it with
  `yarn plugins:claude --write`.

## Open questions (the 2026-12-18 spike; the maintainer's iPad and phone haven't opened it yet)

1. **Does iOS keep a `wss` connection after the certificate warning is accepted?**
   - Yes: step A works on iOS as written.
   - No: an iPhone or iPad can't stream the live game after accepting. A fallback over https
     (server-sent events, if Safari allows those where it refuses `wss`) needs its own design,
     or iOS goes straight to option B (a certificate authority installed as a profile). The
     https page, Add a device and the landing page's Safari pictures wait on the answer.
2. **Does Android Chrome resolve `.local`?**
   - Yes: the QR code carries the name everywhere.
   - No: on Android the QR code carries the IP, with a note (the 2026-12-12 fallback). The
     certificate must then cover the current IP and be remade when the IP changes, so every
     device accepts the warning again after the router hands out a new address. A router
     reservation (the README's step) becomes the advice.
3. **After the warning is accepted, is the page a secure context, and is WebGPU offered?**
   - Secure, with WebGPU: #16 (on-device AI) can build on step A, and so can the wake lock and
     `crypto.randomUUID` the app polyfills today.
   - Secure, without WebGPU: #16 waits for option B. The rest still gains.
   - Not secure: step A brings encryption and pairing only, and #16 waits for B.

   Either way, Chrome registers no service worker on a page with a certificate error, so the
   offline shell (`architecture.md`, C3) waits for B.
4. **A self-hosted AI server on http** (Ollama, LM Studio, LiteLLM or Other on the LAN) can't be
   reached from an https page: browsers block http requests from https pages (mixed content).
   - The player's server serves https: SETTINGS-29's https refusal for those types is lifted.
   - Or chat with a self-hosted server works only on the PC's own (loopback) page.

   My pick is the first, with Chat AI's setup saying the server needs https. It is listed
   because it changes SETTINGS-29, a decided rule, and a working setup today.

## Questions for the maintainer (this design reverses two 2026-12-12 decisions)

1. **Claiming GameSlate on the gaming PC.** Your 2026-12-12 design says the first device to open
   GameSlate in the 10 minutes after it starts becomes the primary, the one that adds the
   others. This spec instead shows "Claim this PC" and claims only when tapped. The reason: a
   guest's phone opening the link, or our own check tools loading the page, in those first
   minutes would otherwise take the PC without anyone choosing to. Answer "tap" (this spec) or
   "first open" (as decided).
2. **The certificate code on the "Before you continue" page.** On 2026-12-12 you listed, as
   optional, a short code on that page to compare with the browser's certificate details. This
   spec shows it only on the PC's own GameSlate page, in `gameslate status` and in the log. The
   reason: that page is plain http, so whoever fakes the certificate can change the code on it
   too, and a matching code would prove nothing. Answer "PC only" (this spec) or "on the page
   too".

## Making the certificate (on Linux and on Windows)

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

**Pick: write the DER ourselves.** The job is one fixed shape:

- version 3, a random 16-byte serial;
- `sha256WithRSAEncryption`;
- a subject equal to the issuer;
- `notBefore` and `notAfter`;
- the SPKI exactly as `KeyObject.export({ type: 'spki', format: 'der' })` gives it;
- the SAN (`dNSName`, `iPAddress`), EKU `serverAuth`, `basicConstraints` CA false, and
  `keyUsage` digitalSignature and keyEncipherment.

That is a handful of DER types (SEQUENCE, INTEGER, OID, UTCTime, UTF8String, BIT STRING,
OCTET STRING, context tags), which is `code-quality.md`'s "a few lines we could write". It runs
the same on both systems with no dependency to vet, update or audit. Node checks it:

- `new X509Certificate(der)` must parse it, `checkHost` and `checkIP` must match every name,
  `verify(publicKey)` must pass, and the dates must read back;
- a real TLS handshake in a test (`tls.connect` with the certificate as its only CA and the
  `.local` name as `servername`) must succeed;
- CI's Linux job reads it with `openssl x509 -text` as a second parser.

If the lead or the maintainer would rather have a library, take **`@peculiar/x509`**: it is MIT,
has no install scripts, and is a third the size of `selfsigned`, which wraps it. Of its three
options, the parsing those packages add (CMS, CSR, PKCS#9, post-quantum) is the part GameSlate
doesn't need. `node-forge` is one package, but it carries its own RSA and ASN.1 in JavaScript,
which have had advisories before, and it is dual-licensed with GPL. No dependency is added by
this spec: that is the maintainer's yes.

The certificate's fixed parts follow the spike, which matched Apple's rules for TLS server
certificates on iOS: RSA 2048, SHA-256, valid 825 days, the names in the SAN (iOS ignores the
CN), and EKU `serverAuth`.

The maker is built, not yet wired (2026-12-18): `packages/daemon/src/tls/certificate.ts` takes
the `.local` names, the addresses, the lifetime and a clock (it starts an hour before the clock,
for a device whose clock runs behind), and gives the certificate, its PKCS #8 key
and the fingerprint in groups of four. Its tests parse it with Node and openssl and make a TLS
handshake with it. Like the spike's, its keyUsage has no `keyCertSign`, so OpenSSL doesn't
count it as its own issuer (`checkIssued` is false); trusted as itself (a browser's accepted
exception, or `ca:` in a test), it still connects.

## What leaves the PC (`security-design.md`)

| Field | Who controls it | Who receives it, through what |
|---|---|---|
| The landing page (its text, pictures and script) | the core (static, in the build) | any device on the network, and anyone watching the Wi-Fi: plain http |
| The landing page's https link (the system's one https name, the port) | the core: avahi's published name on Linux, `gameslate-<pc>.local` on Windows; the name holds the PC's hostname, which the player set | the same; the name is already on the network through mDNS |
| The certificate's current fingerprint, in the landing page's script, never shown (only to tell a changed certificate, PAIRING-04) | the core | the same; it is the hash of what every TLS handshake sends anyway |
| The certificate: its names, public key and dates | the core; the names hold the hostname | every device that opens https, in the TLS handshake |
| The device cookie `__Host-gameslate-device` (a random secret) | the core | that device's browser, set only over TLS. The browser sends it to any page on that host name, the http landing page included; the PC takes it only over TLS, with an `https://` Origin or none (PAIRING-25) |
| An Add a device code, in the QR code's https link (its fragment) | the core (random, 5 minutes, once) | whoever reads the primary's or PC's screen (the camera), then the PC over TLS |
| The Devices list: each device's name, last seen, which one is this device, pending codes' expiry (never the codes) | the core; a **name** is made by the core from the device's own `User-Agent`, which that device controls | the primary and the PC's own page, over TLS or loopback, as text |
| Claimed or not, claiming's minutes left, the claiming device's name | the core (the name as above) | any device that can connect (claiming), `gameslate status` on the PC |
| The certificate's fingerprint | the core | the PC's own page, `gameslate status`, `GameSlate.log` |
| Settings carried from the landing page's http address to the https app (the URL fragment, as `hostSwitch.ts` does between names) | the player; the http page carrying them can be rewritten by anyone in the middle | the https app on the same device; the AI key never travels, and a carried self-hosted address starts from its default (SETTINGS-27), so a rewritten carry can't choose where the key goes. Once carried, the http address's AI settings are deleted (PAIRING-24) |
| An error's text | the core's own words | the device that asked |

**Anything a plugin controls is hostile.** No field above holds plugin text. Plugins never see a
request's cookies or the pairing state: they get no request at all. The certificate's private
key and the device list live in GameSlate's settings folder, which no plugin may be offered
(SETTINGS-40..43). The landing page shows no game name, notice or plugin text.

**The receiver may be the plugin's author.** No pairing field goes to a plugin, its URLs, or a
report (REPORTS-) about it.

**A device being paired is not trusted yet.** Its `User-Agent` reaches the Devices list only as
the core's summary ("iPhone · Safari"), from a fixed list of words, shown as text. Anything not
on that list reads "Device".

**What step A doesn't stop** (said in the notice, PAIRING-21):

- **Someone in the middle.** Someone on the network can answer for the PC's `.local` name with
  their own certificate, or rewrite the http landing page to send the player to their own https
  page. If the player accepts that second warning too, the attacker's page receives the
  device's cookie, and they can use it on the real PC until the device is removed. The
  fingerprint on the PC's own screen is the check. Option B closes this.
- **The cookie on http.** The cookie can't be kept off the http landing page's requests (cookies
  ignore scheme and port). What stops a rewritten landing page using it is the PC's Origin rule
  on TLS (PAIRING-25). A browser that sent no Origin on a cross-scheme request would get past
  it; every current browser sends one on a POST and a WebSocket upgrade.
- **Unpaired devices.** Any device that can connect still sees everything, and changes pins,
  notes and the spotlight (PAIRING-16).
- **Other accounts on the PC.** Anyone signed in to the PC reaches loopback, and loopback is the
  PC (PAIRING-10).

## Criteria (not built: #17, waiting on the open questions above)

### https and the landing page (`packages/daemon/src/tls/`, `landing/`)

- _PAIRING-01 (not built: #17) While other devices may connect, GameSlate answers https on its
  port, with a certificate made on the PC the first time it is needed:
  - RSA 2048, SHA-256, valid 825 days;
  - the SAN names the PC's published `.local` name, `gameslate-<pc>.local` and the PC's IP;
  - EKU serverAuth.

  The server takes TLS 1.2 or later, and on 1.2 only ECDHE key exchange, so a recorded session
  can't be read later with the key (the certificate's keyEncipherment would otherwise allow
  plain RSA key exchange). Node parses the certificate and matches each name, a TLS handshake to
  the `.local` name succeeds, and a TLS 1.1 or an RSA-key-exchange-only client is refused._
- _PAIRING-02 (not built: #17) The certificate's private key is kept in GameSlate's settings
  folder, readable only by the player's account (`0600` on Linux). It never appears in a log, a
  report or an answer. It is remade when its published `.local` name changes (avahi's rename to
  `chimeraos-2.local` is noticed within a minute), and 30 days before it expires. It is not
  remade for a new IP._
- _PAIRING-03 (not built: #17) Over the network, http answers only the landing page, its own
  files, and `POST /api/network` with `{ "lan": false }` (turning the switch off, NETWORK-04).
  Any other path redirects to the landing page, and `/ws` is refused. On loopback, http
  answers the whole app as today (NETWORK-11)._
- _PAIRING-04 (not built: #17) The landing page, titled "Before you continue", says:
  - why the browser will warn about the certificate;
  - how to accept it in Safari and in Chrome, each with a picture;
  - why it matters: other devices on the Wi-Fi can't read what GameSlate sends or install
    plugins.

  It ends with a "Continue to the secure app" button to the https link. On a device that has
  continued before, the page goes straight on to https, unless the certificate has changed since.
  Then the page shows again. To tell, the page's script carries the current fingerprint; the page
  never shows it (PAIRING-20)._
- _PAIRING-05 (not built: #17) Share's QR code and Copy link carry the landing link on the
  system's one https name (`http://<name>:<port>/`): avahi's published name on Linux,
  `gameslate-<pc>.local` on Windows. Add a device's QR code uses the same name. On the PC's own
  page they still give the network link, never `localhost` (as NETWORK-10). https opened on any
  other of the PC's names (its IP, its other `.local` name) redirects to the same path on that
  name._
- _PAIRING-06 (not built: #17) The landing page, on `http://<name>:<port>/`, reads that address's
  stored settings and carries them to the https app in the link's fragment, as moving between
  names does today. This is the address the app's name switch already moved most devices to.
  The AI key isn't among them, and the https app says it needs typing again (SETTINGS-27).
  Settings stored on any other http address (the IP, the other `.local` name) aren't reachable
  from that page. They are set again once on the https app, as NETWORK's move to `localhost`
  already accepts._
- _PAIRING-24 (not built: #17) Once the landing page has carried the settings to the https app,
  it deletes that http address's stored AI settings, its AI key included, so nothing secret is
  left on an address any page in the middle can read. A test seeds the http address with AI
  settings and a key, runs the carry, and finds them gone there and the rest arrived on https._

### Claiming and the primary (`packages/daemon/src/pairing*.ts`)

- _PAIRING-07 (not built: #17) On a PC whose service sets `GAMESLATE_NETWORK_ACCESS=always`,
  unclaimed, for the first 10 minutes after GameSlate starts, the https app shows "Claim this PC"
  with "The device that claims this PC decides which other devices may install plugins and build
  maps. Open for N more minutes." Tapping it pairs that device as the primary. Claiming closes for
  every other device at once._
- _PAIRING-08 (not built: #17) After those 10 minutes, an unclaimed PC offers no claim. The app
  says "Claiming closed 10 minutes after GameSlate started. Restart the PC to claim it." The claim
  route refuses a claim that comes late, over http, or while the PC is claimed. A clock step
  doesn't move the window: it is timed on the monotonic clock, as testing.md requires._
- _PAIRING-09 (not built: #17) On any other PC, nothing offers a claim: the PC's own browser is
  its primary (PAIRING-10), and another device joins only through Add a device._
- _PAIRING-10 (not built: #17) A page whose connection's socket is this computer's loopback can do
  all of the following, with no key:
  - everything a paired device can;
  - everything the primary can: Add a device, the Devices list, Remove, Reset pairing.

  "The PC" means all three:
  - the connection's socket is loopback;
  - the Host is a loopback name;
  - no proxy header is present (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, any
    `Tailscale-*`).

  The request must also pass the Host allowlist and the Origin check.

  Test rows: a network socket with a Host of `localhost`; a loopback socket with a `.local`
  Host; a loopback socket carrying each proxy header; a loopback socket with a foreign Host; and
  a loopback socket with a foreign Origin. Each is refused what only the PC may do._
- _PAIRING-25 (not built: #17) Over TLS, a change (a POST) or a `wss` upgrade is taken only with
  no Origin, or an Origin exactly `https://<host>[:port]`, scheme included. An Origin of
  `http://<same host>:<port>`, as the http landing page sends, is refused, cookie or not. The
  device cookie is named `__Host-gameslate-device` and set with `Secure`, `HttpOnly`,
  `SameSite=Strict`, `Path=/` and no `Domain`._
- _PAIRING-26 (not built: #17) Pairing codes and device secrets are at least 128 bits from
  `crypto.randomBytes`, and are checked in constant time against the stored hash. Wrong code
  spends from one address are slowed after a few tries. Claiming or spending a code always sets
  a new secret, and never adopts a cookie the browser already sent._
- _PAIRING-27 (not built: #17) Add a device, the Devices list, Remove, Cancel and Reset are
  refused unless the request carries the primary's cookie or comes from the PC (PAIRING-10). A
  test has one row each for an unpaired device, a paired device that isn't the primary, the
  primary, and the PC, against each route._

### Adding and removing devices

- _PAIRING-11 (not built: #17) The primary and the PC's own page show "Add a device" in
  Settings → Share with another device. It shows a QR code of the https link with a new pairing
  code, valid 5 minutes, and says the new device's browser will warn about the certificate and how
  to accept it. Opening the link pairs that device with its own key, and the code is spent. A
  spent, cancelled or expired code pairs nothing, and the page says "This pairing code has expired
  or was used. Ask for a new one on the primary device."_
- _PAIRING-12 (not built: #17) The pairing code never reaches the PC over http. It is in the https
  link's fragment, and the app sends it to the PC over https, then takes it out of the address
  bar._
- _PAIRING-13 (not built: #17) The Devices list on the primary and the PC's own page lists each
  paired device:
  - its name (the core's summary of its browser, such as "iPad · Safari");
  - "Last seen" (a time, or "Connected now");
  - "This device" on the one showing it;
  - "Primary" on the primary.

  Below them, each pending code with its minutes left and Cancel._
- _PAIRING-14 (not built: #17) Remove cuts the device off at once. Its open connections close,
  and its next change is refused. Its next visit finds it unpaired, viewing only. The primary
  can't remove itself (Reset pairing does that)._
- _PAIRING-15 (not built: #17) A paired device's key renews on each visit. One that hasn't
  connected in 400 days, a browser limit, is unpaired, and the Devices list drops it._

### What needs a paired device

- _PAIRING-16 (not built: #17) An unpaired device on https may view everything, and may change
  pins, notes, the spotlight and what other screens show, report its own page's problems, and turn
  the network switch off (NETWORK-04). These are refused to it with "Only a paired device can do
  this" (no WebSocket message does any of them today, and a future one that does is refused the
  same way):
  - every POST under `/api/plugins/`;
  - `/api/jobs/start` and `/api/jobs/cancel`;
  - every POST under `/api/updates/`;
  - the pairing routes except claiming and spending a code (which of those only the primary
    may use: PAIRING-27)._
- _PAIRING-17 (not built: #17) On an unpaired device, Settings shows plugin installs, updates,
  switches and map builds unavailable, under "Only a paired device can change plugins or build
  maps. The primary device can add this one." It offers no button that would be refused._

### Reset

- _PAIRING-18 (not built: #17) "Reset pairing…" on the primary, on the PC's own page, in the tray
  (TRAY-13) and as `gameslate pairing reset` (on the PC, through loopback) asks first. Then it
  removes every device and pending code, the primary's key included, and closes their
  connections. On a PC that claims (`GAMESLATE_NETWORK_ACCESS=always`), a reset on the PC
  itself opens a fresh 10 minutes of claiming (PAIRING-07), and a reset from the primary
  doesn't. Elsewhere, a reset only removes every paired device and pending code: the PC's own
  browser stays the primary (PAIRING-09). The tray's item asks in a Windows message box. The command asks
  "y/N" unless given `--yes`._
- _PAIRING-19 (not built: a shortcut has no window to ask in or answer from, under gamescope; the
  maintainer's 2026-12-12 "Steam shortcut … now" waits on a way to confirm with the controller)
  A Steam shortcut "Reset GameSlate pairing", added by `install-chimeraos.sh`, resets as
  PAIRING-18 after a confirmation on the TV._

### Saying where it stands

- _PAIRING-20 (not built: #17) `gameslate status` and the daemon's start-up lines give:
  - the landing link;
  - the https link;
  - the certificate's fingerprint, as SHA-256 in groups of four;
  - "Claimed by `<device name>`", "Unclaimed: claiming open for N minutes", "Unclaimed:
    restart to claim", or, on a PC that never claims (PAIRING-09), "This PC's own browser
    manages devices";
  - the number of paired devices.

  The fingerprint shows on the PC's own Share page too, beside "Compare with your browser's
  certificate details". It never shows on the landing page._
- _PAIRING-21 (not built: #17) Under the link and the QR code, and in the start-up lines, the
  app says: "The connection is encrypted, but your browser can't confirm it's really your PC.
  That keeps out other people on your Wi-Fi who are only looking, not someone set on getting
  in. Any device on your Wi-Fi can see what GameSlate shows and change pins and notes; only
  devices you pair can install plugins or build maps. If your browser warns about the
  certificate again when you didn't change anything, don't continue. Your AI key is never sent
  to the PC." This replaces SETTINGS-22._
- _PAIRING-22 (not built: #17) The device secret, pairing codes and the certificate's private key
  never appear in the journal, `GameSlate.log`, a problem report or any answer but the one that
  sets the cookie._
- _PAIRING-23 (not built: #17) An old link's `#token=` is still stripped and a saved token
  dropped, and an old app's `{type:'auth', token}` is still taken and ignored (from SETTINGS-23,
  retired). Neither pairs anything._

## Not in this slice

- Option B (a certificate authority installed on each device): its own ticket.
- Renaming a device.
- A code typed on a phone instead of a QR code.
- Pairing over the Tailscale tier.
- On-device AI (#16), which waits on open question 3.
