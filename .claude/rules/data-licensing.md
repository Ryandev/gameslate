---
description: What game data may be committed, what must be generated on the player's PC
paths:
    - 'games/**'
    - 'tools/**'
---

# Data licensing

GameSlate is public, so data goes in three tiers:

| Tier | Where | Licence | What |
|---|---|---|---|
| Engine | `gameslate` repo | MIT | Code only: decoders, extractors, UI. **No game data.** |
| Community data | `gameslate-registry` repo | CC-BY-4.0 | Simplified, *derivative* data: schematic SVG floorplans, pin positions/labels, hint prose, item names. |
| Local | `~/.local/share/gameslate/local-assets/<id>/` on the player's PC | n/a (never leaves the LAN) | Anything extracted from the player's own files or from sources without a clear licence: renders, meshes, icons, textures, Ship of Harkinian randomizer notes. |

## Rules

- **Ship the extractor, not the output.** Textures, models, icons, audio and full-fidelity
  geometry are always local tier.
- **No licence means local tier.** Ship of Harkinian has no published licence, so data parsed from
  its source (`games/ship-of-harkinian/tools/`, run by `gameslate extract-assets oot`) is generated
  locally. The download is pinned to the exact SoH version the memory offsets were verified
  against.
- WADs, PAKs and VPKs belong to the player: extract locally, never commit them or their contents.
- Freedoom (BSD) is fine to use for tests and fixtures. Say so where it's used.
- The registry lives in a separate repo, so a takedown there can't take down the engine.

## Code from decomps and ports

GameSlate and its plugins are MIT. Before porting code (a decoder, a parser) from a decomp or a
port, read its licence:

- **MIT, BSD, CC0:** port it, keep the notice in the repo's `THIRD_PARTY_NOTICES.md`, and give
  each derived file a `/*! Derived from <repo> (<licence>, <copyright>) */` header. esbuild keeps
  `/*!` comments in the bundle, which is the copy that's distributed.
- **GPL or no licence:** don't port code, however the comments are worded. Its addresses, struct
  layouts and constants are facts and may be used. For code, use a clean room: one agent writes a
  prose spec from the source (no code) and builds the routine as a black-box binary; a second
  agent that never opens the source implements from the spec and matches the binary on every
  real input. The build skill's "Read the decomp's licence" pitfall has the steps.

Why: on 2026-12-05 the Doom 64 decompressor was ported step by step from GPL DOOM64-RE into the
MIT gameslate-n64, and a review caught it only because the repo was about to go public.
