import type { N64Button, N64Pad } from './bk2.js';
import type { N64Core } from './n64-cores.js';
import { guard } from '@mabelguide/sdk';

/*
 * RetroArch replays (`.replay`, input/bsv/bsvmovie.c in 1.22): RetroArch plays one back by
 * answering the core's input calls from a per-frame table of (port, device, index, id) -> value,
 * so a frame's input reaches the core exactly, whenever in the frame the game reads its pad.
 *
 * - Version 1 starts from the running core: played from launch (`retroarch -P file`), frame 0
 *   is power-on.
 * - Version 2 starts from a checkpoint (the core's own serialized state), so a run picks up
 *   from a save state in a fresh RetroArch. Starting a replay in a running RetroArch
 *   (PLAY_REPLAY_SLOT) misread valid files and then crashed 1.22.2, so every run is a launch.
 *
 * When a replay runs out RetroArch pauses, so a replay of N frames stops after its Nth frame.
 *
 * A version 1 replay's frames start at byte 40, not 24: RetroArch 1.22's
 * bsv_movie_reset_playback reads the 40-byte v2 header for every version and seeks back to 24
 * only when a v1 header carries a state, so with none it reads frames from 40 (docs/emulator-
 * driving.md). The 16 bytes between are zeros: a RetroArch that reads from 24 meets a 0 token
 * and stops with "[Replay] Invalid replay token 0x0" rather than play shifted input. Drop them
 * once a RetroArch release reads v1 frames from 24 (master still didn't on 2026-12-07).
 */

const REPLAY_MAGIC = 0x42535632;
const HEADER_V2_WORDS = 10;
/** where RetroArch 1.22 starts reading a version 1 replay's frames (see above) */
const V1_FRAMES_AT = HEADER_V2_WORDS * 4;
/* task_movie.c's defaults for a state over 1 MB: block and superblock sizes, commit interval, threshold */
const V2_BLOCK_BYTES = 16384;
const V2_SUPERBLOCK_BLOCKS = 16;
const V2_CHECKPOINT_CONFIG = (4 << 24) | (2 << 16);
const CHECKPOINT_UNCOMPRESSED = 0;
const CHECKPOINT_RAW = 0;
const EVENT_BYTES = 8;
const TOKEN_REGULAR_FRAME = 'f'.charCodeAt(0);
/** bsv_movie_t's input_events[512] */
const MAX_EVENTS_PER_FRAME = 512;

/** libretro.h */
const DEVICE_JOYPAD = 1;
const DEVICE_ANALOG = 5;
const ANALOG_LEFT = 0;
const ANALOG_RIGHT = 1;
const ANALOG_X = 0;
const ANALOG_Y = 1;
const JOYPAD_MASK = 256;

/** One answer to a core's input_state(port, device, index, id). */
export interface InputEvent {
    port: number;
    device: number;
    index: number;
    id: number;
    value: number;
}

