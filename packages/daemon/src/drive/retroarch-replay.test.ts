import { describe, expect, it } from 'vitest';
import type { MovieFrame, N64Button } from './bk2.js';
import { N64_CORES, type N64Core } from './n64-cores.js';
import { encodeReplay, type InputEvent, padEvents } from './retroarch-replay.js';
import { idleMovie } from './attract.js';
import { readBk2 } from './bk2.js';
import { allowsOppositeC, checkOppositeC, planTasRun, replayOf } from './tas-run.js';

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

/*
 * How RetroArch 1.22.2 reads a replay played with `-P` (task_movie.c bsv_movie_init_playback,
 * bsvmovie.c bsv_movie_reset_playback and bsv_movie_read_next_events): the 40-byte header
 * whatever the version (a v1 header with a state, which we never write, is left out); a v2
 * checkpoint; then frames, each ended by its token. Written from the source's facts, not copied;
 * the live run of 5014S to frame 1600 (docs/emulator-driving.md) is what confirms the model.
 */
function playBack(replay: Buffer): InputEvent[][] {
    const headerBytes = 40;
    const version = replay.readUInt32LE(4);
    let at = headerBytes;
    if (version >= 2) at += 2 + 12 + replay.readUInt32LE(at + 10);
    const frames: InputEvent[][] = [];
    while (at < replay.length) {
        if (version >= 2) at += 4;
        at += 1 + (replay[at] ?? 0) * 12;
        const count = replay.readUInt16LE(at);
        at += 2;
        const events: InputEvent[] = [];
        for (let i = 0; i < count; i++, at += 8) {
            events.push({
                port: replay.readUInt8(at),
                device: replay.readUInt8(at + 1),
                index: replay.readUInt8(at + 2),
                id: replay.readUInt16LE(at + 4),
                value: replay.readInt16LE(at + 6),
            });
        }
        const token = replay.readUInt8(at++);
        if (token !== 0x66) throw new Error(`Invalid replay token 0x${token.toString(16)}`);
        frames.push(events);
    }
    return frames;
}

