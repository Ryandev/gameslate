# System Architecture (v2)

> **Since 2026-12-05:** every game lives in a plugin repo (`gameslate-n64`, `-idtech1`,
> `-perfectdark`, `-timesplitters2`, `-shipofharkinian`), and each plugin carries its registry data
> (`plugin/registry/games/<id>/`), which the daemon serves at `/registry/games/<id>/`. The
> `gameslate-registry` repo and the in-core `games/` folder are retired; see
> `docs/plugin-architecture.md` (Migration). Where this document says otherwise, it describes
> the design at the time.

> Updated to address findings `C1–C4`, `C7`, `H7`, `H11`, `H13`, `M1`, `M2`, `M4`, `M10`, and `M12` from [adversarial-review.md](adversarial-review.md).

---

## 1. End-to-End Topology & Trust Boundaries

```text
┌─────────────────────────────────────── Gaming PC ───────────────────────────────────────┐
│  gameslate-run %command% (ancestor wrapper) ──▶ Game Process                            │
│                                                    │ (/proc/pid/mem or opt-in socket)   │
│                                                    ▼                                    │
│  gameslate daemon (systemd --user, fixed port :4310, mDNS `gameslate-<host>.local`)     │
│  • Verifies target by ELF/PE `build-id` allowlist (never SteamAppId alone)              │
│  • Serves hashed static SPA (<100 KB) + strict CSP + bundled fallback `/registry/`      │
│  • https + `wss` (own CA) and Host allowlist + Origin; plugins and builds: paired only  │
│  • No AI relay: chat goes from each phone straight to its AI (since 2026-12-12)         │
└───────────────────────────────┬─────────────────────────────────────────────────────────┘
                                │ LAN https/wss (`https://gameslate-<host>.local:4310`),
                                │ set up from the http landing page on the same port
                                ▼
┌─────────────────────────────────────── Phone Browser ───────────────────────────────────┐
│  • Its own AI key and settings in localStorage; chat calls that AI directly            │
│  • Maps: registry SVGs parsed (DOMParser), only allow-listed shapes redrawn by React    │
│    (numbers, hex inks; no markup, scripts or text kept) + CSS-transform pin overlay     │
│  • Filters gated `hints.json` client-side BEFORE calling LLM (spoiler-safe by design)   │
│  • Uses NoSleep muted-video fallback on HTTP (or native Wake Lock on Tailscale HTTPS)   │
└───────────────────────┬─────────────────────────────────────────────┬───────────────────┘
                        │ HTTPS GET (tag-pinned + SHA-256 verified)   │ HTTPS POST (SSE)
                        ▼                                             ▼
         ┌─────────────────────────────┐               ┌─────────────────────────────┐
         │  gameslate-registry Repo    │               │  The device's chosen AI     │
         │  (Separate GitHub Repo/CDN) │               │  (Direct Browser CORS)      │
         └─────────────────────────────┘               └─────────────────────────────┘
