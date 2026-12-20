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
 *   `descGC` input descriptors (libretro/dolphin, Source/Core/DolphinLibretro/Input.cpp), the Flycast core's Dreamcast pad its
 *   `MDT_SegaController` descriptors.
 * - Xenia reads the keyboard as player 1's pad (`keyboard_mode = 1`, its WinKey binds) in
 *   GameSlate's own headless copy of it (xbox360/xenia-profile.ts writes the binds from this
 *   table), so a button is an X key pressed with XTEST into the headless display, which Wine
 *   hands to Xenia's window.
 */

import { guard } from '@gameslate/sdk';

/** A key an emulator reads as a pad button: its X keysym name, RPCS3's name for the key, and
 * RPCS3's name for the pad input where it isn't the button's name here (the sticks: RPCS3's
 * "Left Stick Up" is the "Stick Up" every emulator's table names). */
export interface PadKey {
    keysym: string;
    qt: string;
    setting?: string;
}

/** RPCS3's Keyboard pad: the DualShock 3's buttons, and each stick pushed all the way.
 * Proved: Cross (2026-12-14, Demon's Souls). */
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
    /* the sticks on the keys Xenia's are on */
    'Stick Up': { keysym: 'w', qt: 'W', setting: 'Left Stick Up' },
    'Stick Down': { keysym: 's', qt: 'S', setting: 'Left Stick Down' },
    'Stick Left': { keysym: 'a', qt: 'A', setting: 'Left Stick Left' },
    'Stick Right': { keysym: 'd', qt: 'D', setting: 'Left Stick Right' },
    'Right Stick Up': { keysym: 'i', qt: 'I', setting: 'Right Stick Up' },
    'Right Stick Down': { keysym: 'k', qt: 'K', setting: 'Right Stick Down' },
    'Right Stick Left': { keysym: 'j', qt: 'J', setting: 'Right Stick Left' },
    'Right Stick Right': { keysym: 'l', qt: 'L', setting: 'Right Stick Right' },
};

/** A key Xenia reads as a pad button: its X keysym name, the key as a WinKey bind names it (a
 * letter or digit, or a Windows virtual-key code), and the bind's name (`keybind_<bind>`). */
export interface XeniaKey {
    keysym: string;
    winkey: string;
    bind: string;
}

/** Xenia's pad on the keyboard: the Xbox 360 controller's buttons, every WinKey bind Xenia has
 * (`keybind_<name>` in its config). Proved: Start (2026-12-14, Sonic Unleashed: the intro to the
 * title screen). */