describe('RetroArch replays for the N64 cores', () => {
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

    /* alt-map's layout (emulate_game_controller_via_libretro.c, inputGetKeys_default) */
    it.each<[N64Button, number]>([
        ['A', 0 /* B */],
        ['B', 1 /* Y */],
        ['Start', 3],
        ['DPad U', 4],
        ['DPad D', 5],
        ['DPad L', 6],
        ['DPad R', 7],
        ['Z', 12 /* L2 */],
        ['L', 2 /* Select */],
        ['R', 13 /* R2 */],
        ['C Up', 9 /* X */],
        ['C Down', 8 /* A */],
        ['C Left', 10 /* L */],
        ['C Right', 11 /* R */],
    ])('sends %s as RetroPad %i, alone', (button, id) => {
        expect(mupen.options['mupen64plus-alt-map']).toBe('True');
        expect(mupenPadEvents(pad(0, 0, button)).events).toEqual([
            { port: 0, device: 1, index: 0, id: 256, value: 1 << id },
            { port: 0, device: 1, index: 0, id, value: 1 },
        ]);
    });

    /* Pokémon Stadium's 5014S holds C Left and C Right together on 5 frames (2026-12-08) */
    it.each<[string, N64Button[], number[]]>([
        ['C Left and C Right', ['C Left', 'C Right'], [10, 11]],
        ['C Up and C Down', ['C Up', 'C Down'], [8, 9]],
        [
            'all four, with A and B',
            ['A', 'B', 'C Up', 'C Down', 'C Left', 'C Right'],
            [0, 1, 8, 9, 10, 11],
        ],
    ])('sends %s held together, each as its button', (_, buttons, ids) => {
        const { events, oppositeC } = mupenPadEvents(pad(0, 0, ...buttons));
        expect(oppositeC).toBe(false);
        expect(events.filter(e => e.device === 5)).toEqual([]);
        expect(events.find(e => e.id === 256)?.value).toBe(ids.reduce((m, id) => m | (1 << id), 0));
        expect(
            events
                .filter(e => e.id !== 256)
                .map(e => e.id)
                .sort((a, b) => a - b),
        ).toEqual(ids);
    });

    /* parallel-n64's default map (alt-map disabled) */
    it.each<[N64Button, number, number]>([
        ['A', 0 /* B */, 0b1],
        ['B', 1 /* Y */, 0b10],
        ['Start', 3, 0b1000],
        ['DPad U', 4, 0b1_0000],
        ['DPad D', 5, 0b10_0000],
        ['DPad L', 6, 0b100_0000],
        ['DPad R', 7, 0b1000_0000],
        ['L', 10, 0b100_0000_0000],
        ['R', 11, 0b1000_0000_0000],
        ['Z', 12 /* L2 */, 0b1_0000_0000_0000],
    ])('sends %s through parallel-n64 as RetroPad %i', (button, id, mask) => {
        expect(padEvents(pad(0, 0, button), parallel).events).toEqual([
            { port: 0, device: 1, index: 0, id: 256, value: mask },
            { port: 0, device: 1, index: 0, id, value: 1 },
        ]);
    });

    /* parallel-n64 keeps the default map: C buttons on the right stick, one way per axis */
    it.each<[string, N64Button[], Array<[number, number]>, boolean]>([
        ['C Left', ['C Left'], [[0, -0x7fff]], false],
        [
            'C Right and C Down',
            ['C Right', 'C Down'],
            [
                [0, 0x7fff],
                [1, 0x7fff],
            ],
            false,
        ],
        ['C Left and C Right', ['C Left', 'C Right'], [], true],
        ['C Up and C Down', ['C Up', 'C Down'], [], true],
        ['C Left, C Right and C Up', ['C Left', 'C Right', 'C Up'], [[1, -0x7fff]], true],
    ])('sends %s through parallel-n64 as the right stick', (_, buttons, axes, opposite) => {
        const { events, oppositeC } = padEvents(pad(0, 0, ...buttons), parallel);
        expect(oppositeC).toBe(opposite);
        expect(events.filter(e => e.device === 5).map(e => [e.id, e.value])).toEqual(axes);
        expect(events.filter(e => e.device === 1)).toEqual([]);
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

    it('writes a version 1 replay: header, padding, then per frame keys, events and the next token', () => {
        const replay = encodeReplay([[], [{ port: 0, device: 1, index: 0, id: 256, value: 8 }]]);
        expect(replay.readUInt32LE(0)).toBe(0x42535632);
        expect(replay.readUInt32LE(4)).toBe(1);
        expect(replay.readUInt32LE(12)).toBe(0);
        /* the 24-byte v1 header, then zeros to byte 40, where RetroArch 1.22 reads from */
        expect([...replay.subarray(24, 40)]).toEqual(new Array(16).fill(0));
        /* frame 0: no keys, no events, 'f' */
        expect([...replay.subarray(40, 44)]).toEqual([0, 0, 0, 0x66]);
        /* frame 1: no keys, one event */
        expect(replay.readUInt16LE(45)).toBe(1);
        expect([...replay.subarray(47, 51)]).toEqual([0, 1, 0, 0]);
        expect(replay.readUInt16LE(51)).toBe(256);
        expect(replay.readInt16LE(53)).toBe(8);
        expect(replay[55]).toBe(0x66);
        expect(replay.length).toBe(56);
    });

    /* Pokémon Stadium's 5014S holds the stick from frame 0: read from byte 40, a v1 replay without
       the padding lost its first frames and ended on "Invalid replay token 0x0" (2026-12-07) */
    it('plays back as RetroArch 1.22.2 reads it, input from the first frame on', () => {
        const stick = (value: number): InputEvent => ({
            port: 0,
            device: 5,
            index: 0,
            id: 0,
            value,
        });
        const frames = [[stick(546)], [stick(546)], [stick(819)], [], [stick(-273)], []];
        expect(playBack(encodeReplay(frames))).toEqual(frames);
        expect(playBack(encodeReplay(frames, Buffer.from('M64+SAVE state')))).toEqual(frames);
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

    /* a hand-made movie: idle, then opposite C buttons on frames 2-4, as 5014S holds them */
    describe('a movie holding opposite C buttons', () => {
        const held: N64Button[][] = [
            [],
            ['C Up'],
            ['C Left', 'C Right'],
            ['C Left', 'C Right', 'A'],
            ['C Up', 'C Down'],
            [],
        ];
        const movie: MovieFrame[] = held.map(b => ({ reset: false, pad: pad(0, 0, ...b) }));
        const play = planTasRun(movie, 0, movie.length);

        it('plays every frame through mupen64plus-next, both buttons held', () => {
            const { replay, oppositeC } = replayOf(movie, play, mupen, null);
            expect(oppositeC).toEqual([]);
            const masks = playBack(replay).map(
                events => events.find(e => e.device === 1 && e.id === 256)?.value ?? 0,
            );
            expect(masks).toEqual([
                0,
                1 << 9,
                0b1100_0000_0000,
                0b1100_0000_0001,
                0b11_0000_0000,
                0,
            ]);
        });

        /* sending neither is input the movie never recorded: refused unless --opposite-c allow */
        it.each<[string, N64Core, boolean, string | RegExp | null]>([
            ['through mupen64plus-next', mupen, false, null],
            [
                'through parallel-n64, not allowed',
                parallel,
                false,
                /^3 frames \(first at 2, 3, 4\) hold opposite C buttons, which parallel-n64 sends .*mupen64plus_next replays them exactly; --opposite-c allow/,
            ],
            [
                'through parallel-n64, allowed',
                parallel,
                true,
                '3 frames (first at 2, 3, 4) held opposite C buttons, sent as neither',
            ],
        ])('checks the movie %s', (_, c, allow, outcome) => {
            const found = replayOf(movie, play, c, null).oppositeC;
            if (outcome instanceof RegExp)
                expect(() => checkOppositeC(found, c, allow)).toThrow(outcome);
            else expect(checkOppositeC(found, c, allow)).toBe(outcome);
        });

        it('passes a movie without opposite C buttons, allowed or not', () => {
            expect(checkOppositeC([], parallel, false)).toBeNull();
            expect(checkOppositeC([], parallel, true)).toBeNull();
        });

        it('names the first five frames, from where a resumed play starts', () => {
            const long: MovieFrame[] = [
                { reset: false, pad: pad(0, 0) },
                ...new Array<MovieFrame>(8).fill({
                    reset: false,
                    pad: pad(0, 0, 'C Up', 'C Down'),
                }),
            ];
            const { oppositeC } = replayOf(long, planTasRun(long, 0, 9), parallel, null);
            expect(oppositeC).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
            expect(checkOppositeC(oppositeC, parallel, true)).toBe(
                '8 frames (first at 1, 2, 3, 4, 5) held opposite C buttons, sent as neither',
            );
            expect(
                replayOf(long, { from: 4, to: 9, resume: true }, parallel, null).oppositeC,
            ).toEqual([5, 6, 7, 8]);
        });

        it('names the frames clamped, from where a resumed play starts', () => {
            const long: MovieFrame[] = [
                { reset: false, pad: pad(0, 0) },
                ...new Array<MovieFrame>(8).fill({ reset: false, pad: pad(127, -128) }),
            ];
            expect(replayOf(long, planTasRun(long, 0, 9), mupen, null).clamped).toEqual([
                1, 2, 3, 4, 5, 6, 7, 8,
            ]);
            expect(replayOf(long, { from: 4, to: 9, resume: true }, mupen, null).clamped).toEqual([
                5, 6, 7, 8,
            ]);
        });

        it.each<[string | undefined, boolean | RegExp]>([
            [undefined, false],
            ['allow', true],
            ['yes', /--opposite-c takes "allow", not "yes"/],
        ])('reads --opposite-c %s', (value, outcome) => {
            const flags = new Map(value === undefined ? [] : [['opposite-c', value]]);
            if (outcome instanceof RegExp) expect(() => allowsOppositeC(flags)).toThrow(outcome);
            else expect(allowsOppositeC(flags)).toBe(outcome);
        });

        it('counts the frames parallel-n64 sends as neither', () => {
            const { replay, oppositeC } = replayOf(movie, play, parallel, null);
            expect(oppositeC).toEqual([2, 3, 4]);
            const played = playBack(replay);
            expect(played[2]).toEqual([]);
            expect(played[3]).toEqual([
                { port: 0, device: 1, index: 0, id: 256, value: 1 },
                { port: 0, device: 1, index: 0, id: 0, value: 1 },
            ]);
            expect(played[4]).toEqual([]);
        });
    });

    /* `drive attract --retroarch`: its movie, as tas-run hands it to RetroArch */
    describe('an attract run', () => {
        const rom = Buffer.alloc(0x1000);
        rom.writeUInt32BE(0x80371240, 0);
        /* bsvmovie.c: version 1 starts from the running core (power-on), version 2 from a state */
        const replayVersion = (replay: Buffer) => replay.readUInt32LE(4);
        const attract = (presses: Array<{ frame: number; button: 'A' | 'Start' }>) =>
            readBk2(
                idleMovie({
                    frames: 1000,
                    rom,
                    romSha1: 'ab'.repeat(20),
                    bizhawkVersion: '2.9.1',
                    presses,
                }),
            ).frames;

        it('plays from power-on with no input on any frame', () => {
            const { replay, length, clamped } = replayOf(
                attract([]),
                planTasRun(attract([]), 0, 600),
                mupen,
                null,
            );
            expect(replayVersion(replay)).toBe(1);
            expect([length, clamped]).toEqual([600, []]);
            expect(playBack(replay)).toEqual(new Array(600).fill([]));
        });

        it('holds a press on its four frames, and resumed past it sends nothing', () => {
            const frames = attract([{ frame: 300, button: 'Start' }]);
            const played = playBack(
                replayOf(frames, planTasRun(frames, 0, 600), mupen, null).replay,
            );
            const pressed = played.flatMap((events, f) => (events.length > 0 ? [f] : []));
            expect(pressed).toEqual([300, 301, 302, 303]);
            expect(played[300]).toEqual(padEvents(pad(0, 0, 'Start'), mupen).events);
            const resumed = replayOf(
                frames,
                planTasRun(frames, 600, 900),
                mupen,
                Buffer.from('state'),
            );
            expect(replayVersion(resumed.replay)).toBe(2);
            /* the snapshot's frame is stood in for by RetroArch's input-less one */
            expect(playBack(resumed.replay)).toEqual(new Array(299).fill([]));
        });
    });
});