```

### Honest Trust Model (`C4`)
**Decided (the maintainer, 2026-12-12): chat runs in the browser only.** Each phone or tablet keeps
its own AI key and settings in its `localStorage` (Settings → Chat AI: Anthropic API key, OpenAI
API key, Google Gemini, OpenRouter, LiteLLM, Ollama / LM Studio, or another OpenAI-compatible
server) and calls that AI directly; the gaming PC relays nothing and never sees the key. The
daemon's Claude proxy (`~/.config/gameslate/llm.json`, `/api/llm/stream`, `/api/llm/quota`) is
removed; a leftover `llm.json` gets a one-line notice at startup. A Claude subscription
(Pro/Max) token is not offered: Anthropic's terms don't allow third-party apps to use
subscription credentials (code.claude.com/docs/en/legal-and-compliance, read 2026-12-12), so the
Claude Code identity line the proxy sent went with it (docs/github-issues.md, issue #2).

- **The key stays on the device.** The daemon never sees it, **but** the PC serves the
  JavaScript application that reads `localStorage`, so the PC account is inside the trust
  boundary; so is the home network for a device that went past the certificate warning instead
  of installing GameSlate's certificate (`docs/specs/pairing.md`, Risks).
- **Usage** is the provider's own figure where it reports one (OpenRouter, LiteLLM), and the
  device's count of each reply's tokens otherwise, with per-day and per-month limits in tokens.
- **Limits are per device.** A type that charges sends nothing until this device has a daily or
  monthly limit (SETTINGS-34, decided by the maintainer 2026-12-12: "not infinite & force the
  user to choose"), and the door refuses a paid request without one (SETTINGS-36). Each device
  counts only its own replies, so two phones on one key each spend up to their own limit; the
  provider-side cap each setup page recommends (SETTINGS-31) is what covers all devices.

Therefore:
- The gaming PC user account is inside the trust boundary, and the home Wi-Fi only for who may try to connect: a device sees and changes nothing, pins and notes included, unless it is the PC itself or a device the PC paired (`docs/specs/only-paired.md`).
- Release builds publish the release tarball's SHA-256 (`release.yml`). The app's scripts and styles are served same-origin by the daemon from that tarball, under a CSP of `script-src 'self'` (`packages/daemon/src/http/file-routes.ts`), so there are no Subresource Integrity (SRI) attributes: SRI guards a file fetched from another origin, and whoever could change the daemon's files could change `index.html`'s hashes with them (security audit 2026-12-12, L4).
- Every request and WebSocket upgrade checks the `Host` header against this machine's names (against DNS rebinding), and every change (a POST, a WebSocket upgrade) refuses a cross-site `Origin`; a request with no `Origin` (any non-browser client) passes that check (`packages/daemon/src/network/access.ts`).

**Decided (the maintainer, 2026-12-12): no pairing token over plain http.** A token crossing the
Wi-Fi in the clear never made a device trustworthy, so it went everywhere: the daemon's config (an
old `config.json`'s `pairingToken` is read without error and dropped on the next write), the
`changes`/`everything` scopes and `GAMESLATE_REQUIRE_TOKEN` (a start-up line says it does
nothing), the `#token=` in the links, and the web app's stored token (an old one is deleted and an
old link's `#token=` stripped). An app from before the change still sends `{type:'auth', token}`
first; the daemon accepts and ignores it (PAIRING-23). Its "GameSlate stays http only" half is
replaced on the network by https and pairing (2026-12-18, `docs/specs/pairing.md`).

**The threat model: the PC trusts itself, and devices it paired.** GameSlate answers only the
computer it runs on until Settings → Share with another device's "Let other devices on this
network connect" is turned on, from that computer only (`docs/specs/network-access.md`; the
gaming PC's service keeps it on). Other devices then reach it over https on the same port, with a
certificate the PC's own certificate authority signs, installed from the http landing page
(`docs/specs/pairing.md`). A device on the LAN or Wi-Fi that is not paired gets only the unpaired page: not the live game
state, the player's pins and notes, the hostname or the plugin list. Only the PC itself (a
loopback page) and a device it **paired** see them or change anything, plugins, map builds and
updates included (PAIRING-69). The one exception is the very first device to open GameSlate on a new install or after a factory reset: it becomes the primary device. Open GameSlate on the PC first and that is the PC. (PAIRING-59, 73) The primary, the first device to load
GameSlate (PAIRING-59), or the PC's own page pairs a device with a
one-time code in an https link's fragment; the device gets a `__Host-` cookie, and the PC keeps
only its hash (`packages/daemon/src/pairing*.ts`). No other device manages devices
(PAIRING-27, 60), and the primary gains none of what only the PC may do (PAIRING-63). The Connect card says what this protects (PAIRING-21), Settings → Help in short, and
so do the daemon's start-up lines and `gameslate status`. The browser side still matters:

