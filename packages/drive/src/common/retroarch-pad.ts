import dgram from 'node:dgram';
import { guard } from '@mabelguide/sdk';

/*
 * RetroArch's network RetroPad (`network_remote_enable`): buttons arrive over UDP, so a route
 * drives the game with no window focus at all (an unattended WSLg run never gets the keyboard).
 * Each packet is input_remote.c's `struct remote_message { int port, device, index, id;
 * uint16_t state; }`, native (little-endian on x86) and padded to 20 bytes.
 */

/** RetroPad button ids (libretro.h RETRO_DEVICE_ID_JOYPAD_*). */
export const PAD_BUTTONS: Readonly<Record<string, number>> = {
    B: 0,
    Y: 1,
    SELECT: 2,
    START: 3,
    UP: 4,
    DOWN: 5,
    LEFT: 6,
    RIGHT: 7,
    A: 8,
    X: 9,
    L: 10,
    R: 11,
    L2: 12,
    R2: 13,
};
const RETRO_DEVICE_JOYPAD = 1;
const RETRO_DEVICE_ANALOG = 5;
/* RETRO_DEVICE_INDEX_ANALOG_LEFT / _RIGHT, and the axes (RETRO_DEVICE_ID_ANALOG_X / _Y) */
const STICKS: Readonly<Record<string, number>> = { LSTICK: 0, RSTICK: 1 };
const AXIS_X = 0;
const AXIS_Y = 1;
/* a libretro analog axis spans ±32767 */
const AXIS_FULL = 32767;
const MESSAGE_BYTES = 20;
/** network_remote_base_port's default; player 1 listens on it */
export const PAD_PORT = 55400;
const PAD_PREFIX = 'pad:';

/** What a `drive press` pad key does: a button, or a stick pushed to (x, y) in -1..1. */
export type PadInput =
    { kind: 'button'; id: number } | { kind: 'stick'; index: number; x: number; y: number };

/* `pad:LSTICK:0.5,-1`: right is +x, down is +y (libretro's axes) */
function stickInput(key: string, name: string, at: string): PadInput {
    const index = STICKS[name];
    const [x, y] = at.split(',').map(Number);
    guard(
        index !== undefined &&
            x !== undefined &&
            y !== undefined &&
            [x, y].every(v => Math.abs(v) <= 1),
        `"${key}" isn't a stick push (pad:LSTICK:<x>,<y>, each -1..1)`,
    );
    return { kind: 'stick', index, x, y };
}

/** The RetroPad input a `drive press` key names (`pad:START`, `pad:LSTICK:1,0`), or null for a
 * keyboard key. */
export function padInput(key: string): PadInput | null {
    if (!key.startsWith(PAD_PREFIX)) return null;
    const [name = '', at] = key.slice(PAD_PREFIX.length).toUpperCase().split(':');
    if (at !== undefined) return stickInput(key, name, at);
    const id = PAD_BUTTONS[name];
    guard(
        id !== undefined,
        `"${key}" isn't a RetroPad button (${Object.keys(PAD_BUTTONS).join(' ')})`,
    );
    return { kind: 'button', id };
}

/** One remote_message for player 1: `state` is the button's 0/1, or an axis value (int16). */
export function padMessage(device: number, index: number, id: number, state: number): Buffer {
    const msg = Buffer.alloc(MESSAGE_BYTES);
    msg.writeInt32LE(0, 0);
    msg.writeInt32LE(device, 4);
    msg.writeInt32LE(index, 8);
    msg.writeInt32LE(id, 12);
    msg.writeInt16LE(state, 16);
    return msg;
}

/* the messages that put an input down (or push a stick), and the ones that let it go */
function padMessages(input: PadInput): { down: Buffer[]; up: Buffer[] } {
    if (input.kind === 'button') {
        return {
            down: [padMessage(RETRO_DEVICE_JOYPAD, 0, input.id, 1)],
            up: [padMessage(RETRO_DEVICE_JOYPAD, 0, input.id, 0)],
        };
    }
    const axis = (id: number, v: number) =>
        padMessage(RETRO_DEVICE_ANALOG, input.index, id, Math.round(v * AXIS_FULL));
    return {
        down: [axis(AXIS_X, input.x), axis(AXIS_Y, input.y)],
        up: [axis(AXIS_X, 0), axis(AXIS_Y, 0)],
    };
}

/** Holds a RetroPad input for holdMs on RetroArch's network pad (a stick recentres after). */
export async function pressPad(input: PadInput, holdMs: number, port = PAD_PORT): Promise<void> {
    const socket = dgram.createSocket('udp4');
    const send = (msg: Buffer) =>
        new Promise<void>((resolve, reject) =>
            socket.send(msg, port, '127.0.0.1', e => (e ? reject(e) : resolve())),
        );
    const { down, up } = padMessages(input);
    try {
        for (const m of down) await send(m);
        await new Promise(resolve => setTimeout(resolve, holdMs));
        for (const m of up) await send(m);
    } finally {
        socket.close();
    }
}
