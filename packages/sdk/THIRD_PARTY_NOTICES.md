# Third-party notices

`@mabelguide/sdk` is under the MIT licence (`LICENSE`), but for the work below, which keeps its own.
It goes into every plugin's bundle with the sdk, under the `/*! Derived from … */` comment the
bundler keeps. The npm package holds `packages/sdk/src/` built, as `lib/`.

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
