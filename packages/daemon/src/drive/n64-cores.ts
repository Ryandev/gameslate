import path from 'node:path';
import type { N64Button } from './bk2.js';

/*
 * The libretro N64 cores `drive tas` can replay a movie in, and what each needs. Both read the
 * left stick the same way (emulate_game_controller_via_libretro.c): after a radial deadzone,
 * N64 units = round(axis × 80 / 32768 × sensitivity / 100). With the deadzone at 0 that's exact
 * per axis, so the range a movie can reach is set by the highest sensitivity:
 *
 * - mupen64plus-next tops out at 150%: ±119 (120 would need axis 32768). Yoshi's Story's 100%
 *   movie holds ±127/−128 on 993 of its first 8310 frames, and the game reads the raw value.
 * - parallel-n64 offers 200%: 160 units span the axis, so −128..127 are all exact.
 *
 * Both ask for buttons one at a time. N64 A goes on RetroPad B, B on Y, Z on L2 in both, but the
 * C buttons differ (`buttonIds`):
 *
 * - mupen64plus-next runs with `alt-map` ("Independent C-button Controls"), which reads every C
 *   button from a RetroPad button of its own (emulate_game_controller_via_libretro.c,
 *   inputGetKeys_default: C Right on R, C Left on L, C Down on A, C Up on X, R on R2, L on
 *   Select), so a frame can hold C Left and C Right together, as a real pad can (Pokémon
 *   Stadium's 5014S does on 5 frames).
 * - parallel-n64 keeps the default map, C buttons on the right stick: one direction per axis,
 *   so a frame holding opposite C buttons sends neither, and the run counts it. Its alt-map
 *   isn't used: its input code picks per-game layouts by ROM name, and the stable-cores build's
 *   version of it wasn't checked.
 */

/** RetroPad ids (libretro.h RETRO_DEVICE_ID_JOYPAD_*) */
const RETROPAD = { B: 0, Y: 1, SELECT: 2, START: 3, UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7 } as const;
const RETROPAD_SHOULDERS = { A: 8, X: 9, L: 10, R: 11, L2: 12, R2: 13 } as const;

const DEFAULT_MAP = {
    A: RETROPAD.B,
    B: RETROPAD.Y,
    Start: RETROPAD.START,
    'DPad U': RETROPAD.UP,
    'DPad D': RETROPAD.DOWN,
    'DPad L': RETROPAD.LEFT,
    'DPad R': RETROPAD.RIGHT,
    L: RETROPAD_SHOULDERS.L,
    R: RETROPAD_SHOULDERS.R,
    Z: RETROPAD_SHOULDERS.L2,
    'C Up': null,
    'C Down': null,
    'C Left': null,
    'C Right': null,
} as const satisfies Readonly<Record<N64Button, number | null>>;

/* mupen64plus-next with alt-map = True */
const INDEPENDENT_C_MAP = {
    ...DEFAULT_MAP,
    L: RETROPAD.SELECT,
    R: RETROPAD_SHOULDERS.R2,
    'C Up': RETROPAD_SHOULDERS.X,
    'C Down': RETROPAD_SHOULDERS.A,
    'C Left': RETROPAD_SHOULDERS.L,
    'C Right': RETROPAD_SHOULDERS.R,
} as const satisfies Readonly<Record<N64Button, number | null>>;

export interface N64Core {
    name: string;
    /** RetroPad axis units per N64 stick unit */
    stickUnitsPerN64: number;
    /** the N64 stick range this core can deliver exactly */
    stickMin: number;
    stickMax: number;
    /**
     * whether a replay can start from a snapshot's state. parallel-n64 can't: RetroArch loads a
     * replay's starting state before the first frame, and its unserialize failed there
     * ("Failed to deserialize checkpoint"), so every run plays from power-on.
     */
    resumable: boolean;
    /** core options the conversion and the snapshots rely on */
    options: Readonly<Record<string, string>>;
    /** N64 button -> RetroPad id, under `options`; null goes through the right stick */
    buttonIds: Readonly<Record<N64Button, number | null>>;
}

const AXIS_SPAN = 32768;
const N64_UNITS_AT_100 = 80;

function stickUnits(sensitivityPercent: number): number {
    return AXIS_SPAN / ((N64_UNITS_AT_100 * sensitivityPercent) / 100);
}

const MUPEN_SENSITIVITY = 150;
const PARALLEL_SENSITIVITY = 200;

export const N64_CORES: Readonly<Record<string, N64Core>> = {
    mupen64plus_next: {
        name: 'mupen64plus-next',
        stickUnitsPerN64: stickUnits(MUPEN_SENSITIVITY),
        stickMin: -119,
        stickMax: 119,
        resumable: true,
        options: {
            'mupen64plus-astick-deadzone': '0',
            'mupen64plus-astick-sensitivity': String(MUPEN_SENSITIVITY),
            'mupen64plus-alt-map': 'True',
            /* angrylion draws into RDRAM, so the screen is in the state; GLideN64 left it black */
            'mupen64plus-rdp-plugin': 'angrylion',
            'mupen64plus-cpucore': 'dynamic_recompiler',
            'mupen64plus-pak1': 'none',
        },
        buttonIds: INDEPENDENT_C_MAP,
    },
    parallel_n64: {
        name: 'parallel-n64',
        stickUnitsPerN64: stickUnits(PARALLEL_SENSITIVITY),
        stickMin: -128,
        stickMax: 127,
        resumable: false,
        options: {
            'parallel-n64-astick-deadzone': '0',
            'parallel-n64-astick-sensitivity': String(PARALLEL_SENSITIVITY),
            'parallel-n64-astick-snap-angle-active': 'disabled',
            'parallel-n64-alt-map': 'disabled',
            'parallel-n64-gfxplugin': 'angrylion',
            'parallel-n64-cpucore': 'dynamic_recompiler',
            'parallel-n64-pak1': 'none',
        },
        buttonIds: DEFAULT_MAP,
    },
};

/** The core a libretro library is (by its file name: `parallel_n64_libretro.so`). */
export function n64CoreOf(library: string): N64Core {
    const id = path.basename(library).replace(/_libretro\.(so|dll|dylib)$/, '');
    const core = N64_CORES[id];
    if (!core) {
        throw new Error(
            `${library} isn't a core drive tas knows (${Object.keys(N64_CORES).join(', ')})`,
        );
    }
    return core;
}

/** `key = "value"` lines (RetroArch's core-options format) as a map. */
export function parseCoreOptions(text: string): Record<string, string> {
    const options: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        if (line.trim() === '' || line.trim().startsWith('#')) continue;
        const m = /^\s*([\w-]+)\s*=\s*"([^"]*)"\s*$/.exec(line);
        if (!m?.[1] || m[2] === undefined) throw new Error(`"${line}" isn't key = "value"`);
        options[m[1]] = m[2];
    }
    return options;
}
