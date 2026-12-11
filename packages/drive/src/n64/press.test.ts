import { describe, expect, it } from 'vitest';
import { recipeQuiet, tasInput } from './altered-run.js';
const tasPresses = (...a: Parameters<typeof tasInput>) => tasInput(...a).presses;
import { pressedMovie } from './press.js';
import { idleMovie } from './attract.js';
import { readBk2, readZipEntry } from './bk2.js';
import { storedZip } from './m64-bk2.js';

const read = (files: Record<string, string>) => (file: string) => {
    const text = files[file];
    if (text === undefined) throw new Error(`no ${file}`);
    return Buffer.from(text);
};
const flags = (entries: Array<[string, string]>) => new Map(entries);

describe("a TAS's presses", () => {
    it('takes --press with a hold, in frame order', () => {
        expect(tasPresses(flags([['press', '1900:A,1800:Start:10']]), 5000, read({}))).toEqual([
            { frame: 1800, button: 'Start', hold: 10 },
            { frame: 1900, button: 'A' },
        ]);
    });

    it('takes nothing when nothing is asked', () => {
        expect(tasPresses(flags([]), 5000, read({}))).toEqual([]);
    });

    it('starts a recipe at --steps-at', () => {
        expect(
            tasPresses(
                flags([
                    ['steps', 'Start, wait 1s, C Down'],
                    ['steps-at', '1800'],
                ]),
                5000,
                read({}),
            ),
        ).toEqual([
            { frame: 1800, button: 'Start' },
            { frame: 1864, button: 'C Down' },
        ]);
    });

    it('reads a --steps-file from --steps-at', () => {
        const presses = tasPresses(
            flags([
                ['steps-file', 'pause.steps'],
                ['steps-at', '100'],
            ]),
            5000,
            read({ 'pause.steps': 'Start # the pause menu\n' }),
        );
        expect(presses).toEqual([{ frame: 100, button: 'Start' }]);
    });

    it.each([
        [[['steps', 'Start']], /needs --steps-at/],
        [[['steps-file', 'x.steps']], /needs --steps-at/],
        [[['steps-at', '100']], /--steps-at needs --steps or --steps-file/],
        [
            [
                ['steps', 'Start'],
                ['steps-at', '1e3'],
            ],
            /--steps-at 1e3 isn't a frame number/,
        ],
        [
            [
                ['press', '100:A'],
                ['steps', 'Start'],
                ['steps-at', '100'],
            ],
            /--press or a recipe/,
        ],
        [[['press', '4881:A']], /needs its snapshot 120 frames on, past the movie's 5000 frames/],
        [[['press', '100:A:0']], /--press 100:A:0 isn't/],
    ] as Array<[Array<[string, string]>, RegExp]>)('refuses %j', (given, message) => {
        expect(() => tasPresses(flags(given), 5000, read({}))).toThrow(message);
    });

    it('takes a press whose after-snapshot is the last frame', () => {
        expect(tasPresses(flags([['press', '4880:A']]), 5000, read({}))).toHaveLength(1);
    });
});

const rom = Buffer.alloc(0x1000);
rom.writeUInt32BE(0x80371240, 0);
const movie = (frames: number) =>
    idleMovie({ frames, rom, romSha1: 'ab'.repeat(20), bizhawkVersion: '2.9.1' });
const pressed = (zip: Buffer) =>
    readBk2(zip).frames.flatMap((f, i) => [...f.pad.buttons].sort().map(b => `${i}:${b}`));

describe('a pressed movie', () => {
    it("holds each press on top of the movie's input, from its frame for its hold", () => {
        const given = idleMovie({
            frames: 20,
            rom,
            romSha1: 'ab'.repeat(20),
            bizhawkVersion: '2.9.1',
            presses: [{ frame: 6, button: 'A' }],
        });
        const out = pressedMovie(given, [
            { frame: 3, button: 'Start', hold: 2 },
            { frame: 7, button: 'B' },
        ]);
        expect(pressed(out)).toEqual([
            '3:Start',
            '4:Start',
            '6:A',
            '7:A',
            '7:B',
            '8:A',
            '8:B',
            '9:A',
            '9:B',
            '10:B',
        ]);
        expect(readBk2(out).frames).toHaveLength(20);
    });

    it("pushes the stick by its axis, keeping the field's width", () => {
        const out = pressedMovie(movie(10), [
            { frame: 2, button: 'Stick Left', hold: 1 },
            { frame: 4, button: 'Stick Up', hold: 1 },
        ]);
        const frames = readBk2(out).frames.map(f => [f.pad.x, f.pad.y]);
        expect(frames[2]).toEqual([-80, 0]);
        expect(frames[4]).toEqual([0, 80]);
        expect(frames[3]).toEqual([0, 0]);
        const lines = readZipEntry(out, 'Input Log.txt').toString('utf8').split('\r\n');
        expect(lines.filter(l => l.startsWith('|')).map(l => l.length)).toEqual(
            Array.from({ length: 10 }, () => lines[2]?.length),
        );
    });

    it("keeps the movie's other files and its line endings", () => {
        const given = movie(5);
        const out = pressedMovie(given, [{ frame: 1, button: 'Z' }]);
        for (const name of ['Header.txt', 'SyncSettings.json', 'Comments.txt'])
            expect(readZipEntry(out, name)).toEqual(readZipEntry(given, name));
        expect(readZipEntry(out, 'Input Log.txt').toString('utf8')).toMatch(/\|\r\n\|/);
    });

    it('refuses a press past the end of the movie', () => {
        expect(() => pressedMovie(movie(5), [{ frame: 3, button: 'A' }])).toThrow(
            /runs past the movie's 5 frames/,
        );
    });

    it('refuses a movie without an input log, or without the button', () => {
        expect(() =>
            pressedMovie(storedZip([['Header.txt', Buffer.from('x')]]), [
                { frame: 0, button: 'A' },
            ]),
        ).toThrow(/no Input Log\.txt/);
        const noStart = storedZip([
            [
                'Input Log.txt',
                Buffer.from('LogKey:#Reset|Power|#P1 X Axis|P1 Y Axis|P1 A|\n|..|    0,    0,.|\n'),
            ],
        ]);
        expect(() => pressedMovie(noStart, [{ frame: 0, button: 'Start' }])).toThrow(
            /no P1 Start column/,
        );
        expect(
            readZipEntry(
                pressedMovie(noStart, [{ frame: 0, button: 'A', hold: 1 }]),
                'Input Log.txt',
            ).toString('utf8'),
        ).toContain('|..|    0,    0,A|\n');
    });
});

describe("a TAS's quiet windows", () => {
    const input = (entries: Array<[string, string]>) => tasInput(new Map(entries), 5000, read({}));

    it('takes --quiet windows in frame order', () => {
        expect(input([['quiet', '300-400,100-100']]).quiets).toEqual([
            { frame: 100, through: 100 },
            { frame: 300, through: 400 },
        ]);
    });

    it("quiets a --steps-at recipe's whole span, its trailing wait included", () => {
        expect(
            input([
                ['steps', 'Start, wait 2s, A, wait 1s'],
                ['steps-at', '1000'],
            ]),
        ).toEqual({
            presses: [
                { frame: 1000, button: 'Start' },
                { frame: 1124, button: 'A' },
            ],
            quiets: [{ frame: 1000, through: 1187 }],
        });
    });

    it('reads a --steps-file for its span too', () => {
        const got = tasInput(
            new Map([
                ['steps-file', 'p.steps'],
                ['steps-at', '10'],
            ]),
            5000,
            read({ 'p.steps': 'Start\nwait 10f\n' }),
        );
        expect(got.quiets).toEqual([{ frame: 10, through: 23 }]);
    });

    it('quiets nothing for a plain --press', () => {
        expect(input([['press', '100:A']]).quiets).toEqual([]);
    });

    it.each([
        ['5-4', /isn't <from>-<to>/],
        ['5', /isn't <from>-<to>/],
        ['a-b', /isn't <from>-<to>/],
        ['4900-5000', /runs past the movie's 5000 frames/],
        ['4881-4900', /quiet window at frame 4881 needs its snapshot 120 frames on/],
    ])('refuses --quiet %j', (flag, message) => {
        expect(() => input([['quiet', flag]])).toThrow(message);
    });
});

describe('a quieted movie', () => {
    it("rests player 1's pad over the window, keeping the presses in it", () => {
        const given = idleMovie({
            frames: 10,
            rom,
            romSha1: 'ab'.repeat(20),
            bizhawkVersion: '2.9.1',
            presses: [
                { frame: 1, button: 'B', hold: 8 },
                { frame: 2, button: 'Stick Up', hold: 6 },
            ],
        });
        const out = pressedMovie(
            given,
            [{ frame: 4, button: 'A', hold: 1 }],
            [{ frame: 3, through: 5 }],
        );
        const frames = readBk2(out).frames;
        expect(frames.map(f => [...f.pad.buttons].join('+'))).toEqual([
            '',
            'B',
            'B',
            '',
            'A',
            '',
            'B',
            'B',
            'B',
            '',
        ]);
        expect(frames.map(f => f.pad.y)).toEqual([0, 0, 80, 0, 0, 0, 80, 80, 0, 0]);
        const lines = readZipEntry(out, 'Input Log.txt').toString('utf8').split('\r\n');
        expect(new Set(lines.filter(l => l.startsWith('|')).map(l => l.length)).size).toBe(1);
    });

    it('refuses a window past the movie', () => {
        expect(() => pressedMovie(movie(5), [], [{ frame: 3, through: 5 }])).toThrow(
            /quiet window 3-5 runs past the movie's 5 frames/,
        );
    });
});

describe('frame 0 and a recipe without steps', () => {
    /* frame 0 is never dumped: the run would play through and fail at filing (review) */
    it.each([
        [[['quiet', '0-5']], /--quiet 0-5 isn't <from>-<to>/],
        [
            [
                ['steps', 'Start'],
                ['steps-at', '0'],
            ],
            /--steps-at 0 isn't a frame number/,
        ],
    ] as Array<[Array<[string, string]>, RegExp]>)('refuses %j', (given, message) => {
        expect(() => tasInput(new Map(given), 5000, read({}))).toThrow(message);
    });

    it("can't take a recipe's span without a recipe", () => {
        expect(() => recipeQuiet(new Map(), 10, read({}))).toThrow(
            /--steps-at needs --steps or --steps-file/,
        );
    });
});

describe('a press the movie already makes', () => {
    const holding = (frames: number[]) =>
        idleMovie({
            frames: 20,
            rom,
            romSha1: 'ab'.repeat(20),
            bizhawkVersion: '2.9.1',
            presses: frames.map(frame => ({ frame, button: 'Start' as const, hold: 1 })),
        });

    it.each([
        [10, 10],
        [9, 9],
    ])('is refused when the movie holds it at %i (press at 10)', (held, at) => {
        expect(() => pressedMovie(holding([held]), [{ frame: 10, button: 'Start' }])).toThrow(
            new RegExp(
                `already holds Start at frame ${at}: a press of it at 10 would change nothing`,
            ),
        );
    });

    it('is taken once a quiet window rests the movie there, or when it holds another button', () => {
        const out = pressedMovie(
            holding([9, 10]),
            [{ frame: 10, button: 'Start', hold: 1 }],
            [{ frame: 8, through: 11 }],
        );
        expect(pressed(out)).toEqual(['10:Start']);
        expect(() => pressedMovie(holding([10]), [{ frame: 10, button: 'A' }])).not.toThrow();
        expect(() => pressedMovie(holding([8]), [{ frame: 10, button: 'Start' }])).not.toThrow();
    });
});

describe('a stick push', () => {
    it("clears the axis's old stick-as-button columns, which would override it", () => {
        const key =
            'LogKey:#Reset|Power|#P1 X Axis|P1 Y Axis|P1 A Up|P1 A Down|P1 A Left|P1 A Right|P1 A|';
        const old = storedZip([
            ['Header.txt', Buffer.from('Platform N64\n')],
            [
                'Input Log.txt',
                Buffer.from(`${key}\n|..|    0,    0,..L.A|\n|..|    0,    0,U.L..|\n`),
            ],
        ]);
        expect(readBk2(old).frames[0]?.pad.x).toBe(-127);
        const out = pressedMovie(old, [{ frame: 0, button: 'Stick Right', hold: 2 }]);
        const frames = readBk2(out).frames;
        expect(frames.map(f => [f.pad.x, f.pad.y])).toEqual([
            [80, 0],
            [80, 127],
        ]);
        expect(frames[0]?.pad.buttons.has('A')).toBe(true);
    });

    it('is kept inside a quiet window', () => {
        const out = pressedMovie(
            movie(10),
            [{ frame: 4, button: 'Stick Left', hold: 1 }],
            [{ frame: 3, through: 6 }],
        );
        expect(readBk2(out).frames[4]?.pad.x).toBe(-80);
    });
});