function replayHeader(frameCount: number, startState: Buffer | null): Buffer {
    if (!startState) {
        const header = Buffer.alloc(V1_FRAMES_AT);
        header.writeUInt32LE(REPLAY_MAGIC, 0);
        header.writeUInt32LE(1, 4);
        /* content CRC, state size and identifier stay 0: playback checks none of them; the
           zeros from byte 24 to 40 are the padding RetroArch 1.22 skips */
        return header;
    }
    const header = Buffer.alloc(HEADER_V2_WORDS * 4 + 2 + 12);
    header.writeUInt32LE(REPLAY_MAGIC, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(frameCount, 24);
    header.writeUInt32LE(V2_BLOCK_BYTES, 28);
    header.writeUInt32LE(V2_SUPERBLOCK_BLOCKS, 32);
    header.writeUInt32LE(V2_CHECKPOINT_CONFIG, 36);
    /* the starting checkpoint: compression, encoding, then its size raw, encoded and compressed */
    header.writeUInt8(CHECKPOINT_UNCOMPRESSED, 40);
    header.writeUInt8(CHECKPOINT_RAW, 41);
    for (const at of [42, 46, 50]) header.writeUInt32LE(startState.length, at);
    return Buffer.concat([header, startState]);
}

/**
 * A replay of these frames' input, from power-on, or from `startState` (a core state:
 * `coreStateOf` of a state file). An idle frame costs 4 bytes (8 from a state).
 */
export function encodeReplay(
    frames: ReadonlyArray<readonly InputEvent[]>,
    startState: Buffer | null = null,
): Buffer {
    /* version 2 frames start with a distance back to an earlier frame, used only to rewind */
    const backref = startState ? 4 : 0;
    const parts: Buffer[] = [replayHeader(frames.length, startState)];
    frames.forEach((events, frame) => {
        guard(
            events.length <= MAX_EVENTS_PER_FRAME,
            `frame ${frame} has ${events.length} input events; RetroArch keeps ${MAX_EVENTS_PER_FRAME}`,
        );
        const part = Buffer.alloc(backref + 1 + 2 + events.length * EVENT_BYTES + 1);
        /* no keyboard events */
        part.writeUInt8(0, backref);
        part.writeUInt16LE(events.length, backref + 1);
        events.forEach((e, i) => {
            const at = backref + 3 + i * EVENT_BYTES;
            part.writeUInt8(e.port, at);
            part.writeUInt8(e.device, at + 1);
            part.writeUInt8(e.index, at + 2);
            part.writeUInt16LE(e.id, at + 4);
            part.writeInt16LE(e.value, at + 6);
        });
        /* the token says what the next frame is; the last one's is read before RetroArch finds the end */
        part.writeUInt8(TOKEN_REGULAR_FRAME, part.length - 1);
        parts.push(part);
    });
    return Buffer.concat(parts);
}

/** the cores read the right stick as C buttons past 0x4000 */
const C_STICK_PRESS = 0x7fff;

/* one right-stick axis for a pair of C buttons: a stick points one way, so both held send neither */
function cAxis(
    buttons: ReadonlySet<N64Button>,
    negative: N64Button,
    positive: N64Button,
): { value: number; opposite: boolean } {
    const neg = buttons.has(negative);
    const pos = buttons.has(positive);
    if (neg && pos) return { value: 0, opposite: true };
    if (neg) return { value: -C_STICK_PRESS, opposite: false };
    return { value: pos ? C_STICK_PRESS : 0, opposite: false };
}

export interface PadEvents {
    events: InputEvent[];
    /** the stick was further out than the core can send, and was clamped */
    clamped: boolean;
    /** opposite C buttons were held, which the core's right stick can't send: neither was sent */
    oppositeC: boolean;
}

/** What `core` must be told, on player 1, for the console to read `pad` (n64-cores.ts). */
export function padEvents(pad: N64Pad, core: N64Core): PadEvents {
    const pressed: number[] = [];
    for (const button of pad.buttons) {
        const id = core.buttonIds[button];
        if (id !== null) pressed.push(id);
    }
    const mask = pressed.reduce((m, id) => m | (1 << id), 0);
    const clamp = (v: number) => Math.max(core.stickMin, Math.min(core.stickMax, v));
    const x = clamp(pad.x);
    const y = clamp(pad.y);
    /* C buttons the core reads as buttons are in the mask; the rest go on the right stick */
    const stickC = new Set([...pad.buttons].filter(b => core.buttonIds[b] === null));
    const cx = cAxis(stickC, 'C Left', 'C Right');
    const cy = cAxis(stickC, 'C Up', 'C Down');
    const values: Array<[number, number, number, number]> = [
        /* a core asks for the whole mask, or (without bitmask support) button by button */
        [DEVICE_JOYPAD, 0, JOYPAD_MASK, mask],
        ...pressed.map((id): [number, number, number, number] => [DEVICE_JOYPAD, 0, id, 1]),
        [DEVICE_ANALOG, ANALOG_LEFT, ANALOG_X, Math.round(x * core.stickUnitsPerN64)],
        /* RetroPad y grows downwards, the N64's upwards */
        [DEVICE_ANALOG, ANALOG_LEFT, ANALOG_Y, -Math.round(y * core.stickUnitsPerN64)],
        [DEVICE_ANALOG, ANALOG_RIGHT, ANALOG_X, cx.value],
        [DEVICE_ANALOG, ANALOG_RIGHT, ANALOG_Y, cy.value],
    ];
    /* RetroArch answers 0 for anything the frame doesn't list */
    const events = values
        .filter(([, , , value]) => value !== 0)
        .map(([device, index, id, value]) => ({ port: 0, device, index, id, value }));
    return {
        events,
        clamped: x !== pad.x || y !== pad.y,
        oppositeC: cx.opposite || cy.opposite,
    };
}
