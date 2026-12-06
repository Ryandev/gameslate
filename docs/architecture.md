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
│  • Authenticated WebSocket (`/ws` checks Origin + QR pairing token)                     │
│  • Optional Claude proxy: with ~/.config/gameslate/llm.json it holds that token and     │
│    calls api.anthropic.com (/api/llm/stream, /api/llm/quota); otherwise no outbound     │
└───────────────────────────────┬─────────────────────────────────────────────────────────┘
                                │ LAN HTTP/WS (`http://gameslate-<host>.local:4310`)
                                │ or Optional Secure Tier (`https://<host>.<tailnet>.ts.net`)
                                ▼
┌─────────────────────────────────────── Phone Browser ───────────────────────────────────┐
│  • Optional BYOK key in localStorage (+ JSON Export/Import backup) for direct calls     │
│  • Renders maps ONLY as `<img>` + separate `rAF` CSS-transform pin overlay (no SVG XSS) │
│  • Filters gated `hints.json` client-side BEFORE calling LLM (spoiler-safe by design)   │
│  • Uses NoSleep muted-video fallback on HTTP (or native Wake Lock on Tailscale HTTPS)   │
└───────────────────────┬─────────────────────────────────────────────┬───────────────────┘
                        │ HTTPS GET (tag-pinned + SHA-256 verified)   │ HTTPS POST (SSE)
                        ▼                                             ▼
         ┌─────────────────────────────┐               ┌─────────────────────────────┐
         │  gameslate-registry Repo    │               │  Gemini / Claude / Router   │
         │  (Separate GitHub Repo/CDN) │               │  (Direct Browser CORS)      │
         └─────────────────────────────┘               └─────────────────────────────┘
```

### Honest Trust Model (`C4`)
There are two ways the chat reaches an LLM, and they have different trust properties:

- **Server proxy (default when configured).** `~/.config/gameslate/llm.json` holds an Anthropic token on the gaming PC. The daemon streams `/api/llm/stream` to `api.anthropic.com` and pre-flights rolling usage windows via `/api/llm/quota`. The token never reaches the phone, but anyone who can read the PC user's home directory can read it, and anyone holding the pairing token can spend it.
- **Browser BYOK.** A key typed into the phone stays in its `localStorage` and the browser calls the provider directly. The daemon never sees it, **but** on the default LAN HTTP tier the PC serves the JavaScript application that reads `localStorage`.

Therefore:
- The gaming PC user account and local home Wi-Fi are inside the trust boundary (or users can enable the Tailscale HTTPS tier for TLS transport).
- Release builds publish deterministic bundle SHA-256 hashes and Subresource Integrity (SRI) attributes.
- WebSocket upgrades enforce `Origin` validation **and** a 128-bit pairing token embedded in the QR code URL fragment (`#token=...`, never sent in HTTP logs/referrers, verified on first WS handshake).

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
   Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.jsdelivr.net https://raw.githubusercontent.com; connect-src 'self' ws: wss: https://api.anthropic.com https://generativelanguage.googleapis.com https://openrouter.ai https://cdn.jsdelivr.net https://raw.githubusercontent.com; object-src 'none'; base-uri 'none';
   ```
   Even if a bug existed in the UI, `connect-src` blocks exfiltration to arbitrary third-party domains.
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
3. **One-Tap Settings & History Backup:** UI includes export/import JSON backup for API keys and session history so switching phones or origins is painless.

### Insecure Context (`http://`) vs Optional Secure Context (`https://` via Tailscale) (`C3`)
| Capability | Default LAN Tier (`http://<host>:4310`) | Optional Tailscale Tier (`https://<host>.<tailnet>.ts.net`) |
|---|---|---|
| Setup friction | Zero (scan QR on home Wi-Fi) | `tailscale serve` (one command if user uses Tailscale) |
| Keep screen awake | Built-in muted looping `<video>` (`NoSleep` toggle) | Native `navigator.wakeLock` API |
| PC powered off | Tab retains state while open; cold reload waits for PC | Full Service Worker offline shell + cached history |
| UUID generation | `crypto.getRandomValues` polyfill (no `randomUUID` assumption) | Native `crypto.randomUUID` |

### Appliance Pairing & Lifecycle on ChimeraOS (`H13`, `M12`)
- **Autostart:** Installed as `~/.config/systemd/user/gameslate.service` (`Restart=on-failure`, survives `frzr` updates in `$HOME`).
- **TV Pairing Surface:** Ships a `"GameSlate Pairing"` Steam shortcut (via Chimera YAML) that displays a crisp full-screen QR code + connection status on the TV, plus optional Home Assistant sensor integration.
- **Clean Shutdown:** `SIGTERM` broadcasts `daemon:shutdown` over WebSocket before exit.
- **Windows:** Installer registers a Private-network inbound firewall rule on TCP `:4310` + `gameslate doctor` diagnostic (`M12`).

---

## 4. Sequenced, Stall-Proof WebSocket Protocol (`H7`)

Living-room Wi-Fi stalls and mobile screen locks will silently drop TCP streams without firing immediate `close` events. Every WS message includes session sequencing:

1. **Client → Server (`auth`):** `{ "type": "auth", "token": "<128-bit-qr-token>", "lastSessionId": "...", "lastSeq": 42 }`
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
   - Model IDs live in `gameslate-registry/providers.json` so deprecated model names never require a daemon update.
   - Gemini API keys are always sent in the `x-goog-api-key` HTTP header (never `?key=` URL query params).
   - Key entry UI explicitly guides users to configure monthly spend caps on their API workspace.
