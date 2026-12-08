# GameSlate v3: Game-Pack Architecture

> **Since 2026-12-05:** every game lives in a plugin repo (`gameslate-n64`, `-idtech1`,
> `-perfectdark`, `-timesplitters2`, `-shipofharkinian`), and each plugin carries its registry data
> (`plugin/registry/games/<id>/`), which the daemon serves at `/registry/games/<id>/`. The
> `gameslate-registry` repo and the in-core `games/` folder are retired; see
> `docs/plugin-architecture.md` (Migration). Where this document says otherwise, it describes
> the design at the time.

Status: **accepted for the 2026-11-27 overnight migration**.
Supersedes the code layout in `docs/architecture.md`. The wire protocol, the trust boundaries and
the registry/local-asset licensing split carry over unchanged.

## Why

v2 worked, but game knowledge leaked out of the plugins. `App.tsx` (4.5k lines) had 18 `gameId`
branches and about 67 Zelda-specific references. `llm.ts` hard-coded owl bits and trade items.
"Is this collected?" was a pile of special cases. `stats` was an untyped bag
(`gsFlags3`, `sc93ch`). Adding a game meant editing the UI, the AI layer and the daemon.

**Goal:** adding a game means adding a folder under `games/` and touching nothing shared. A lint
rule enforces it.

## Words

| Word | Meaning |
|---|---|
| **pack** | Everything about one game: its state source, decoder, catalogue, UI layout, AI hints and asset tools. It lives in `games/<id>/`. |
| **source** | How live state is obtained: memory read via the launch wrapper, a game console, a mod bridge, or a save file. |
| **decoder** | A pure function: raw snapshot → `GameState`. It is tested with fixture snapshots. |
| **catalogue** | The pack's static description of the game: items, missions, collectibles, reference entries, counters and layouts. |
| **condition** | A small JSON expression evaluated against `GameState`. It is the *only* way catalogue entries become "done", "revealed" or "available". |
| **widget** | A generic UI building block configured by the catalogue: counter grid, slot grid, checklist, timeline, clock strip, reference section. |

## What every pack shares with the UI (the contract)

A pack's catalogue answers six questions. The UI renders all of them **without knowing which game it is**.

1. **Missions**: `main` and `side` groups. Each mission has an id, title, location, optional
   steps, and a `done` condition, plus optional `progress` (current/target from a counter) and
   `failed` (Failed while `done` is unmet; done wins, so a cleared mission stays done). A
   title that is the game's own text is committed numbered and replaced by the extractor's
   `labels` output on the player's PC (`docs/plugin-architecture.md` § Asset extraction).
2. **Inventory**: items (id, label, icon id, category, slot) plus layouts (`slotGrid` such as
   "Masks 6×4" or "Quest Status 3×3", and `list`). Owned, equipped and count all come from state.
   A slot may carry `when`: it's drawn only where that holds (a per-level item), and not tracked
   while it's unknown.
3. **Map**: locations → floors → pins come from the registry, as today. Each pin may carry
   `collectedBy: Condition`, so "done" is generic. Pack assets (renders, meshes, icons) are under
   `local-assets/<id>/`.
4. **Collectibles**: named sets (Gold Skulltulas, Pieces of Heart, Doom secrets, strawberries).
   Each entry has an id, name, location, `collectedBy` condition and optional `needs` text. This
   drives the checklists and pin greying.
5. **Counters**: hearts 11/20, keys, wallet capacity. Each has an id, label, icon, a value
   expression and an optional max.
6. **Reference** (the Ref tab): sections → entries. Each entry has a title, a body (notes and
   rows) and an optional `revealWhen` condition. "OoT has learned Zelda's Lullaby → show Zelda's
   Lullaby" is `revealWhen: { has: "song_lullaby" }`. An entry without the condition is always shown.

Plus **AI context**: a pack declares chips (each with a `when` condition and a prompt template) and
a `describeState(state, context)` function returning facts for the prompt (`context.missionTitle(id)`
gives the title the app shows). The UI's AI code stays generic.

## Conditions

One evaluator (`evaluate(cond, state)`) for everything:

```ts
type Condition =
  | { has: string }                                  // item in inventory
  | { flag: string }                                 // boolean flag
  | { bit: { set: string; index: number; mask: number } } // flag-set byte & mask ≠ 0
  | { byte: { set: string; index: number; eq: number } }  // flag-set byte = eq
  | { counter: string; gte?: number; lte?: number }  // numeric counter compare
  | { mission: string }                              // another mission is done
  | { at: string }                                   // current location
  | { all: Condition[] } | { any: Condition[] } | { not: Condition };
```

`flagSets` in state replace the ad-hoc `stats` keys. For example, `gs: number[]` holds 24 bytes,
and `chest:93: number` holds one scene's chest word. A Gold Skulltula is
`{ bit: { set: "gs", index: 12, mask: 2 } }`, a chest is `{ bit: { set: "chest:85", ... } }`, and a
Doom secret is `{ bit: { set: "secrets", ... } }`. One code path covers every game.

## State v2 (`@gameslate/sdk`)

The existing fields stay: `phase`, `locationId`, `position`, `enemies`, `npcs`, `inventory`,
`equipped` and `objectives`. Added, with every field typed:

