---
name: security-audit
description: Audit GameSlate for ways it could be used to get information off the player's PC or home network (plugins, daemon routes, web app, memory reader, deploy, supply chain), and report ranked findings with exploit paths
---

# Security audit

The question this audit answers: **could GameSlate be used to get information off the player's
machine or network?** The player installs a daemon that reads other processes' memory, serves a
web app to every device on the Wi-Fi, runs third-party plugin code and holds AI keys. Each of those
is a way out for data. Why this skill exists: the maintainer asked for it on 2026-12-12 ("I am
worried about how this could be used to extract info out from the system").

Run it over the whole tree before a release and after any change to a boundary (sandbox, routes,
CSP, memory reader, deploy). For a single diff, `/review` runs the same checklist as the
`review-security` lens.

## How to run it

1. Read `docs/plugin-architecture.md` ("The sandbox", "Capabilities", "Threat model", "Closing
   the sandbox") and `docs/architecture.md` §1 ("Honest Trust Model") first. They say what is
   promised; the audit checks the code keeps the promise. A promise the code doesn't keep is a
   finding even when nothing exploits it yet: the docs are what the maintainer believes.
2. Work through the areas below in order. For each item read the named files, then **probe** it:
   a test, a `curl`, or a small script in the scratchpad. A finding you only reasoned about is
   marked *Confidence: medium* at most.
3. Read-only: don't fix anything during the audit. Write the report, then propose fixes.
4. Probes that start a daemon use a temporary `HOME`, never the real config, and stop it by its
   PID: `HOME=$(mktemp -d) GAMESLATE_PORT=0 GAMESLATE_SOCK=/tmp/gs-audit-$$.sock
   GAMESLATE_PLUGINS_DIR=dist/plugins node dist/gameslate.mjs daemon`. Without its plugins folder
   named, a daemon may start with none (#1093), and the probe then says nothing about them. The socket needs a short path (a Unix socket path over 108 bytes
   dies with `listen EINVAL`), and with port 0 the banner prints `:0`: read the real port from
   `ss -ltnp | grep <pid>`. Give `curl` `-m 30`: a loaded machine can slow a daemon down.
   A daemon slow to answer `/healthz` on a quiet machine is a finding, not load: pause it
   (`node --inspect=127.0.0.1:0`, then the inspector's `Debugger.pause`) and read the stack.
   Why: on 2026-12-19 a 20 s stall of a static file, put down to load, was the process scan
   parsing every node process's symbol tables on the event loop.
   Never point a probe at the gaming PC unless the maintainer asked: the audit doesn't need a
   game running.
5. Never read `.env.agent`, `.env.local` values, `~/.config/gameslate/` or key files. Check that
   they are *protected* (permissions, git-ignore, the hook), not what they hold.

## Checklist

### 1. Plugin code (the biggest way in: anyone can publish a plugin, the player adds it by URL)

Where: `packages/sdk/src/host/quickjs-guest.ts`, `live-sandbox.ts`, `asset-sandbox.ts`,
`wasm-host.ts`, `validate.ts`, `inspect.ts` (the build pin), `plugin-registry.ts`;
`packages/sdk/src/game-folders.ts` (which folders a plugin may read: `gameFolderProblem`,
`homeFolderProblem` for the manifest as written), `plugin-package/manifest.ts`,
`plugin-package/permissions.ts`, `types.ts` (the state schema's bounds);
`packages/daemon/src/game-folders/game-folders.ts` (links resolved, Steam's libraries from
`libraryfolders.vdf`), `plugins/loader.ts`, `plugins/control.ts`, `install/` (zip unpacking,
`public-host.ts`'s private-address check, consent), `assets/job.ts`, `assets/builder-worker.ts`,
`assets/downloads.ts`, `assets/writer.ts`.

- **Globals.** List what the guest sees: in a sandbox test, evaluate
  `Object.getOwnPropertyNames(globalThis)` inside QuickJS and compare it with the capability
  table. Anything beyond the table (a `fetch`, `os`, `std`, a host function handle, `Date.now` at
  full resolution) is a finding.
- **Capability arguments.** Each host function validates what crosses: `readMemory` sizes and rate,
  `input.read` ranges, `emitState` through the zod schema with bounded strings and arrays. Try a
  huge length, a negative offset, a non-number, an object with a getter.
- **Where state goes.** `emitState` strings reach every viewer and, with AI on, the AI provider.
  A plugin with `needs.memory` can copy anything in the game's memory into a label. Check the
  string bounds and that this residual risk is still stated (threat model, "Residual risks").
- **Memory beyond the game.** `readMemory` may reach only the process the core attached to:
  follow it to `packages/daemon/src/attach/launch-descent.ts`, `attach/process-match.ts`, `attach/direct-attach.ts`
  and `packages/sources/src/memory.ts`. Can a manifest name a process (a browser, Steam, a
  password manager) and get it matched? Is the build-id pin checked before the first read?
- **Asset jobs.** Run in their own sandbox; check the worker gets no `require`, the deadline holds,
  and outputs are written by the core under names the core picks (`writer.ts`): try an asset id
  with `../`, `/`, NUL or a very long name.
- **Downloads.** Manifest `downloads` are fetched by the core and checked by sha256 before any
  plugin code sees them (`downloads.ts`). Check: is the hash checked before the file is moved into
  place? Can a URL be `file:`, `http://localhost`, or a LAN address (the daemon fetching inside
  the home network for a plugin, then handing the bytes to plugin code that shows them)? Do
  redirects keep the check?
- **Folder permissions** (SETTINGS-40..43, #17). A plugin may ask only for game folders: a
  game in a Steam library's `steamapps/common` (Steam's own libraries and those its
  `libraryfolders.vdf` lists), ChimeraOS content, `~/Games`, `~/ROMs`, `~/roms`, `~/Emulation`,
  `~/retrodeck`, and Ship of Harkinian's own `~/.local/share/soh` (that folder alone, SETTINGS-142..146,
  decided 2026-12-24, #341); never the home folder or anything holding it, Steam's `userdata`/`config` (and
  the Steam folder with its `ssfn` files), `~/.ssh`, `~/.gnupg`, keyrings, browser profiles,
  GameSlate's own folders, or a Wine/Proton prefix's `drive_c/users` and
  `drive_c/Program Files…/Steam`, even inside an allowed one. Asset code reads every file in a
  folder it gets, and what it writes is served at `/local-assets/`. Probe the rule where it runs:
  at manifest parse, at install (`inspectForInstall`), at every load (`loadPlugins`), in the
  cog's list and at job start (`game-folders/input-folders.ts`). Try to pass it: a link from `~/Games/x` to
  `~/.ssh` or to `~`; a never-readable place moved into a game folder by a link
  (`~/.local/share/Steam` → `~/Games/Steam`, `~/.ssh` → `~/Games/keys`: both forms must be
  judged); a named `subfolders` entry that is a link; `..` after a link (`realFolder` must take
  it from the link's target); a Lutris prefix under `~/Games`; `~/Games` itself a link to `~`
  (the root must be dropped); a vdf library at `/` or under `~/.ssh`; `~/games` (case); a file
  swapped for a link between listing and opening (`InputSet` opens a folder's files with
  `O_NOFOLLOW`). Each must be refused with the folder and the reason the cog shows. And the
  more: `~/Games` linked into `~/.local/share`, `~/.config` or `~/.var/app` (the root must be
  dropped, or a messenger's `tdata` becomes a game folder); a Lutris prefix that is the game's own
  folder (its `user.reg`, `system.reg`, `userdef.reg` must not be inputs); `Drive_C/Users` on a
  case-folding disk; a Windows Steam outside Program Files; a full path in a reason sent to a
  screen (only `~/…` or a last part may go). And the
  other way: a link loop at a root, an unreadable vdf, EACCES or ENOTDIR on the way must never
  throw out of the daemon or `gameslate run` (each is dropped and logged), and a folder linked
  to an SD card must only be left out of the build folders, not refuse the plugin.
- **The build pin.** A manifest with no `builds` (`inspect.ts`): what does it match?
- **Install by URL.** `plugins/control.ts`, `install/`: the PC and any device it paired may
  install (PAIRING-16), so what consent is shown, whether new permissions on update ask again, whether a release's
  bundle is checked against the manifest's sha256, whether zip entries can be symlinks or escape
  the folder, and whether the URL check refuses every private range (IPv6 too: `::/96`,
  `64:ff9b::/96`, `2002::/16`).

Probe: `yarn vitest run packages/sdk/src/host/live-sandbox.test.ts` passes; then write a
throwaway test in the scratchpad that loads a guest which tries `fetch`, `require`, `import()`,
`std.open`, `os.exec` and a 100 MB `readMemory`, and assert each is refused.

### 2. Daemon HTTP and WebSocket routes (what any device on the Wi-Fi can ask for)

The threat model (decided 2026-12-18, `docs/specs/pairing.md`, `docs/architecture.md`): the
PC's own page (a loopback socket, a loopback Host, no proxy header) may do anything; the network
gets https, any device on it may view and change pins and notes, and only a device the PC paired
may change plugins, builds and updates (each route's `who` and `WS_MESSAGE_WHO`, PAIRING-16, 43). Report a
change route an unpaired device reaches, a pairing route a device reaches (PAIRING-27), a
device secret or code that leaves in a log or another answer (PAIRING-22), what reaches *past*
the home network, and what a web page in the player's browser can do. "A LAN device can change a
pin" is not a finding.

Where: `packages/daemon/src/network/access.ts` (`fromOwnPage`, `allowsHost`), `network/host-allowlist.ts`, `http/http-routes.ts`
(`routesFor`), `routes.ts`, `http/file-routes.ts` (static files, CSP), `http/static-files.ts`,
`http/pack-routes.ts`, `server.ts`, `http/ws-session.ts`, `ipc-server.ts`, `config/daemon-config.ts`, and
pairing's `pairing.ts` (who asks: `askerOf`; what needs a paired device) and `pairing/store.ts`
(codes, hashed secrets, the throttle).

- **Every route's guard.** List each route with the check it runs (`allowsHost` on all,
  `fromOwnPage` on every change and the WebSocket upgrade). Write down exactly what any LAN device
  can read (game state, pins, notes, plugin list, paths, hostnames, versions) and whether any of it
  is more than the game: anything beyond it (a home path, a file outside the offered folders) is a
  finding even on a trusted network.
- **Origin checks.** `fromOwnPage` passes a request with no `Origin` header (a LAN device with
  `curl`, by design). Browsers always send `Origin` on a cross-site POST and WebSocket, so the
  check is what stops other web pages in the player's browser. Confirm every changing route and
  the upgrade run it.
- **DNS rebinding.** The Host allowlist (`network/host-allowlist.ts`) is what stops a web page on the
  internet from reading the daemon through a rebound name. Check every route (and the WebSocket
  upgrade) goes through it.
- **Paths.** Static files, `/local-assets`, `/registry/` and plugin files: try `..%2f`, encoded
  NUL, a symlink in the served folder, an absolute path, a backslash.
- **CORS.** No `Access-Control-Allow-Origin: *` on anything: it would let any web page read the
  daemon's answers.
- **Errors.** A 500 that echoes a stack, a home path or a config value is a leak.
- **Message size.** The WebSocket's `maxPayload` and every zod schema at the boundary: an array
  with no `.max()` lets one message use the daemon's memory.
- **Local socket.** The launch-wrapper IPC socket: its folder and mode, so another local user
  can't speak for a game.

Probe: build (`yarn build`), start a daemon on port 0 with a temporary `HOME`, and with `curl`:
each route, with a wrong `Origin`, with `Host: evil.example`, and with traversal
paths. Record status codes and bodies.

### 3. The web app (runs on the phone, holds AI keys, served over https on the network and plain http on the PC's loopback)

Where: `packages/web/src/settings/appConfig.ts` (`STORAGE_KEYS`), `hostSwitch.ts` (`#carry=`),
`ai/ai-settings.ts`, `ai/ai-protocols.ts`, `ai/llm-stream.ts`, `prompt/system-prompt.ts` and `completion.ts`
(what each prompt holds), `hooks/useChat.ts`,
`panels/AiSection.tsx`, `floorplan.ts`, any `dangerouslySetInnerHTML`; the CSP in
`packages/daemon/src/http/file-routes.ts`.

- **The key's door.** `ai/ai-settings.ts` is the only web file that reads `apiKey` or the stored
  settings (SETTINGS-24, an ESLint rule): check every keyed request goes through `keyedHeaders`
  (its destination check: the provider's own origin, never the page's) and every error shown
  through `hideKey`. A new `eslint-disable` for `no-restricted-syntax` in the web app is a finding.
- **Spending needs an explicit limit.** Any path that spends the player's money (a chat reply,
  Test, any new call that the provider bills) must check an explicit usage limit before the
  request leaves: it goes through `spendingHeaders`, which refuses it with no limit chosen for a
  type that charges (SETTINGS-34, 36; decided 2026-12-12, never "unlimited" by default). A billed
  request through `keyedHeaders` or around the door, a limit filled in for the player, or an
  empty limit read as "no limit" for a paid type is a finding. So is a widened `keyedHeaders`
  allowlist (only a GET of `/models`, `/key`, `/key/info`), a reached limit that still lets a
  request out, a billed reply with no usage report counted as 0 rather than estimated from its
  text (SETTINGS-11), a limit carried in a `#carry` link, and Ollama / LM Studio exempted at an
  address off the player's machine or network (SETTINGS-34).
- **CSP.** `connect-src` decides where a script on the page may send data. https is open only to
  the four fixed-address providers (`AI_PROVIDER_ORIGINS`), but `http:` and `ws:` stay open for
  the player's own servers on the LAN: on the PC's own page (plain http on loopback) a single XSS
  or a compromised bundle can still post a key over plain http to any host. A phone's https page
  can't (the browser blocks mixed content, PAIRING-38), but it can still post one over https to
  the four providers' origins. Check nothing widened it, and that no HTML sink exists (SETTINGS-30).
- **XSS sinks.** `grep -rn "dangerouslySetInnerHTML\|innerHTML\|insertAdjacentHTML\|new Function\|eval(" packages/web/src`;
  Markdown rendering of AI replies and plugin text (links: `javascript:` URLs); SVGs rendered
  inline rather than in `<img>`.
- **What `localStorage` holds.** List every key: AI keys, chat history, game
  state. Anything another origin on the same host (another web app served on the PC) could read?
- **`#carry=`.** It moves settings between hosts in the URL fragment, the AI key excluded
  (SETTINGS-27). Who can
  produce such a link, and does the receiving side check what it stores? A link someone sends
  the player that overwrites their AI address with an attacker's server would route every chat
  (and its game context) there.
- **AI requests.** What goes in each prompt (game state, notes, plugin text) and to which address.
  The address comes from settings: is the player shown where chat goes? Can a saved setting point
  a fixed-address AI type (OpenAI, Anthropic, Gemini, OpenRouter) somewhere else while Settings
  hides the address? Is plugin text marked as data in the prompt, as the threat model says?
- **Third-party scripts.** `packages/web/index.html` and the built `dist/web`: no script or style
  from another origin; `script-src 'self'`.

Probe: `yarn build`, then `grep -c "http" dist/web/assets/*.js` for hard-coded hosts; run the
offline UI check (`yarn ui:demo`) with the console open for CSP reports; craft a `#carry=` link
in a unit test and see what it changes.

### 4. The /proc memory reader

Where: `packages/sources/src/memory.ts`, `signature-scan.ts`,
`packages/daemon/src/attach/launch-descent.ts`, `attach/launch-wrapper.ts`, `attach/direct-attach.ts`, `deploy/`
(the systemd unit and wrapper).

- Which pids may be opened: only descendants of a connected `gameslate run` wrapper, pinned by
  start time? What does direct attach (no wrapper) allow?
- `ptrace_scope` and capabilities: does the deploy grant `CAP_SYS_PTRACE` or run as root? Read the
  unit file. A daemon that can read any process of the user can read the browser.
- Reads are read-only (`/proc/<pid>/mem` opened `r`), bounded in length.

Probe: a unit test that asks the reader for a pid outside the wrapper's tree and expects a refusal.

### 5. Deploy, CLI and secrets on the dev machine

Where: `tools/deploy-chimeraos.mjs`, `tools/deploy-plugins.mjs`, `tools/local-env.mjs`,
`tools/pc.mjs`, `.githooks/pre-commit`, `.gitignore`, `.env.local.example`, `CLAUDE.md`'s publish
line, `packages/daemon/src/cli/cli.ts`.

- `.env*` is ignored and the hook refuses staged `.env` files and token shapes. Check the token
  patterns cover what the repo now holds (npm, GitHub, Anthropic; new AI providers' key shapes:
  OpenAI `sk-`, Google `AIza`, OpenRouter `sk-or-`).
- Tokens never printed: grep tools for `console.log` of `process.env`, `set -x`, or a command
  line carrying a token (visible in `ps`).
- Deploy over SSH: no `StrictHostKeyChecking=no`, no password on a command line, files copied
  with modes that don't make the daemon's config world-readable.
- `debug` logging (`gameslate:*`) never logs an AI key or a full prompt.

Probe: the history, not just the tree, by each key's shape (`-G` takes a regex; `-S` finds only
a literal): `git log --all --oneline -G 'sk-ant-[A-Za-z0-9_-]{20,}'`, and the same for
`npm_[A-Za-z0-9]{36}`, `gh[pousr]_[A-Za-z0-9]{36}`, `AIza[0-9A-Za-z_-]{35}`, `sk-or-v1-[0-9a-f]{64}`,
`sk-(proj-)?[A-Za-z0-9_-]{40,}`; `git check-ignore -v .env.local .env.agent`. Check nothing
the daemon prints to the journal on start is a secret (the links and the PAIRING-21 notice only; never a pairing code or device secret).

### 6. Supply chain

Where: `plugins.lock.json`, `scripts/fetch-presets.mjs`, `tools/deploy-plugins.mjs`, `yarn.lock`,
`.github/workflows/`, `packages/sdk/template/github/workflows/`, `audit-allowlist.json`.

- `yarn audit:deps` (the `audit-deps` skill) passes, and every allowlist entry is honest.
- Plugin releases are pinned by sha256 in `plugins.lock.json` and the fetch checks the hash
  before unpacking; the unpacker refuses symlinks (the system `unzip` keeps them).
- Workflows: actions pinned (a tag can move; a commit sha can't), `permissions:` as narrow as the
  job needs, no `pull_request_target` with a checkout of the PR's code.
- New dependencies in `package.json` since the last audit: who publishes them, install scripts
  (`yarn why`, `yarn info <pkg> --json`).

## Report

Write to `.harness/reviews/security-audit-<date>.md` (git-ignored). One finding each:

- **Title**: what an attacker gets, in plain words ("Any device on the Wi-Fi can read the
  player's notes").
- **Severity**: *critical* (data off the machine with no player action), *high* (with one likely
  player action, or from any device on the LAN), *medium* (needs a malicious plugin the player
  installed, or a second bug), *low* (defence in depth, a doc promise the code doesn't keep).
- **Who**: the attacker it assumes (a web page the player visits, a device on the Wi-Fi, a
  plugin author, a dependency author, someone with the PC's user account).
- **Exploit path**: the steps, with file:line for each hop.
- **Evidence**: the probe and its output, or "reasoned, not probed".
- **Fix**: the smallest change that closes it, and the test that would hold it.

Rank by severity, then by how little the attacker needs. End with what was checked and found
sound, so the next audit knows what was covered.
