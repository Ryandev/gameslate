/*
 * The console's buttons, as a headless run on the gaming PC names them (`gs-game press`,
 * `gs-game recipe`), and what each emulator takes for them: the one place the map lives
 * (docs/emulator-driving.md, "Headless runs on the gaming PC").
 *
 * - RPCS3 reads a Keyboard pad for player 1 in GameSlate's own headless profile
 *   (headless-profiles.ts writes that pad from this table), so a button is an X key, pressed with
 *   XTEST into the headless display. Each key has its X keysym name (`drive press`) and the name
 *   RPCS3's keyboard pad config gives it (Qt's key names).
 * - RetroArch takes its network RetroPad (`pad:<BUTTON>`, retroarch-pad.ts), enabled only for
 *   headless runs, so the player's keyboard binds are never read or changed. Which RetroPad button
 *   a console button is depends on the core: the Dolphin core's GameCube pad is its
 *   `descGC` input descriptors (libretro/dolphin, Source/Core/DolphinLibretro/Input.cpp).
 */

/** A key an emulator reads as a pad button: its X keysym name, and RPCS3's name for it. */
export interface PadKey {
    keysym: string;
    qt: string;
}

/** RPCS3's Keyboard pad: the DualShock 3's buttons. Proved: Cross (2026-12-14, Demon's Souls). */
export const RPCS3_KEYS: Readonly<Record<string, PadKey>> = {
    Cross: { keysym: 'x', qt: 'X' },
    Circle: { keysym: 'c', qt: 'C' },
    Square: { keysym: 'z', qt: 'Z' },
    Triangle: { keysym: 'v', qt: 'V' },
    Start: { keysym: 'Return', qt: 'Return' },
    Select: { keysym: 'space', qt: 'Space' },
    'PS Button': { keysym: 'BackSpace', qt: 'Backspace' },
    Up: { keysym: 'Up', qt: 'Up' },
    Down: { keysym: 'Down', qt: 'Down' },
    Left: { keysym: 'Left', qt: 'Left' },
    Right: { keysym: 'Right', qt: 'Right' },
    L1: { keysym: 'q', qt: 'Q' },
    R1: { keysym: 'e', qt: 'E' },
    L2: { keysym: '1', qt: '1' },
    R2: { keysym: '3', qt: '3' },
    L3: { keysym: 'f', qt: 'F' },
    R3: { keysym: 'g', qt: 'G' },
};

/** The Dolphin core's GameCube pad on the RetroPad. Proved: Start (2026-12-14, Wind Waker). */
const DOLPHIN_PAD: Readonly<Record<string, string>> = {
    A: 'A',
    B: 'B',
    X: 'X',
    Y: 'Y',
    Z: 'R',
    L: 'L2',
    R: 'R2',
    Start: 'START',
    Up: 'UP',
    Down: 'DOWN',
    Left: 'LEFT',
    Right: 'RIGHT',
};

/* the control stick pushed all the way (libretro's axes: right is +x, down is +y); some menus
 * read only the stick: Wind Waker's Yes / No ignored the D-pad (2026-12-14) */
const DOLPHIN_STICK: Readonly<Record<string, string>> = {
    'Stick Up': 'LSTICK:0,-1',
    'Stick Down': 'LSTICK:0,1',
    'Stick Left': 'LSTICK:-1,0',
    'Stick Right': 'LSTICK:1,0',
};

/** The emulators a headless run can press buttons in: `rpcs3`, or `retroarch:<core>`. */
const PRESS_KEYS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    rpcs3: Object.fromEntries(Object.entries(RPCS3_KEYS).map(([b, k]) => [b, k.keysym])),
    'retroarch:dolphin': Object.fromEntries(
        Object.entries({ ...DOLPHIN_PAD, ...DOLPHIN_STICK }).map(([b, pad]) => [b, `pad:${pad}`]),
    ),
};

/** The buttons `emulator` takes; throws naming the emulators known. */
export function buttonsOf(emulator: string): readonly string[] {
    const keys = PRESS_KEYS[emulator];
    if (!keys)
        throw new Error(
            `no button map for "${emulator}" (known: ${Object.keys(PRESS_KEYS).join(', ')}); add one in headless-buttons.ts`,
        );
    return Object.keys(keys);
}

/** The `drive press` key that presses `button` in `emulator` (an X keysym, or `pad:<BUTTON>`). */
export function buttonToPressKey(emulator: string, button: string): string {
    const key = PRESS_KEYS[emulator]?.[button];
    if (key === undefined)
        throw new Error(
            `"${button}" isn't a button of ${emulator} (${buttonsOf(emulator).join(', ')})`,
        );
    return key;
}