export const XENIA_KEYS: Readonly<Record<string, XeniaKey>> = {
    A: { keysym: 'z', winkey: 'Z', bind: 'a' },
    B: { keysym: 'x', winkey: 'X', bind: 'b' },
    X: { keysym: 'c', winkey: 'C', bind: 'x' },
    Y: { keysym: 'v', winkey: 'V', bind: 'y' },
    Start: { keysym: 'Return', winkey: '0x0D', bind: 'start' },
    Back: { keysym: 'BackSpace', winkey: '0x08', bind: 'back' },
    LB: { keysym: 'q', winkey: 'Q', bind: 'left_shoulder' },
    RB: { keysym: 'e', winkey: 'E', bind: 'right_shoulder' },
    LT: { keysym: '1', winkey: '1', bind: 'left_trigger' },
    RT: { keysym: '3', winkey: '3', bind: 'right_trigger' },
    LS: { keysym: 'f', winkey: 'F', bind: 'left_thumb' },
    RS: { keysym: 'g', winkey: 'G', bind: 'right_thumb' },
    Up: { keysym: 'Up', winkey: '0x26', bind: 'dpad_up' },
    Down: { keysym: 'Down', winkey: '0x28', bind: 'dpad_down' },
    Left: { keysym: 'Left', winkey: '0x25', bind: 'dpad_left' },
    Right: { keysym: 'Right', winkey: '0x27', bind: 'dpad_right' },
    'Stick Up': { keysym: 'w', winkey: 'W', bind: 'left_thumb_up' },
    'Stick Down': { keysym: 's', winkey: 'S', bind: 'left_thumb_down' },
    'Stick Left': { keysym: 'a', winkey: 'A', bind: 'left_thumb_left' },
    'Stick Right': { keysym: 'd', winkey: 'D', bind: 'left_thumb_right' },
    'Right Stick Up': { keysym: 'i', winkey: 'I', bind: 'right_thumb_up' },
    'Right Stick Down': { keysym: 'k', winkey: 'K', bind: 'right_thumb_down' },
    'Right Stick Left': { keysym: 'j', winkey: 'J', bind: 'right_thumb_left' },
    'Right Stick Right': { keysym: 'l', winkey: 'L', bind: 'right_thumb_right' },
    Guide: { keysym: 'Home', winkey: '0x24', bind: 'guide' },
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

/* half way between two directions, pushed all the way: a 3D game's run is the camera's way plus
 * the stick's, so a turn of 45 needs one (Wind Waker's walk into a pot beside Link, 2026-12-15) */
const DIAGONAL = Math.SQRT1_2.toFixed(4);
const DOLPHIN_DIAGONALS: Readonly<Record<string, string>> = {
    'Stick Up Left': `LSTICK:-${DIAGONAL},-${DIAGONAL}`,
    'Stick Up Right': `LSTICK:${DIAGONAL},-${DIAGONAL}`,
    'Stick Down Left': `LSTICK:-${DIAGONAL},${DIAGONAL}`,
    'Stick Down Right': `LSTICK:${DIAGONAL},${DIAGONAL}`,
};

/* the GameCube's C-stick, the RetroPad's right stick: in Wind Waker it turns the camera, and a held
 * Stick Up then runs Link the new way in a straight line (2026-12-15) */
const DOLPHIN_C_STICK: Readonly<Record<string, string>> = {
    'Right Stick Up': 'RSTICK:0,-1',
    'Right Stick Down': 'RSTICK:0,1',
    'Right Stick Left': 'RSTICK:-1,0',
    'Right Stick Right': 'RSTICK:1,0',
};

/** The Flycast core's Dreamcast pad on the RetroPad: its `MDT_SegaController` input descriptors
 * (flyinghead/flycast, shell/libretro/libretro.cpp), which put the console's A on the RetroPad's
 * B (the bottom face button) and its X on the RetroPad's Y, and the triggers on L2 and R2. */
const FLYCAST_PAD: Readonly<Record<string, string>> = {
    A: 'B',
    B: 'A',
    X: 'Y',
    Y: 'X',
    L: 'L2',
    R: 'R2',
    Start: 'START',
    Up: 'UP',
    Down: 'DOWN',
    Left: 'LEFT',
    Right: 'RIGHT',
};

/** The emulators a headless run can press buttons in: `rpcs3`, `xenia`, or `retroarch:<core>`. */
const PRESS_KEYS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    rpcs3: Object.fromEntries(Object.entries(RPCS3_KEYS).map(([b, k]) => [b, k.keysym])),
    xenia: Object.fromEntries(Object.entries(XENIA_KEYS).map(([b, k]) => [b, k.keysym])),
    'retroarch:dolphin': Object.fromEntries(
        Object.entries({
            ...DOLPHIN_PAD,
            ...DOLPHIN_STICK,
            ...DOLPHIN_DIAGONALS,
            ...DOLPHIN_C_STICK,
        }).map(([b, pad]) => [b, `pad:${pad}`]),
    ),
    /* the Dreamcast's analog stick is the RetroPad's left stick, as the GameCube's is */
    'retroarch:flycast': Object.fromEntries(
        Object.entries({ ...FLYCAST_PAD, ...DOLPHIN_STICK }).map(([b, pad]) => [b, `pad:${pad}`]),
    ),
};

/** Button maps by emulator, as `PRESS_KEYS` holds them: a console's own folder adds its maps
 * (drive's `psx/`), since shared code never names a console (docs/platforms.md). */
export type PressMaps = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** A map of a console's buttons onto the RetroPad, as `drive press` keys (`pad:<BUTTON>`). */
export function retroPadKeys(pad: Readonly<Record<string, string>>): Record<string, string> {
    return Object.fromEntries(Object.entries(pad).map(([b, k]) => [b, `pad:${k}`]));
}

/** The buttons `emulator` takes, from `PRESS_KEYS` and the consoles' `more`; throws naming the
 * emulators known. */
export function buttonsOf(emulator: string, more: PressMaps): readonly string[] {
    const keys = PRESS_KEYS[emulator] ?? more[emulator];
    guard(
        keys,
        `no button map for "${emulator}" (known: ${[...Object.keys(PRESS_KEYS), ...Object.keys(more)].join(', ')}); add one in headless-buttons.ts or the console's drive folder`,
    );
    return Object.keys(keys);
}

/** The `drive press` key that presses `button` in `emulator` (an X keysym, or `pad:<BUTTON>`). */
export function buttonToPressKey(emulator: string, button: string, more: PressMaps): string {
    const key = (PRESS_KEYS[emulator] ?? more[emulator])?.[button];
    if (key === undefined)
        throw new Error(
            `"${button}" isn't a button of ${emulator} (${buttonsOf(emulator, more).join(', ')})`,
        );
    return key;
}
