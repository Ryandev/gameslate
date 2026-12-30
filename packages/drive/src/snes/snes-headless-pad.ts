import { retroPadKeys, type PressMaps } from '../common/headless-buttons.js';

/** The Super Nintendo pad on the RetroPad, by the names on the pad, as Snes9x (`snes9x`) describes
 * it (libretro/snes9x, libretro/libretro.cpp's input descriptors): the RetroPad has this pad's own
 * shape, so each button is its namesake. */
const SNES9X_PAD: Readonly<Record<string, string>> = {
    A: 'A',
    B: 'B',
    X: 'X',
    Y: 'Y',
    L: 'L',
    R: 'R',
    Select: 'SELECT',
    Start: 'START',
    Up: 'UP',
    Down: 'DOWN',
    Left: 'LEFT',
    Right: 'RIGHT',
};

/** The Super Nintendo cores a headless recipe can press buttons in. */
export const SNES_PRESS_MAPS: PressMaps = {
    'retroarch:snes9x': retroPadKeys(SNES9X_PAD),
};
