import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    type Poke,
    holdEnd,
    isPoked,
    markPoked,
    parsePoke,
    parsePokeFile,
    planPokedRun,
    pokeBits,
    pokeLua,
    pokeSnapshotFrames,
    pokedFrames,
    pokesFrom,
    pokesKey,
    readAlterations,
    readPokes,
    writePokes,
} from './poke.js';

const gold: Poke = { frame: 1300, type: 'u32', address: 0x801cab40, value: 1234, hold: false };
const poison: Poke = { frame: 1700, type: 'u8', address: 0x801cab84, value: 0x10, hold: true };
const cleared: Poke = { frame: 2700, type: 'u8', address: 0x801cab84, value: 0, hold: false };

let dir = '';
const tempDir = () => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poke-')));
afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = '';
});

describe('a --poke', () => {
    it.each([
        ['1300:u32@0x801cab40=1234', gold],
        ['1700:u8@0x801CAB84=0x10:hold', poison],
        [
            '5:u16@0x801cab3a=-1',
            { frame: 5, type: 'u16', address: 0x801cab3a, value: -1, hold: false },
        ],
        [
            '5:f32@0x80100000=1.5',
            { frame: 5, type: 'f32', address: 0x80100000, value: 1.5, hold: false },
        ],
        [
            '5:u8@0x807fffff=255',
            { frame: 5, type: 'u8', address: 0x807fffff, value: 255, hold: false },
        ],
    ])('reads %s', (spec, poke) => {
        expect(parsePoke(spec)).toEqual(poke);
    });

    it('keeps a reason given beside it', () => {
        expect(parsePoke('1300:u32@0x801cab40=1234', 'gold')).toEqual({ ...gold, reason: 'gold' });
    });

    it.each([
        ['1300:u32@801cab40=1234', /isn't <frame>/],
        ['0:u8@0x801cab84=1', /isn't <frame>/],
        ['1300:u32@0x801cab40=', /isn't <frame>/],
        ['1300:u32@0x801cab40=1:held', /isn't <frame>/],
        ['1300:s16@0x801cab40=1', /s16 isn't one of u8, u16, u32, f32/],
        ['1300:u8@0x80800000=1', /isn't in RDRAM/],
        ['1300:u8@0xa0000000=1', /isn't in RDRAM/],
        ['1300:u32@0x807ffffe=1', /isn't in RDRAM/],
        ['1300:u16@0x801cab41=1', /a u16 sits on a multiple of 2/],
        ['1300:u32@0x801cab42=1', /a u32 sits on a multiple of 4/],
        ['1300:u8@0x801cab84=256', /256 doesn't fit a u8/],
        ['1300:u8@0x801cab84=-129', /-129 doesn't fit a u8/],
        ['1300:u16@0x801cab3a=65536', /65536 doesn't fit a u16/],
        ['1300:u16@0x801cab3a=1.5', /1.5 doesn't fit a u16/],
        ['1300:u32@0x801cab40=0x100000000', /doesn't fit a u32/],
        ['1300:f32@0x801cab40=1e40', /doesn't fit an f32/],
        ['1300:f32@0x801cab40=0x3f800000', /an f32 is given as a number/],
    ])('refuses %s', (spec, message) => {
        expect(() => parsePoke(spec)).toThrow(message);
    });

    it("writes a value's bits: negatives as two's complement, a float's IEEE word", () => {
        expect(pokeBits({ type: 'u16', value: -1 })).toBe(0xffff);
        expect(pokeBits({ type: 'u8', value: -128 })).toBe(0x80);
        expect(pokeBits({ type: 'u32', value: 1234 })).toBe(1234);
        expect(pokeBits({ type: 'f32', value: 1 })).toBe(0x3f800000);
    });
});

describe('a --poke-file', () => {
    it('reads a poke a line, with comments, blank lines and reasons', () => {
        const text = [
            '# Foggy Lake',
            '',
            '1300:u32@0x801cab40=1234   gold shows 1234  # after a pickup',
            '1700:u8@0x801cab84=0x10:hold',
        ].join('\r\n');
        expect(parsePokeFile(text, 'f.pokes')).toEqual([
            { ...gold, reason: 'gold shows 1234' },
            poison,
        ]);
    });

    it('names the file and line of a bad poke, and refuses a file with none', () => {
        expect(() => parsePokeFile('# a\n1300:u8@0x80800000=1', 'f.pokes')).toThrow(
            /^f\.pokes:2: --poke .* isn't in RDRAM/,
        );
        expect(() => parsePokeFile('# nothing\n', 'f.pokes')).toThrow(/f\.pokes has no pokes/);
    });
});

describe('the pokes of a run', () => {
    const read = (text: string) => () => text;

    it('takes --poke and --poke-file together, in frame order', () => {
        const flags = new Map([
            ['poke', '2700:u8@0x801cab84=0,1300:u32@0x801cab40=1234'],
            ['poke-file', 'f.pokes'],
        ]);
        expect(pokesFrom(flags, 5000, read('1700:u8@0x801cab84=0x10:hold'))).toEqual([
            gold,
            poison,
            cleared,
        ]);
        expect(pokesFrom(new Map(), 5000, read(''))).toEqual([]);
    });

    it('refuses a poke whose last snapshot is past the movie', () => {
        const flags = new Map([['poke', '4881:u8@0x801cab84=1']]);
        expect(() => pokesFrom(flags, 5000, read(''))).toThrow(
            /poke at frame 4881 needs its snapshot 120 frames on, past the movie's 5000 frames/,
        );
        expect(pokesFrom(new Map([['poke', '4880:u8@0x801cab84=1']]), 5000, read(''))).toHaveLength(
            1,
        );
    });

    it.each([
        ['the same field at one frame', '1700:u8@0x801cab84=1,1700:u8@0x801cab84=2'],
        ['another width over its bytes', '1700:u8@0x801cab84=1,1800:u32@0x801cab84=2'],
        ['a byte inside a word', '1700:u32@0x801cab84=1,1800:u8@0x801cab87=2'],
    ])('refuses two pokes on %s', (_, poke) => {
        expect(() => pokesFrom(new Map([['poke', poke]]), 5000, read(''))).toThrow(
            /only the same field at different frames may/,
        );
    });

    it('ends a hold at the next poke of its field, or never', () => {
        const pokes = [gold, poison, cleared];
        expect(holdEnd(poison, pokes)).toBe(2700);
        expect(holdEnd(cleared, pokes)).toBeUndefined();
        expect(holdEnd(gold, pokes)).toBeUndefined();
    });

    it("snapshots each poke's frame (before the write) and 30 and 120 frames on", () => {
        expect(pokeSnapshotFrames([gold, poison])).toEqual([1300, 1330, 1420, 1700, 1730, 1820]);
        expect(pokeSnapshotFrames([gold, { ...poison, frame: 1330 }])).toEqual([
            1300, 1330, 1420, 1360, 1450,
        ]);
    });

    it('keys the folder by what is written, whatever the order or spelling', () => {
        expect(pokesKey([poison, gold])).toBe(pokesKey([gold, poison]));
        const twoAtOnce = { ...gold, address: 0x801cab44 };
        expect(pokesKey([twoAtOnce, gold])).toBe(pokesKey([gold, twoAtOnce]));
        const byte = { frame: 9, type: 'u8' as const, address: 0x801cab84, hold: false };
        expect(pokesKey([{ ...byte, value: -1 }])).toBe(pokesKey([{ ...byte, value: 0xff }]));
    });

    it('keys the folder by what is written, not by the reasons', () => {
        expect(pokesKey([gold])).toMatch(/^[0-9a-f]{8}$/);
        expect(pokesKey([{ ...gold, reason: 'why' }])).toBe(pokesKey([gold]));
        expect(pokesKey([{ ...gold, value: 1235 }])).not.toBe(pokesKey([gold]));
        expect(pokesKey([{ ...gold, hold: true }])).not.toBe(pokesKey([gold]));
    });
});

describe('planning a poked run', () => {
    const root = '/home/user/.cache/gameslate/snapshots/sha/movie-bizhawk-2.9.1';

    it('changes nothing without pokes', () => {
        expect(planPokedRun({ root, pokes: [], targets: [9, 3], resumeFrom: undefined })).toEqual({
            snapshotDir: root,
            resumeDir: root,
            targets: [9, 3],
        });
    });

    it("files apart from the game's own snapshots, with each poke's frames", () => {
        const plan = planPokedRun({
            root,
            pokes: [gold],
            targets: [1983, 1300],
            resumeFrom: undefined,
        });
        expect(plan.snapshotDir).toBe(`${root}-poke-${pokesKey([gold])}`);
        expect(plan.resumeDir).toBe(plan.snapshotDir);
        expect(plan.targets).toEqual([1300, 1330, 1420, 1983]);
    });

    /* the resume hint a stopped poked run printed named its own kept frame (review, 2026-12-08) */
    it("resumes from the poked run's own kept state when it has one, even before the first poke", () => {
        const own = path.join(tempDir(), 'movie-bizhawk-2.9.1');
        const poked = `${own}-poke-${pokesKey([gold])}`;
        fs.mkdirSync(path.join(poked, '001300'), { recursive: true });
        fs.writeFileSync(path.join(poked, '001300', 'bizhawk.state'), 'kept');
        const at = planPokedRun({ root: own, pokes: [gold], targets: [], resumeFrom: 1300 });
        expect(at.resumeDir).toBe(poked);
        const before = planPokedRun({ root: own, pokes: [gold], targets: [], resumeFrom: 1275 });
        expect(before.resumeDir).toBe(own);
    });

    it("resumes from the game's own snapshot while no poke is behind it", () => {
        const before = planPokedRun({ root, pokes: [gold], targets: [], resumeFrom: 1275 });
        expect(before.resumeDir).toBe(root);
        const at = planPokedRun({ root, pokes: [gold], targets: [], resumeFrom: 1300 });
        expect(at.resumeDir).toBe(root);
        expect(at.targets).toEqual([1330, 1420]);
        const after = planPokedRun({ root, pokes: [gold], targets: [], resumeFrom: 1330 });
        expect(after.resumeDir).toBe(after.snapshotDir);
        expect(after.targets).toEqual([1420]);
    });
});

describe('marking poked snapshots', () => {
    it('files the pokes beside the snapshots and reads them back', () => {
        const root = tempDir();
        expect(readPokes(root)).toBeNull();
        writePokes(path.join(root, 'run'), [{ ...gold, reason: 'gold' }, poison]);
        expect(readPokes(path.join(root, 'run'))).toEqual([{ ...gold, reason: 'gold' }, poison]);
        /* addresses filed as hex, as the flag and the packs write them */
        expect(fs.readFileSync(path.join(root, 'run', 'pokes.json'), 'utf8')).toContain(
            '"address": "0x801cab40"',
        );
    });

    it.each([
        ['not JSON', '{', /isn't JSON/],
        ['empty', '{"pokes":[]}', /is malformed/],
        [
            'outside RDRAM',
            '{"pokes":[{"frame":1,"type":"u8","address":"0x80800000","value":0,"hold":false}]}',
            /is malformed/,
        ],
        [
            'misaligned',
            '{"pokes":[{"frame":1,"type":"u16","address":"0x801cab3b","value":0,"hold":false}]}',
            /a u16 sits on a multiple of 2/,
        ],
        [
            'a value too wide',
            '{"pokes":[{"frame":1,"type":"u8","address":"0x801cab84","value":256,"hold":false}]}',
            /256 doesn't fit a u8/,
        ],
        [
            "past RDRAM's end",
            '{"pokes":[{"frame":1,"type":"u32","address":"0x807ffffe","value":0,"hold":false}]}',
            /isn't in RDRAM/,
        ],
        [
            'an address as a number',
            '{"pokes":[{"frame":1,"type":"u8","address":2149362564,"value":0,"hold":false}]}',
            /is malformed/,
        ],
    ])('refuses a pokes.json that is %s', (_, text, message) => {
        const root = tempDir();
        fs.writeFileSync(path.join(root, 'pokes.json'), text);
        expect(() => readPokes(root)).toThrow(message);
    });

    it('names the frames after the first poke as poked, by pokes.json or their own marker', () => {
        const root = tempDir();
        expect(pokedFrames(root, [1300, 1330])).toEqual([]);
        fs.mkdirSync(path.join(root, '001200'));
        markPoked(path.join(root, '001200'), 1200, [{ ...gold, frame: 1100 }]);
        expect(pokedFrames(root, [1200, 1300])).toEqual([1200]);
        writePokes(root, [gold, poison]);
        expect(pokedFrames(root, [1200, 1300, 1330, 2000])).toEqual([1200, 1330, 2000]);
    });

    it('marks a snapshot after a poke, not the one at its frame (taken before the write)', () => {
        const root = tempDir();
        const at = path.join(root, '001300');
        const after = path.join(root, '001330');
        fs.mkdirSync(at);
        fs.mkdirSync(after);
        expect(markPoked(at, 1300, [gold, poison])).toBe(false);
        expect(isPoked(at)).toBe(false);
        expect(markPoked(after, 1330, [gold, poison])).toBe(true);
        expect(isPoked(after)).toBe(true);
        expect(JSON.parse(fs.readFileSync(path.join(after, 'poked.json'), 'utf8'))).toEqual({
            pokes: [{ ...gold, address: '0x801cab40' }],
        });
        fs.writeFileSync(path.join(after, 'poked.json'), '{"pokes":"x"}');
        expect(() => isPoked(after)).toThrow(/poked\.json is malformed/);
    });
});

describe("the script's pokes", () => {
    it('writes a poke once, at its frame, then reads it back and logs it', () => {
        const lua = pokeLua([gold]);
        expect(lua).toContain('if n == 1300 then\n    memory.write_u32_be(0x1cab40, 1234)');
        expect(lua).toContain('local got = memory.read_u32_be(0x1cab40)');
        expect(lua).toContain(
            'if got ~= 1234 then note("error poke 1300 u32 0x801cab40 = 1234: read back " .. got); return false end',
        );
        expect(lua).toContain('note("poke " .. n .. " u32 0x801cab40 = 1234")');
        expect(lua).toMatch(/ {2}return true\nend\n$/);
    });

    it('rewrites a hold every frame until the next poke of its field, or for good', () => {
        const lua = pokeLua([poison, cleared]);
        expect(lua).toContain('if n >= 1700 and n < 2700 then\n    memory.write_u8(0x1cab84, 16)');
        expect(lua).toContain('if n == 2700 then\n    memory.write_u8(0x1cab84, 0)');
        expect(pokeLua([poison])).toContain('if n >= 1700 then');
    });

    it("writes a halfword big-endian and a float's bits", () => {
        expect(
            pokeLua([{ frame: 9, type: 'u16', address: 0x801cab3a, value: -1, hold: false }]),
        ).toContain('memory.write_u16_be(0x1cab3a, 65535)');
        expect(
            pokeLua([{ frame: 9, type: 'f32', address: 0x80100000, value: 1, hold: false }]),
        ).toContain('memory.write_u32_be(0x100000, 1065353216)');
    });

    it('is a function that writes nothing without pokes', () => {
        expect(pokeLua([])).toBe('local function poke(n)\n\n  return true\nend\n');
    });
});

describe('presses filed as pokes are', () => {
    const start = { frame: 1800, button: 'Start', hold: 4 } as const;

    it('keys pokes alone as before, and a press apart from no press', () => {
        expect(pokesKey([gold], [])).toBe(pokesKey([gold]));
        expect(pokesKey([gold], [start])).not.toBe(pokesKey([gold]));
        expect(pokesKey([], [start])).toBe(pokesKey([], [{ frame: 1800, button: 'Start' }]));
        expect(pokesKey([], [start])).not.toBe(pokesKey([], [{ ...start, hold: 5 }]));
    });

    it('files and reads back presses beside pokes, and presses alone', () => {
        const root = tempDir();
        writePokes(root, [gold], [{ frame: 1800, button: 'Start' }]);
        expect(readAlterations(root)).toEqual({ pokes: [gold], presses: [start], quiets: [] });
        writePokes(root, [], [start]);
        expect(readAlterations(root)).toEqual({ pokes: [], presses: [start], quiets: [] });
        expect(readPokes(root)).toEqual([]);
    });

    it.each([
        ['no pokes and no presses', '{"pokes":[]}', /it alters nothing/],
        ['an empty presses', '{"pokes":[],"presses":[]}', /is malformed/],
        [
            'an unknown button',
            '{"pokes":[],"presses":[{"frame":1,"button":"X","hold":4}]}',
            /is malformed/,
        ],
        [
            'a press without its hold',
            '{"pokes":[],"presses":[{"frame":1,"button":"A"}]}',
            /is malformed/,
        ],
    ])('refuses a pokes.json with %s', (_, text, message) => {
        const root = tempDir();
        fs.writeFileSync(path.join(root, 'pokes.json'), text);
        expect(() => readAlterations(root)).toThrow(message);
    });

    it('marks the snapshots after a press, not the one at its frame', () => {
        const root = tempDir();
        const at = path.join(root, '001800');
        const after = path.join(root, '001830');
        fs.mkdirSync(at);
        fs.mkdirSync(after);
        expect(markPoked(at, 1800, [], { presses: [start] })).toBe(false);
        expect(markPoked(after, 1830, [], { presses: [start] })).toBe(true);
        expect(JSON.parse(fs.readFileSync(path.join(after, 'poked.json'), 'utf8'))).toEqual({
            pokes: [],
            presses: [start],
        });
        expect(isPoked(after)).toBe(true);
    });

    it('names every frame after the first press as poked, by pokes.json', () => {
        const root = tempDir();
        writePokes(root, [gold], [{ ...start, frame: 1200 }]);
        expect(pokedFrames(root, [1100, 1200, 1201, 1300])).toEqual([1201, 1300]);
    });

    it("plans a pressed run apart, with each press's frames", () => {
        const root = '/home/user/.cache/gameslate/snapshots/sha/movie-bizhawk-2.9.1';
        const plan = planPokedRun({
            root,
            pokes: [gold],
            presses: [start],
            targets: [],
            resumeFrom: 1275,
        });
        expect(plan.snapshotDir).toBe(`${root}-poke-${pokesKey([gold], [start])}`);
        expect(plan.resumeDir).toBe(root);
        expect(plan.targets).toEqual([1300, 1330, 1420, 1800, 1830, 1920]);
        expect(pokeSnapshotFrames([], [start])).toEqual([1800, 1830, 1920]);
        const pressOnly = planPokedRun({
            root,
            pokes: [],
            presses: [start],
            targets: [5],
            resumeFrom: 1900,
        });
        expect(pressOnly.resumeDir).toBe(pressOnly.snapshotDir);
        expect(pressOnly.targets).toEqual([5, 1920]);
    });
});

describe('quiet windows filed as pokes are', () => {
    const hush = { frame: 9020, through: 9300 };

    it('keyed apart from no quiet, and by their span', () => {
        expect(pokesKey([], [], [hush])).not.toBe(pokesKey([], [], []));
        expect(pokesKey([], [], [hush])).not.toBe(pokesKey([], [], [{ ...hush, through: 9301 }]));
        const start = { frame: 9020, button: 'Start', hold: 4 } as const;
        expect(pokesKey([], [start], [hush])).not.toBe(pokesKey([], [start]));
        /* main's key for gold before presses existed: pokes-only folders keep their names */
        expect(pokesKey([gold], [], [])).toBe('39458af2');
        expect(pokesKey([gold])).toBe('39458af2');
    });

    it('filed alone, read back, and refused malformed', () => {
        const root = tempDir();
        writePokes(root, [], [], [hush]);
        expect(readAlterations(root)).toEqual({ pokes: [], presses: [], quiets: [hush] });
        fs.writeFileSync(path.join(root, 'pokes.json'), '{"pokes":[],"quiets":[{"frame":1}]}');
        expect(() => readAlterations(root)).toThrow(/is malformed/);
        fs.writeFileSync(
            path.join(root, 'pokes.json'),
            '{"pokes":[],"quiets":[{"frame":9,"through":8}]}',
        );
        expect(() => readAlterations(root)).toThrow(/ends no earlier than it starts/);
        fs.writeFileSync(
            path.join(root, 'pokes.json'),
            '{"pokes":[],"quiets":[{"frame":0,"through":-1}]}',
        );
        expect(() => readAlterations(root)).toThrow(/is malformed/);
    });

    it('alters every frame after its first, like a press', () => {
        const root = tempDir();
        writePokes(root, [], [], [hush]);
        expect(pokedFrames(root, [9000, 9020, 9021])).toEqual([9021]);
        const after = path.join(root, '009050');
        fs.mkdirSync(after);
        expect(markPoked(after, 9050, [], { quiets: [hush] })).toBe(true);
        expect(JSON.parse(fs.readFileSync(path.join(after, 'poked.json'), 'utf8'))).toEqual({
            pokes: [],
            quiets: [hush],
        });
        expect(markPoked(path.join(root), 9020, [], { quiets: [hush] })).toBe(false);
    });

    it('planned with its own snapshots', () => {
        const root = '/home/user/.cache/gameslate/snapshots/sha/movie-bizhawk-2.9.1';
        const plan = planPokedRun({
            root,
            pokes: [],
            quiets: [hush],
            targets: [],
            resumeFrom: 9000,
        });
        expect(plan.snapshotDir).toBe(`${root}-poke-${pokesKey([], [], [hush])}`);
        expect(plan.resumeDir).toBe(root);
        expect(plan.targets).toEqual([9020, 9050, 9140]);
    });
});
