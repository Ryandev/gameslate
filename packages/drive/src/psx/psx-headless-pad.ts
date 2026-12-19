import { retroPadKeys, type PressMaps } from '../common/headless-buttons.js';

/** The PlayStation pad on the RetroPad, as Beetle PSX (`mednafen_psx_hw`) describes it
 * (libretro/beetle-psx-libretro, libretro.cpp's input descriptors): the face buttons where the
 * RetroPad's sit, Cross the bottom one (B). Left stick for an analog pad. */
const BEETLE_PAD: Readonly<Record<string, string>> = {
    Cross: 'B',
    Circle: 'A',
    Square: 'Y',
    Triangle: 'X',
    L1: 'L',
    R1: 'R',
    L2: 'L2',
    R2: 'R2',
    Select: 'SELECT',
    Start: 'START',
    Up: 'UP',
    Down: 'DOWN',
    Left: 'LEFT',
    Right: 'RIGHT',
};

/** The PlayStation cores a headless recipe can press buttons in. */
export const PSX_PRESS_MAPS: PressMaps = {
    'retroarch:mednafen_psx_hw': retroPadKeys(BEETLE_PAD),
};
