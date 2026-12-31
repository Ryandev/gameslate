# Third-party notices

Parts of this repository are derived from other projects' source code. Their licences require
the notices below to go with that code, including in the built bundle (`dist/mabel.mjs`, where
esbuild keeps each derived file's `/*! Derived from … */` header).

Code ported from an MIT, BSD or CC0 project gets a section here (the project, its URL, each
derived file by its path and what it follows, then the licence text in a fenced block), and each
derived file starts with `/*! Derived from <repo> (<licence>, <copyright>) */`. GPL code, or code
with no licence, is never ported (`.claude/rules/data-licensing.md`): Mabel is under the GPL too,
but its permission for plugins (`PLUGIN-EXCEPTION.md`) can't be given for someone else's code.

## zeldaret/tww

<https://github.com/zeldaret/tww>, the decompilation of The Legend of Zelda: The Wind Waker,
including the Dolphin SDK's CARD library (CC0-1.0).

- `packages/drive/src/gamecube/gci-card.ts` (and its test): the memory card's layout (the
  directory and block-map copies, their check codes and checksums) and the checks the console runs
  on mount and open (`CARDCheck.c`'s VerifyID, VerifyDir, VerifyFAT and CARDCheckEx;
  `CARDOpen.c`'s `__CARDAccess` and `__CARDCompareFileName`).

```text
CC0 1.0 Universal: the person who associated a work with this deed has dedicated the work to the
public domain by waiving all of his or her rights to the work worldwide under copyright law,
including all related and neighboring rights, to the extent allowed by law.
<https://creativecommons.org/publicdomain/zero/1.0/legalcode>
```

## BizHawk

<https://github.com/TASEmulators/BizHawk>, the BizHawk team's own C# (MIT; the repository's
emulation cores carry other licences, and nothing is taken from them).

- `packages/drive/src/psx/psx-disc-hash.ts`: `DiscHasher.Calculate_PSX_BizIDHash` (2.9.1) and the
  table of contents its CUE loader builds, so a PlayStation movie's disc hash can be checked
  before BizHawk starts.

```
MIT License

Copyright (c) BizHawk team

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## cozmo/jsQR

<https://github.com/cozmo/jsQR> 1.4.0 (Apache-2.0, Copyright 2018 Cosmo Wolfe), bundled unmodified
in the web app to read a QR code out of a photo (`packages/web/src/panels/qr.ts`). It has no
NOTICE file. The licence text is at <https://www.apache.org/licenses/LICENSE-2.0.txt> and ships
in the package (`node_modules/jsqr/LICENSE`).

## LambBrainz, N64 Controller Shell (Creative Commons Attribution)

<https://www.thingiverse.com/thing:5859650>, a scan of the controller's shell by LambBrainz
(<https://www.thingiverse.com/LambBrainz/designs>). The outline of the N64 pad and where its
buttons sit (`packages/sdk/src/pads/n64.ts`) are traced from it: laid flat, smoothed, mirrored and
scaled. The scan itself is not in this repository. The outline keeps that licence. Which version of
it the page gives is unknown: the page refuses an automated read (2026-12-27).

## Tokyoship, Dualshock3 Layout (Creative Commons Attribution 3.0)

<https://commons.wikimedia.org/wiki/File:Dualshock3_Layout.svg>, a drawing of the controller by
Tokyoship. The outline of the PlayStation pad and where its buttons sit
(`packages/sdk/src/pads/ps.ts`) are traced from it, with changes: its shoulders, names and marks are
left out; it is mirrored, smoothed and scaled; Start and Select stand closer together; the shoulder
buttons are our own. The drawing itself is not in this repository. The outline keeps that licence:
<https://creativecommons.org/licenses/by/3.0/>.

## Evan-Amos, Matthew Paul Argall and Grumbel, controller pictures (public domain and CC0)

None asks for a credit. The other pads' outlines and their buttons' places (`packages/sdk/src/pads/`)
are traced from these, mirrored, smoothed and scaled. The pictures themselves are not in this
repository.

- `gamecube.ts`: <https://commons.wikimedia.org/wiki/File:Gamecube-controller-breakdown.jpg>, Evan-Amos,
  public domain.
- `snes.ts`: <https://commons.wikimedia.org/wiki/File:SNES-Controller-Flat.jpg>, Evan-Amos, public
  domain.
- `dreamcast.ts`: <https://commons.wikimedia.org/wiki/File:Jaguar_and_Dreamcast_Controllers.jpg>,
  Matthew Paul Argall, CC0; its slant taken out, the grips' ends rounded.
- `xbox.ts`: <https://commons.wikimedia.org/wiki/File:Xbox360_gamepad.svg>, Grumbel, Open Clip Art,
  public domain.

## cloudflare/doom-wasm (Chocolate Doom), the demo page's game engine: GPL-2.0-or-later

<https://github.com/cloudflare/doom-wasm>, a WebAssembly port of Chocolate Doom, under the GNU
General Public License, version 2 or later. This is the one exception to "GPL code is never
ported" above, because nothing of it is ported into Mabel or its bundle: it is a separate
program, built from its own source for the browser demo page (`docs/specs/demo-page.md`), which
reads its memory from outside and does not link its code.

- `tools/demo-engine/mabel.patch`: Mabel's changes to that source, itself under the GPL
  (version 2 or later; the file says so and dates each change).
- The built engine is distributed only on the demo site, with the complete corresponding source
  beside it (the upstream tree at the pinned commit, this patch, the build scripts, `config.h`), and
  the licences of the libraries built into it (SDL2, SDL2_mixer and SDL2_net under zlib; libogg and
  libvorbis under BSD; Emscripten's runtime and its libc, musl, under MIT).