- **The `Origin` check** keeps a website open in the player's own browser from posting to the PC
  or opening `/ws` (a cross-site form, fetch or WebSocket always sends its `Origin`; over TLS it
  must be the https page's own, PAIRING-25); the `Host` allowlist stops a site that rebinds its
  own name to the PC's address.
- **The CSP** (`script-src 'self'`, no inline or third-party script) and registry and plugin text
  rendered as text, never HTML.
- **The AI key stays in the browser** and is never sent to the PC (SETTINGS-17); the PC relays no
  chat.
- **Plugins stay sandboxed** (QuickJS, offered folders only), and **the folders they may be
  offered are game folders only** (below), since a paired device's owner, or a plugin's author,
  isn't trusted with the player's files.

**Decided (the maintainer, 2026-12-12, #17, before https): a plugin may read game folders
only** (SETTINGS-40..43), so a plugin installed from the network reaches game data, not the
player's files. Allowed: a game's folder in a Steam library (`<library>/steamapps/common/<game>`,
for Steam's own libraries and every one its `libraryfolders.vdf` lists), ChimeraOS content
(`~/.local/share/chimera/content`), and emulator, ROM and port folders (`~/Games`, `~/ROMs`,
`~/roms`, `~/Emulation`, `~/retrodeck`), and, decided 2026-12-24 (#341, SETTINGS-142), Ship of
Harkinian's own `~/.local/share/soh` alone. A folder the player chooses in the cog is promised
(SETTINGS-44) but not built. Never, even inside one of those: the home folder or anything
holding it, Steam's settings and logins (`userdata`, `config`, and the Steam folder holding them
with its `ssfn` files), keys and keyrings (`~/.ssh`, `~/.gnupg`, `~/.local/share/keyrings`,
kwallet, `~/.password-store`), browser profiles (native, snap and flatpak), GameSlate's own
`~/.config/gameslate` and `~/.local/share/gameslate`, and a Wine or Proton prefix's
`drive_c/users` and a Windows Steam's `config`/`userdata` anywhere in `drive_c`, in any case
(launcher logins; Lutris and Heroic keep prefixes under `~/Games`, and Lutris's default prefix is
the game's own folder, so a build there leaves out the prefix's `*.reg` files, Wine's Credential
Manager). A game folder a link puts in a hidden part of home (`~/Games` → `~/.local/share`) is
dropped, since everything the list doesn't name there (messengers, password managers) would be
readable; one that only holds a never-readable place (Steam linked into `~/Games`) stays. The rule is the sdk's (`packages/sdk/src/game-folders.ts`); the
manifest schema runs it on the folder as written, and the daemon
(`packages/daemon/src/game-folders/game-folders.ts`) on the real path, links and `..` followed, with every
never-readable place judged both as written and where its links lead, at install, at every load
and when a map build starts. Two outcomes (the maintainer's call on review, 2026-12-12): a folder
leading somewhere never readable, or that can't be read, refuses the plugin, with the folder and
the reason in the cog; a folder leading elsewhere but nowhere never readable (an SD card under
`/run/media`) is only left out of the map-build folders, with the reason under the game, and the
plugin's live reading carries on. A game folder that is a loop, can't be read, or lies in a
never-readable place is dropped with its reason, never stopping the daemon; a Steam library list
that can't be read, or names no library, is logged. A picked folder's files open with
`O_NOFOLLOW`, only while the folder each was listed from still leads where it was checked, and
only if the opened file is the one (device and inode) found there,
so a file or folder swapped for a link after the check isn't read. Screens see paths as `~/…` or
a last part; full paths go to the journal. Emulator config folders
(`~/.config/retroarch`, flatpaks under `~/.var/app`) are not game folders: they can hold logins.
What remains: a game folder holds what the player put there, and anything the plugin builds from
it is served to the network at `/local-assets/`.

**Decided (the maintainer, 2026-12-12): rules in code keep the AI key in the browser.** With
the network trusted and the page served over http, the key is the one secret GameSlate holds, so
it can't easily be sent anywhere but its provider:

1. **One door** (SETTINGS-24): `packages/web/src/ai/ai-settings.ts` alone reads `apiKey` and the
   stored settings (`gameslate.llmSettings`) and attaches the key to a request: `spendingHeaders`
   for one that spends (a chat reply, Test), which first refuses it with no usage limit chosen
   for a type that charges, or with a limit reached (SETTINGS-36), and `keyedHeaders` for one
   that costs nothing, an allowlist: only a GET of a path ending `/models`, `/key` or
   `/key/info`. Ollama / LM Studio skips the limit only at an address on the player's own
   machine or network (`connection/own-network.ts`), and refuses a paid provider's host (SETTINGS-34).
   Settings edits it through `keyFieldValue` / `withApiKey`. ESLint (`no-restricted-syntax`,
   `eslint.config.mjs`) refuses the key or the storage entry in any other web file
   (`tests/platform-lint.test.ts`).
2. **Only to its own provider** (SETTINGS-25): Anthropic, OpenAI, Gemini and OpenRouter only to
   their hard-coded origins (whatever the stored settings say); LiteLLM, Ollama / LM Studio and
   Other only to the origin of the address saved in Settings. Anything else throws, in plain
   words, before `fetch`, and a keyed request never follows a redirect (`redirect: 'error'`).
3. **Never to the PC** (SETTINGS-26): a keyed request to the page's own port is refused, under
   any name (the daemon answers on its IP and its `.local` name alike).
4. **Not in `#carry=`** (SETTINGS-27): the rest of the AI settings travel; the key doesn't, and a
   crafted link can't plant one. A self-hosted type's address resets to its default on arrival,
   so a link can't choose where the key typed next goes. A link from a tab opened before
   2026-12-12 (token and keyed settings) is read without either; an unreadable one is stripped
   from the address with a toast, so a reload can't loop on it.
5. **Never shown or logged** (SETTINGS-28): a password field in Settings; nothing passes it to
   `debug` or `console` (only the door reads it); every error shown has the key, and anything
   shaped like a key or a Bearer token, replaced by "[key hidden]".
6. **CSP** (SETTINGS-29): `connect-src` allows https only to the four providers' origins
   (`AI_PROVIDER_ORIGINS` in `http/file-routes.ts`, a copy of the web app's addresses held equal by
   `tests/csp-providers.test.ts`); `http:` (and `ws:`/`wss:`) stay open for a server of the
   player's own on the LAN. An https server of the player's own (Other OpenAI-compatible at an
   internet address) is therefore refused, by the web app first in plain words, then by the
   browser. `script-src 'self'`, no
   `'unsafe-inline'` or `'unsafe-eval'`. Text is never rendered as HTML: ESLint refuses
   `dangerouslySetInnerHTML`, `innerHTML`/`outerHTML` and `insertAdjacentHTML` in the web app
   (SETTINGS-30), with no file allowed one today.
7. **A key with a spending limit** (SETTINGS-31): each setup page recommends one (an Anthropic
   workspace's spend limit, an OpenAI project's, a Gemini project's spend cap, an OpenRouter key's
   credit limit, a LiteLLM key's budget), every fact from the provider's own page, linked.

---

## 2. Sandboxing Untrusted Community Registry Data (`C1`, `H11`)

Because `gameslate-registry` accepts community PRs for maps, item labels, and hint graphs, **all registry content is treated as untrusted data**:

1. **Zero Inline SVG DOM Injection:**
   - Floorplan SVGs are rendered strictly inside `<img src="...">` (or rasterized onto `<canvas>`), where browsers disable all `<script>`, `onload`/`onerror` handlers, and external `<foreignObject>` execution.
   - The player arrow, room highlights, and landmarks render in an **app-owned overlay layer** positioned via CSS transforms (`requestAnimationFrame`), which also eliminates 5 Hz React SVG re-reconciliation jank on mobile (`M4`).
   - `gameslate-registry` CI additionally lints SVGs against a strict XML tag/attribute allowlist (`svg, g, path, polygon, polyline, rect, circle, line, text`).
2. **No Raw HTML in Text:** Hints and item descriptions are plain strings (or Markdown rendered with `html: false`).
3. **Locked-Down `Content-Security-Policy`:**
   Served on every HTML response from the daemon:
   ```http
   Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss: http: https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com https://openrouter.ai; object-src 'none'; base-uri 'none'; frame-ancestors 'none';
   ```
   (Narrowed again the same day: https only to the four fixed-address providers, see "Honest
   Trust Model", rule 6.)
   **Trade-off (decided 2026-12-12, with browser-only chat):** `connect-src` allowed only a fixed
   list (`http://*.local:*`, api.anthropic.com, generativelanguage.googleapis.com, openrouter.ai,
   cdn.jsdelivr.net, raw.githubusercontent.com). Chat now calls whatever AI the player sets up,
   a LiteLLM or Ollama server at any address included, and the policy is static (the PC never
   learns the device's settings), so it allows any `http:` or `https:` address. It no longer
   stops a script that got into the page from sending data to an outside server; what stops
   that is `script-src 'self'` (no inline or third-party script) and registry text rendered as
   text, never HTML.
4. **Schema Versioning & Bundled Fallback (`H11`):**
   - Each daemon plugin declares `stateSchemaVersion` (e.g. `1`). Each `manifest.json` in `gameslate-registry` declares `requiresStateSchema: 1`.
   - Registry fetches pin immutable release tags via `channels.json` + per-file SHA-256 hashes.
   - Every daemon release bundles a verified snapshot of `gameslate-registry` served at `/registry/` so the app works 100% offline on LAN if GitHub/jsDelivr is unreachable.

---

## 3. Frontend Stack, Origin Stability & Mobile Lifecycle (`C2`, `C3`, `M1`)

### Why Vite + React/Preact SPA Replaces Next.js Static Export (`M1`)
A single-screen tabbed companion served over variable living-room Wi-Fi has zero use for Next.js App Router RSC payloads or multi-page routing quirks.
- **`packages/web`** uses **Vite + Preact (or React)** targeting **<100 KB gzipped**, hash routing, and `Cache-Control: public, max-age=31536000, immutable` on hashed assets.

### Origin Stability (`C2`)
Browser `localStorage` and `IndexedDB` are partitioned by `scheme://host:port`:
1. **Fixed Port:** `:4310` never auto-increments on `EADDRINUSE` (fails fast with a clear message).
2. **Stable Hostname + DHCP Warning:**
   - Onboarding runbooks make a **router DHCP reservation** step 1 (especially on `chimeraos`).
   - Daemon advertises `gameslate-<hostname>.local` via pure-JS mDNS (`multicast-dns`) and encodes both hostname and IP check in its startup status, warning if the LAN IP drifted since last boot.
3. **Settings across origins:** moving from the IP address to the `.local` name carries the device's settings in the new address's fragment, which never reaches the server and is stripped from the address bar on arrival (`hostSwitch.ts`). The AI key is not among them (SETTINGS-27): it is typed again on the new address, and Settings says so. There is no export file: a new phone gets its AI key typed in Settings → Chat AI.

### Insecure Context (`http://`) vs Optional Secure Context (`https://` via Tailscale) (`C3`)
Since 2026-12-18 other devices use https on the LAN (`docs/specs/pairing.md`), and the PC's own
page stays on loopback http. The Tailscale tier below is unsupported under pairing until it has a
design of its own.

| Capability | Default LAN Tier (`http://<host>:4310`) | Optional Tailscale Tier (`https://<host>.<tailnet>.ts.net`) |
|---|---|---|
| Setup friction | Zero (scan QR on home Wi-Fi) | `tailscale serve` (one command if user uses Tailscale) |
| Keep screen awake | Built-in muted looping `<video>` (`NoSleep` toggle) | Native `navigator.wakeLock` API |
| PC powered off | Tab retains state while open; cold reload waits for PC | Full Service Worker offline shell + cached history |
| UUID generation | `crypto.getRandomValues` polyfill (no `randomUUID` assumption) | Native `crypto.randomUUID` |

### Appliance Setup & Lifecycle on ChimeraOS (`H13`, `M12`)
- **Autostart:** Installed as `~/.config/systemd/user/gameslate.service` (`Restart=on-failure`, survives `frzr` updates in `$HOME`).
- **TV link surface:** Ships a `"GameSlate"` Steam shortcut (via Chimera YAML) that displays the link as a crisp full-screen QR code + connection status on the TV, plus optional Home Assistant sensor integration.
- **Clean Shutdown:** `SIGTERM` broadcasts `daemon:shutdown` over WebSocket before exit.
- **Network:** the gaming PC's service unit sets `GAMESLATE_NETWORK_ACCESS=always` (the one-step Linux install leaves that line out of a desktop's unit: `docs/specs/linux-install.md`, LINUXINSTALL-26), so that PC always lets other devices connect (`docs/specs/network-access.md`, NETWORK-08). Its own browser is the TV's (GNOME Web, not yet checked under gamescope), so a phone that turned the switch off might find no way back on. The PC's own browser is still the primary (`docs/specs/pairing.md`, "Decided (the maintainer, 2026-12-18)": "I think the primary device is the PC itself via the default browser."): devices are added from it, or with `gameslate pairing` over SSH.
- **Windows:** no firewall rule is added: GameSlate answers only the laptop until the player turns on "Let other devices on this network connect", when Windows asks itself (`docs/specs/network-access.md`; `M12`'s rule, then the zip's setup, until 2026-12-18).

---

## 4. Sequenced, Stall-Proof WebSocket Protocol (`H7`)

Living-room Wi-Fi stalls and mobile screen locks will silently drop TCP streams without firing immediate `close` events. Every WS message includes session sequencing:

1. **Client → Server:** nothing first: the daemon greets every screen at once. (An app from before 2026-12-12 still sends `{ "type": "auth", "token": "…" }`; the daemon ignores it.)
2. **Server → Client (`hello`):** `{ "type": "hello", "protocolVersion": 1, "sessionId": "9b1deb4d...", "seq": 1, "activeGameId": "perfect-dark", "stateSchemaVersion": 1 }`
3. **Server → Client (`state:full`):** Full state snapshot + `phase` (`"menu" | "loading" | "cutscene" | "in_stage" | "paused"`) + data provenance (`source: "ram" | "save"`, `asOf`).
4. **Server → Client (`state:patch`):** Carries `seq` and `baseSeq`. If `baseSeq !== client.lastSeq`, client requests `{ "type": "resync" }` to receive a fresh `state:full`.
   - **Absent fields:** a key missing from `patch` is unchanged. An optional field the pack stopped reporting (it went from present to absent) is named in the patch's `removed` list, and the client deletes it. An actor list (`enemies`, `npcs`) is removed only when absent on 2 consecutive samples in one location: a pack leaves it out for a poll when it gives up on a torn read, so the daemon keeps the previous list for that one sample (H4's pattern) and the dots don't blink. An empty list is sent at once. See `docs/architecture-v3.md` (State v2).
   - **Backpressure:** If `ws.bufferedAmount > 32768`, position patches coalesce (latest-wins); discrete inventory/objective updates are never dropped.
5. **Server → Client (`event`):** Append-only timestamped transitions (`stage_entered`, `item_gained`, `objective_completed`) persisted to phone `IndexedDB` so *"Catch me up — what was I doing?"* has real session history.
6. **App-Level Heartbeat:** Server emits `{ "type": "heartbeat", "ts": ... }` every 2s. Client reconnects with jittered backoff if 5s pass with silence, and reconnects immediately on `visibilitychange === "visible"` or `online`.

---

## 5. Spoiler-Safe Hint Engine by Construction (`C7`, `M10`)

Free-form area walkthroughs fail spoiler safety in non-linear games (*OoT*) and give actively wrong advice in **Randomizer** or **Master Quest** modes.

### Client-Side Gated Hint Graph (`hints.json`)
Instead of prose guides, `gameslate-registry` stores atomic, condition-gated hint nodes:
```json
{
  "id": "oot-kak-well-entry",
  "locationIds": ["kakariko_village"],
  "requires": { "age": "child", "flags": ["learned_song_of_storms"] },
  "excludes": { "flags": ["drained_kakariko_well"] },
  "reveals": ["bottom_of_the_well"],
  "isPlotSpoiler": false,
  "tiers": {
    "1": "That melody you learned in the future has an effect on a certain irritable musician here in the past.",
    "2": "Play the Song of Storms inside the Kakariko Windmill as a child.",
    "3": "Go inside the windmill at the top of Kakariko Village and play Song of Storms (A, Down, Up, A, Down, Up) in front of the music-box man to drain the well."
  }
}
```
1. **Pre-LLM Filtering:** The browser evaluates `requires` and `excludes` against the live `GameState` and sends **only matching nodes at or below the requested Tier** to Gemini/Claude. Unreached bosses, plot twists, and future items **never enter the LLM prompt**.
2. **Randomizer & Master Quest Detection:** When the SoH plugin detects an active Randomizer seed, static progression hints are automatically disabled in favor of pure state/check tracking; Master Quest flags select the `mq` hint & map set.
3. **LLM Transport Hygiene (`M10`):**
   - Model ids come from the provider's own model list (SETTINGS-15), or are typed, so a retired model never needs a GameSlate update.
   - Every key, Gemini's included (through its OpenAI-compatible address), travels in the `Authorization: Bearer` header, never in the URL.
   - The setup pages point to the provider's own spend limits (a LiteLLM budget), and the device keeps its own daily and monthly token limits (SETTINGS-11).
