import { describe, expect, it } from 'vitest';
import type { N64Button } from './bk2.js';
import { N64_CORES, type N64Core } from './n64-cores.js';
import { encodeReplay, padEvents } from './retroarch-replay.js';

function core(id: string): N64Core {
    const found = N64_CORES[id];
    if (!found) throw new Error(id);
    return found;
}
const mupen = core('mupen64plus_next');
const parallel = core('parallel_n64');
const mupenPadEvents = (p: Parameters<typeof padEvents>[0]) => padEvents(p, mupen);

const pad = (x: number, y: number, ...buttons: N64Button[]) => ({
    x,
    y,
    buttons: new Set(buttons),
});

/* the core's conversion (emulate_game_controller_via_libretro.c), deadzone 0 and sensitivity 150 */
function coreStick(ax: number, ay: number, sensitivity: number): { x: number; y: number } {
    if (ax === 0 && ay === 0) return { x: 0, y: 0 };
    const radius = ((Math.sqrt(ax * ax + ay * ay) * 80) / 32768) * (sensitivity / 100);
    const angle = Math.atan2(ay, ax);
    const round = (v: number) => Math.floor(v + 0.5);
    /* + 0 turns -0 into 0, as the core's int32 does */
    return { x: round(radius * Math.cos(angle)) + 0, y: -round(radius * Math.sin(angle)) + 0 };
}

describe('RetroArch replays for mupen64plus-next', () => {
    it('sends the buttons as a RetroPad mask, in the core’s layout', () => {
        const { events } = mupenPadEvents(pad(0, 0, 'A', 'B', 'Start', 'Z', 'DPad U'));
        expect(events[0]).toEqual({
            port: 0,
            device: 1,
            index: 0,
            id: 256,
            value: 0b1_0000_0001_1011,
        });
    });

    /* the stable-cores mupen64plus-next asks button by button: with only the mask, no press arrived */
    it('also sends each button on its own', () => {
        const { events } = mupenPadEvents(pad(0, 0, 'A', 'Start', 'Z'));
        const buttons = events
            .filter(e => e.device === 1 && e.id !== 256)
            .map(e => [e.id, e.value]);
        expect(buttons.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))).toEqual([
            [0, 1],
            [3, 1],
            [12, 1],
        ]);
    });

    it('sends C buttons as the right stick', () => {
        const { events } = mupenPadEvents(pad(0, 0, 'C Left', 'C Down'));
        expect(events).toEqual([
            { port: 0, device: 5, index: 1, id: 0, value: -0x7fff },
            { port: 0, device: 5, index: 1, id: 1, value: 0x7fff },
        ]);
        expect(() => mupenPadEvents(pad(0, 0, 'C Left', 'C Right'))).toThrow(/together/);
    });

    it.each([
        [mupen, 150],
        [parallel, 200],
    ])('reaches every stick value %s can give back exactly', (c, sensitivity) => {
        const values = [-128, -127, -119, -79, -40, -1, 0, 1, 33, 79, 119, 127];
        for (let x = c.stickMin; x <= c.stickMax; x++) {
            for (const y of values.filter(v => v >= c.stickMin && v <= c.stickMax)) {
                const { events } = padEvents(pad(x, y), c);
                const axis = (id: number) =>
                    events.find(e => e.device === 5 && e.index === 0 && e.id === id)?.value ?? 0;
                expect(coreStick(axis(0), axis(1), sensitivity)).toEqual({ x, y });
            }
        }
    });

    it('sends a real stick unchanged through parallel-n64, and clamps through mupen64plus-next', () => {
        expect(padEvents(pad(127, -128), parallel).clamped).toBe(false);
        expect(mupenPadEvents(pad(127, -128)).clamped).toBe(true);
        expect(mupenPadEvents(pad(119, -119)).clamped).toBe(false);
        expect(mupenPadEvents(pad(127, 0)).events.find(e => e.device === 5)?.value).toBe(
            Math.round((119 * 32768) / 120),
        );
    });

    it('writes a version 1 replay: header, then per frame keys, events and the next token', () => {
        const replay = encodeReplay([[], [{ port: 0, device: 1, index: 0, id: 256, value: 8 }]]);
        expect(replay.readUInt32LE(0)).toBe(0x42535632);
        expect(replay.readUInt32LE(4)).toBe(1);
        expect(replay.readUInt32LE(12)).toBe(0);
        /* frame 0: no keys, no events, 'f' */
        expect([...replay.subarray(24, 28)]).toEqual([0, 0, 0, 0x66]);
        /* frame 1: no keys, one event */
        expect(replay.readUInt16LE(29)).toBe(1);
        expect([...replay.subarray(31, 35)]).toEqual([0, 1, 0, 0]);
        expect(replay.readUInt16LE(35)).toBe(256);
        expect(replay.readInt16LE(37)).toBe(8);
        expect(replay[39]).toBe(0x66);
        expect(replay.length).toBe(40);
    });

    it('writes a version 2 replay that starts from a core state', () => {
        const state = Buffer.from('M64+SAVE state');
        const replay = encodeReplay([[], []], state);
        expect(replay.readUInt32LE(4)).toBe(2);
        expect(replay.readUInt32LE(24)).toBe(2);
        /* uncompressed, raw, and its three sizes */
        expect([replay[40], replay[41]]).toEqual([0, 0]);
        expect([42, 46, 50].map(at => replay.readUInt32LE(at))).toEqual([14, 14, 14]);
        expect(replay.subarray(54, 68).toString()).toBe('M64+SAVE state');
        /* each frame: a back reference, no keys, no events, 'f' */
        expect([...replay.subarray(68)]).toEqual([
            0, 0, 0, 0, 0, 0, 0, 0x66, 0, 0, 0, 0, 0, 0, 0, 0x66,
        ]);
    });
});
