# Guiding principles

`PRINCIPLES.md` at the root is the one page for players and the rule contributors and agents work
to (#318, asked for by the maintainer on 2026-12-23; the wording was left to the writer, to be
reviewed by the maintainer).

- **PRINCIPLES-01** `PRINCIPLES.md` lists thirteen principles, and each one links to what holds it
  (a written requirement, a test, or the code), or says in words that nothing does yet. Every link
  to a file in the repository points at a file that exists.
- **PRINCIPLES-02** `CLAUDE.md` names `PRINCIPLES.md` in its key rules, and
  `.claude/rules/principles.md` (a description, no `paths`, so it always applies) says a change
  that breaks a principle is refused and raised with the maintainer, never worked around, and that
  writing to a game's memory, files or saves, or sending it input, is out of the question in
  anything a player runs. The plugin template carries the same rule.
- **PRINCIPLES-03** No source file the scan reads, tracked or new, names a way to write to another
  process's memory on one line: the scan lists the Windows and Linux ways and fails on any, outside
  the developer tool `packages/drive`, which the test names with its reason. It is a net, not a
  proof. It reads `.ts .tsx .mts .cts .mjs .cjs .js .py .sh .ps1 .service .c .h` files and the
  extensionless scripts directly under `deploy/`; it does not read tests, and it misses a call
  split over lines or built from pieces, a native add-on, numeric open flags and macOS calls. The
  wrapper scripts are scanned for the names only; what they do is held by review.
- **PRINCIPLES-04** `review-security` and `review-ui` check a change against `PRINCIPLES.md`.
- **PRINCIPLES-05** No source file of the daemon, sources, web, sdk or drive packages, tracked or
  new, makes a network request outside a named list: the scan finds calls to `fetch` (a relative
  address aside, which asks the page's own PC), the global `fetch` passed on as a value, `http`
  and `https` `get` and `request`, `net` and `tls` `connect`, `net.Socket`, `dgram` sockets, the
  import, `require` or dynamic `import` of `node:http`, `https`, `http2`, `net`, `tls` and `dgram`
  themselves (`import type` is no call), `node:dns`, `undici`, `new WebSocket`, `XMLHttpRequest`,
  `EventSource` and `sendBeacon`, and fails with `file:line` on any in a file the test doesn't
  list. Comments are found by the TypeScript parser, so a `//` or `/*` inside a string hides
  nothing. Each listed file has a one-line
  reason that ties it to a line of `PRINCIPLES.md` principle 4 (or says it never leaves the
  computer or its network), and the number of calls it may make; a file that lists a call it no
  longer makes, or makes more calls than listed, fails. The count is of calls per file, not of
  where they point: a listed web file whose address is changed (`REGISTRY_URL`, which the test
  checks starts with `/`, or the address in `useHeights`) still passes. It is a net, not a proof:
  it reads one file's text, so a call built from pieces, a request made by a dependency, or an
  `<img>` or `<link>` the page loads from another address gets past it, and so do an alias
  (`const f = fetch`), a destructured import, bracket access (`globalThis['fetch']`), `.bind` and
  `.call`, a spawn by absolute path (`/usr/bin/curl`), `new Request` and `new Image`. It scans
  the `src` folders of those five packages only, and does not read tests, test helpers under `testing/` folders, Markdown,
  plugins, `deploy/`, the sdk's build and template tools, or the installers. The developer tool
  `packages/drive` also runs `ssh` and `rsync` to the gaming PC the developer names
  (`pc-host.ts`), which is outside the carve-out wording for downloading BizHawk; the scan does not
  see it and review holds it.
- **PRINCIPLES-14** The developer command `gameslate drive` is not in a player's build (#337,
  asked for in `PRINCIPLES.md` principle 1). `yarn build` makes it as `dist/gameslate-drive.mjs`,
  a file of its own; the `gameslate` bundle does not contain the drive package's code, and no
  release package, tester zip, installer or Windows launcher lists the file (the developer's deploy
  to the gaming PC ships it on purpose: that is the developer's test machine, and `gs-game` needs it).
  Without it,
  `gameslate drive` says it is a developer tool, is not part of this build, and exits 1.
- **PRINCIPLES-15** A drive file that loads but does not export `runDrive` fails loudly instead
  of being treated as absent.

## Resource use (principle 9, #339)

- **PRINCIPLES-20** `yarn usage-sample --pid <pid> --seconds <n>` measures a running process on
  Linux (the gaming PC) and prints its mean and peak CPU, as a share of one core, and its mean and
  peak resident memory in megabytes, together with how it was taken: the process id, the number of
  samples, the interval and the date. CPU comes from the change in the process's own CPU time
  between two samples, never from `ps`'s average over the process's whole life. A run with fewer
  than two samples, or a process that has gone, fails in one line (no stack trace) and a non-zero
  exit, and names which: no Linux `/proc`, or a process that ended. A process that ends after two
  or more samples prints the summary of those, says it ended early and exits 2. `--seconds` is
  2 to 3600. It runs from any path, including one with spaces.
- _PRINCIPLES-21 (not built: waits on the gaming PC and the maintainer) The daemon's CPU and
  memory are measured idle, while a game is played and while a map is built, written in
  `PRINCIPLES.md` with the command that took them, and a limit the maintainer chooses is checked._
