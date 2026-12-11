# Platforms: one folder per console, one interface

**Decided (the maintainer, 2026-12-11): "sounds fine, also that platforms should not edit each
others platform code, maybe a utils folder for common logic too".** PS1 landed first in today's
shape ("land it first"), so the steps below move both consoles.

The maintainer, 2026-12-11: "we need a discussion around splitting logic per platform instead of
just src/n64.ts [so] we have a structure and it's clear how to add/extend without breaking
existing code".

## What stays as decided

The core keeps **platform shims** (decided 2026-11-28, `plugin-architecture.md` § Platforms): a
plugin is sandboxed and can't open a process or a file, so the core finds where an emulated
console's RAM sits inside the emulator and translates the plugin's console addresses. Games stay
in plugins. This proposal is only about how the shims are laid out in the core.

## The problem today

The N64 is a special case written into shared code, not a plugged-in platform:

| Where | What names the N64 |
|---|---|
| `packages/sources/src/` | `n64.ts`, `n64-search.ts`, `n64-process.ts`, `n64-live-copy.ts`, `n64-video.ts` beside the generic `memory.ts`, `elf.ts`, `pe.ts` |
| `packages/daemon/src/process-match.ts` | `matchN64Rom`, an `n64Rom` field on every match |
| `direct-attach.ts`, `launch-wrapper.ts` | pass `n64Rom` into `openPluginSession`; the launcher hint `n64-gameslate` |
| `packages/sdk/src/plugin/contract.ts` | `N64RamAnchor` as `BuildSupport.ramAnchor` |
| `packages/drive/src/drive.ts` | the `peek` path |

Adding the PS1 (Gemini's branch `psx-core`) had to edit every row: a `psxDisc` field threaded
beside `n64Rom` through matching, both attach paths and session opening, `launchThroughGameSlate`
grown from a boolean to `boolean | 'n64' | 'psx'`, and the shared `memory.ts` and N64 search
changed to fit the PS1's mirrored RAM. A third console would add a third field to each, and any
of those edits can break the N64 games.

## Proposal

### Layout

```
packages/sources/src/
  memory.ts, elf.ts, pe.ts, …       generic: process memory, executables
  platforms/
    platform.ts                     the Platform interface, the list of platforms
    platform-contract.test.ts       one test every platform passes
    common/                         what more than one console uses: the background RAM
                                    search, the live-copy picker, shared-mapping (rw-s)
                                    collapse, boot-code anchors
    n64/                            today's n64*.ts, moved, plus its fakes and tests
    psx/                            today's psx*.ts
```

### The interface

```ts
interface Platform<Image> {
    id: 'n64' | 'psx' | …;              /* also the build-id prefix it owns */
    label: string;                      /* "Nintendo 64", for notices */
    launcherHint?: string;              /* "~/.local/bin/n64-gameslate" */
    /** the game an emulator was started with, from its arguments; null when it isn't this
     *  platform's file */
    identify(args: string[], files: FileReader): { buildId: string; image: Image } | null;
    /** the console's RAM inside the emulator, as a GameMemory the plugin reads with console
     *  addresses; throws (naming why) when it can't be pinned */
    attach(mem: ProcessMemory, image: Image, build: BuildSupport): GameMemory;
}
```

- `process-match.ts` loops over the platforms list instead of naming one: a match is
  `{ plugin, console?: { platform, image } }`, one field however many consoles there are.
- `openPluginSession` calls `match.console.platform.attach(…)`. The daemon never names a console.
- The notice uses `platform.launcherHint`; `launchThroughGameSlate` loses its flag.
- `BuildSupport.ramAnchor` becomes per-platform data the sdk types by platform
  (`{ platform: 'n64', romOffset, ramAddress }`), so a PS1 anchor can't be given to the N64 shim.

### How it stays safe to extend

- **A platform never imports or edits another platform's folder.** What two consoles share moves
  to `common/` first, in its own commit, with its own tests; a console's folder imports only
  `common/`, the generic sources (`memory.ts`) and the sdk. A lint rule enforces the imports
  (`no-restricted-imports`: `platforms/<a>/` may not reach `platforms/<b>/`). Why: adding the PS1
  edited the N64's search and live-copy code to fit it (2026-12-11), which could have broken
  every N64 game.
- **Adding a console touches only `platforms/<id>/` and one line in the list.** If it needs more,
  the interface is missing something: extend it, with a test, as the pack boundary does.
- **The contract test** runs every platform against a fake emulator: identifies its own image and
  no other platform's, attaches to RAM placed at a random offset, refuses an ambiguous or missing
  match loudly. A new platform gets these for free.
- **A lint rule** like the game-id one: no `n64`/`psx` names outside `platforms/` (and `drive`,
  which drives emulators and is tooling).
- **Generic code changes for one console get their own commit and the N64 checks**: the shared
  `memory.ts` change on `psx-core` (rw-s mirrors) is that kind.

## Steps, each through check and review

1. Add `platforms/platform.ts` and `common/`: move the shared search, live-copy picker and
   mapping collapse out of `n64-search.ts` / `n64-live-copy.ts` into `common/`, no behaviour
   change.
2. Move the N64 files into `platforms/n64/` and the PS1 files into `platforms/psx/`, each behind
   the interface, no behaviour change (the N64 tests and a TAS replay prove it).
3. Switch the daemon to the platforms list; delete the `n64Rom` and `psxDisc` fields; add both
   lint rules (no console names outside `platforms/`, no platform importing another).
4. Then `drive`, if its emulator code is worth the same split.

## Settled in the discussion

- The unit is the console, with emulator quirks inside its folder (the PS1's mirrors).
- PS1 landed before the restructure (`bbd7b54`); steps 1-3 move it with the N64.