- `counters: Record<string, number>`: named numbers. They replace the numeric uses of `stats`.
- `flagSets: Record<string, number[]>`: bitsets as byte arrays. They replace `gsFlags0..5`,
  `sc<N>ch`, `owlFlags` and similar.
- `flags: Record<string, boolean>` (unchanged).

`stats` was kept as an alias of `counters` during the migration; contract 4 (sdk 0.4.0,
2026-12-08) removed it, with the Zelda pin fields (`plugin-architecture.md`, "The path there").

An optional field that is absent means "not tracked / not streamed", not empty: no actor dots, no
counter. So when a pack stops reporting one within a location, connected screens must drop it too.
A `state:patch` carries only what changed, and JSON cannot send `undefined`, so the patch names
such fields in `removed` (`OptionalStateFieldSchema`) and the screen deletes them. A key missing from
`patch` means unchanged; a key in `removed` means now absent. A new location sends `state:full`.

One exception, for the actor lists only: a pack leaves `enemies` or `npcs` out for one poll when it
gives up on a torn read (Banjo-Kazooie, Super Mario 64 and DK64 do it by design). Within a location,
the daemon keeps the previous list for that one sample and removes it only when it is absent twice
in a row (`packages/daemon/src/actor-gap.ts`), as H4 does for discrete progress. An empty list is a
real reading and is sent at once. The other optional fields are not held: the discrete ones
(`flagSets`, `objectiveProgress`) already wait for two matching samples under H4, and the rest are
single values a pack either reads or doesn't track, with no known one-poll gap.

## Layout

```text
packages/
  sdk/        pure TS + zod: State v2, Condition + evaluator, Catalogue/Pack types, map types
  sources/    memory reader (/proc mem, seqlock), ELF/PE build-id, the launch wrapper protocol
  daemon/     generic server: WS, static, registry, local-assets, LLM proxy. No game ids.
  web/        React 18 shell + panels + widgets. No game ids.
games/
  ship-of-harkinian/   pack.ts · decode.ts · catalogue/*.ts · ai.ts · tools/* · *.test.ts
  2ship2harkinian/
  perfect-dark/
  timesplitters-2/
  doom/                WAD reader · map extractor · dsda-doom offsets · catalogue
tools/        generic CLIs: registry build driver, deploy, ui checks (TypeScript)
```

`games/<id>/pack.ts` default-exports a `GamePack`:

```ts
interface GamePack {
  id: string; title: string;
  match: { buildIds: Record<string, string>; executables: string[] };  // which binary
  createSession(io: SourceIO): Session | null;   // memory/console/mod/save
  catalogue: Catalogue;                          // the six answers above
  ai?: { chips: Chip[]; describeState(s: GameState, c: PackViewContext): string[] };
}
```

The daemon and the web app import a generated `games/index.ts` list of packs. Neither ever
compares `gameId` to a literal. An ESLint `no-restricted-syntax` rule bans game id string literals
outside `games/` and tests, so the boundary can't silently erode.

## Stack decisions

- **React 18 + Vite.** It replaces Preact; mainline React, matching the rest of your projects.
- **TypeScript everywhere.** The registry builders, `oot_check_notes` and (2026-11-29) the Zelda
  map renderer are TS. The renderer was retired from Python once its sandboxed port matched the
  Python's output pixel for pixel on real archives. The WAD extractor for Doom is TS from the start.
- **Quality gates** (adapted from Workspace3): strict tsconfig (`noUncheckedIndexedAccess`,
  `noImplicitReturns`, `noFallthroughCasesInSwitch`), ESLint flat config with
  `recommendedTypeChecked`, complexity/size limits as **warnings with caps that only go down**,
  Prettier, co-located `*.test.ts(x)`, vitest coverage floors per package, `yarn check` as the
  one aggregate gate. Playwright stays for real user flows (`yarn ui:demo`).
- **Debug logging** via `debug` (namespaced `gameslate:*`) in libraries, not `console.log`.

## Testing

| Layer | Test |
|---|---|
| decoders | fixture snapshot → expected `GameState` (co-located, per pack) |
| conditions / evaluators | table tests |
| catalogues | **pack contract test**: every pack's catalogue parses against the sdk schema; every condition references known item/flag/counter ids |
| widgets | React Testing Library, prop-driven |
| whole app | `yarn ui:demo` (Playwright against the demo daemon, every pack with a demo state) |
| on the PC | `tools/ui-check.mjs` live |

## Migration order

1. sdk (types, conditions) + quality gates
2. React
3. Widgets + shell split
4. OoT pack (proves the contract) → MM → PD → TS2
5. AI layer generic
6. Python builders → TS
7. Doom pack (the first pack built on v3 from scratch)

Each step keeps `yarn test` and `yarn ui:demo` green and is its own commit.

## Morning risks

- Old launch wrappers on the PC emit v1 `stats`. The alias layer covered this until each game was
  relaunched (removed in contract 4).
- ~~The renderer is still Python~~: ported and sandboxed (2026-11-29), identical to the Python on
  real archives (icons, tokens, map renders, atlases, meshes).
