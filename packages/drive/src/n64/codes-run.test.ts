import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCheatFile, runCodes } from './codes-run.js';
import { describeOptions, describeTarget } from '../common/codes-report.js';
import { parseCheats } from './gameshark.js';
import { sha1 } from './tas-run.js';

const RAM_BYTES = 64;
const withRom = (rom?: string): Map<string, string> => new Map(rom ? [['rom', rom]] : []);

describe('drive codes on a snapshot folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-codes-'));
    const cheats = path.join(dir, 'cheats.txt');
    const write = (frame: string, health: number, drift: number) => {
        fs.mkdirSync(path.join(dir, frame));
        const ram = Buffer.alloc(RAM_BYTES);
        ram.writeUInt16BE(health, 0x10);
        ram.writeUInt8(7, 0x21);
        ram.writeFloatBE(1.5, 0x24);
        ram.writeFloatBE(drift, 0x28);
        ram.writeInt16BE(health - 5, 0x2c);
        fs.writeFileSync(path.join(dir, frame, 'rdram.bin'), ram);
    };
    const run = (text: string, flags: Array<[string, string]> = []) => {
        fs.writeFileSync(cheats, text);
        const out: string[] = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = (chunk: string | Uint8Array) => {
            out.push(String(chunk));
            return true;
        };
        try {
            const code = runCodes(dir, cheats, new Map(flags));
            return { code, out: out.join('') };
        } finally {
            process.stdout.write = original;
        }
    };
    beforeAll(() => {
        /* 0x28 drifts below the 6 digits printed: 1234.5601 → 1234.5604 → 1234.5604 */
        write('000040', 8, 1234.5601);
        write('000100', 6, 1234.5604);
        write('000700', 3, 1234.5604);
    });
    afterAll(() => fs.rmSync(dir, { recursive: true }));

    it("prints each target's values at the snapshots and how often the series changes it", () => {
        const { code, out } = run(
            'Infinite Health\n81000010 0008\nLives\n80000021 0009\nDE000400 0000\nB\n89000010 0005\nM\n80000021 00??',
        );
        expect(code).toBe(0);
        expect(out).toContain('frames 40, 100, 700 (3 snapshots in the series)');
        expect(out).toContain(
            'Infinite Health\n  81000010 0008  u16 0x80000010 (writes 8): 8 → 6 → 3  (changes in 2 of 2 steps)\n',
        );
        expect(out).toContain(
            '  80000021 0009  u8 0x80000021 (writes 9): 7 → 7 → 7  (changes in 0 of 2 steps)\n      never changes',
        );
        expect(out).toContain('  DE000400 0000  skipped: an enabler');
        expect(out).toContain('u16 0x80000010 (on button, writes 5): 8 → 6 → 3');
        expect(out).toContain('u8 0x80000021 (writes ?): 7 → 7 → 7');
    });

    it('refuses snapshots taken after a poke, and reads them with --poked allow', () => {
        const pokes = path.join(dir, 'pokes.json');
        fs.writeFileSync(
            pokes,
            '{"pokes":[{"frame":40,"type":"u16","address":"0x80000010","value":6,"hold":false}]}',
        );
        try {
            expect(() => run('H\n81000010 0008')).toThrow(/after a poke \(frames 100, 700;/);
            const { code, out } = run('H\n81000010 0008', [['poked', 'allow']]);
            expect(code).toBe(0);
            expect(out).toContain('8 → 6 → 3');
        } finally {
            fs.rmSync(pokes);
        }
    });

    it('reads only the frames given with --at, in that order', () => {
        const { out } = run('H\nD1000010 0006', [['at', '700,40']]);
        expect(out).toContain('u16 0x80000010 (if == 6): 3 → 8  (changes in 2 of 2 steps)');
    });

    it('reads up to the last byte of RAM, and refuses an address past it before printing', () => {
        expect(run('Edge\n8100003E 0001\n8000003F 0001').code).toBe(0);
        const out: string[] = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = (chunk: string | Uint8Array) => {
            out.push(String(chunk));
            return true;
        };
        try {
            fs.writeFileSync(cheats, 'Near\n81000010 0001\nFar\n81000040 0001');
            expect(() => runCodes(dir, cheats, new Map())).toThrow(
                /past the snapshots' .* MB of RAM/,
            );
        } finally {
            process.stdout.write = original;
        }
        expect(out).toEqual([]);
    });

    it('refuses a list that names no RAM value', () => {
        expect(() => run('Enabler\nDE000400 0000')).toThrow(/names no RAM value/);
    });

    it("reads a ScriptHawk module's Memory table for the release given", () => {
        const module =
            'Memory = { -- Version order: USA, Europe\n health = {0x10, 0x30}, -- u16_be\n speed = {0x24, 0x34}, -- Float\n mode = {0x21, nil},\n drift = {0x28, 0x38}, -- Float\n balance = {0x2c, 0x3c}, -- s16_be\n}';
        const { code, out } = run(module, [['version', 'USA']]);
        expect(code).toBe(0);
        expect(out).toContain(
            'health\n  health (u16_be)  u16 0x80000010: 8 → 6 → 3  (changes in 2 of 2 steps)\n',
        );
        expect(out).toContain(
            "speed (Float)  f32 0x80000024: 1.5 → 1.5 → 1.5  (changes in 0 of 2 steps)\n      never changes in this run: a value the run didn't touch\n",
        );
        expect(out).toContain(
            'drift (Float)  f32 0x80000028: 1234.56 → 1234.56 → 1234.56  (changes in 1 of 2 steps)',
        );
        expect(out).toContain('balance (s16_be)  s16 0x8000002C: 3 → 1 → -2');
        /* 0x21-0x24 hold 07 00 00 3F: the 7, two zero bytes, then 1.5's first byte */
        expect(out).toContain(
            'mode  u32 0x80000021 (type not stated: read as u32): 117440575 → 117440575 → 117440575',
        );
        expect(run(module, [['version', 'Europe']]).out).toContain(
            'mode  skipped: no address for Europe',
        );
        expect(() => run(module)).toThrow('covers 1 USA, 2 Europe: give --version');
        expect(() =>
            run(module, [
                ['version', 'USA'],
                ['rom', 'x.z64'],
            ]),
        ).toThrow("--rom doesn't apply to a ScriptHawk Memory table");
        expect(() =>
            run(module, [
                ['version', 'USA'],
                ['flag-base', '0x20'],
            ]),
        ).toThrow("--flag-base doesn't apply to a ScriptHawk Memory table");
        expect(run('Memory = {\n health = {0x10}, -- u16_be\n}').out).toContain(
            'u16 0x80000010: 8 → 6 → 3',
        );
        expect(() => run('Health\n81000010 0008', [['version', '1']])).toThrow(
            '--version picks a ScriptHawk release',
        );
    });

    it('reads a ScriptHawk flag list at the block given, listing only flags the run sets', () => {
        /* byte 0x21 holds 7 throughout (bits 0-2 set, bit 3 clear) and 0x20 stays 0; byte 0x11 (health's low byte) goes 8 → 6 → 3 */
        const list =
            'return {\n{byte=0x01, bit=0, name="Set", type="GB"},\n{byte=0x01, bit=3, name="Clear"},\n{byte=0x00, bit=1, name="Changes"},\n}';
        const { out } = run(list, [['flag-base', '0x20']]);
        expect(out).toContain('2 of 3 flags never set in this run');
        expect(out).toContain(
            'GB: Set\n  +0x1 bit 0  flag 0x80000021 bit 0: 1 → 1 → 1  (changes in 0 of 2 steps)',
        );
        expect(out).not.toContain('Clear');
        expect(run(list, [['flag-base', '0x80000020']]).out).toContain(
            'flag 0x80000021 bit 0: 1 → 1 → 1',
        );
        expect(() => run(list, [['flag-base', 'foo']])).toThrow("--flag-base foo isn't an address");
        expect(() =>
            run(list, [
                ['flag-base', '0x20'],
                ['version', '1'],
            ]),
        ).toThrow("--version doesn't apply to a ScriptHawk flag list");
        expect(() =>
            run(list, [
                ['flag-base', '0x20'],
                ['rom', 'x.z64'],
            ]),
        ).toThrow("--rom doesn't apply to a ScriptHawk flag list");
        expect(run(list, [['flag-base', '0x11']]).out).toContain(
            'flag 0x80000011 bit 1: 0 → 1 → 1  (changes in 1 of 2 steps)',
        );
        expect(() => run(list)).toThrow('needs --flag-base');
        expect(() => run('Health\n81000010 0008', [['flag-base', '0x20']])).toThrow(
            '--flag-base places a ScriptHawk flag list',
        );
    });
});

describe('drive codes refuses a series it cannot judge', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-codes-few-'));
    const cheats = path.join(dir, 'cheats.txt');
    const snap = (frame: string, bytes: number) => {
        fs.mkdirSync(path.join(dir, frame));
        fs.writeFileSync(path.join(dir, frame, 'rdram.bin'), Buffer.alloc(bytes));
    };
    beforeAll(() => fs.writeFileSync(cheats, 'H\n81000010 0008'));
    afterAll(() => fs.rmSync(dir, { recursive: true }));

    it('with one snapshot, which has no steps to change in', () => {
        snap('000001', RAM_BYTES);
        expect(() => runCodes(dir, cheats, new Map())).toThrow(/has 1 snapshots: need 2 or more/);
    });

    it('with snapshots of different RAM sizes', () => {
        snap('000002', RAM_BYTES * 2);
        expect(() => runCodes(dir, cheats, new Map())).toThrow(/differ in RAM size/);
    });
});

describe('drive codes with a Project64 list', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-codes-pj64-'));
    const LIST = '[A4BF9306-BF0CDFD1-C:45]\nName=Some Game (U) (V1.0)\n$Health\n81000010 0008\n';
    /* a ROM whose header names A4BF9306-BF0CDFD1, country E (0x45) */
    const z64 = Buffer.alloc(0x40);
    z64.writeUInt32BE(0x80371240, 0);
    z64.set([0xa4, 0xbf, 0x93, 0x06, 0xbf, 0x0c, 0xdf, 0xd1], 0x10);
    z64[0x3e] = 0x45;
    let made = 0;
    /* a ROM file, and a snapshot series filed under its sha1 as drive tas files them */
    const seriesOf = (rom: Buffer, name = 'game.z64') => {
        const romPath = path.join(root, `${made++}-${name}`);
        fs.writeFileSync(romPath, rom);
        const dir = path.join(root, sha1(rom), 'movie');
        for (const [frame, health] of [
            ['000001', 8],
            ['000002', 5],
        ] as const) {
            fs.mkdirSync(path.join(dir, frame), { recursive: true });
            const ram = Buffer.alloc(RAM_BYTES);
            ram.writeUInt16BE(health, 0x10);
            fs.writeFileSync(path.join(dir, frame, 'rdram.bin'), ram);
        }
        return { romPath, dir };
    };
    afterAll(() => fs.rmSync(root, { recursive: true }));

    it.each([
        ['.z64', z64],
        ['.v64 (bytes swapped in pairs)', Buffer.from(z64).swap16()],
        ['.n64 (little-endian words)', Buffer.from(z64).swap32()],
    ])('reads it when --rom is the ROM its header names, as %s', (_, rom) => {
        const { romPath, dir } = seriesOf(rom);
        expect(readCheatFile(LIST, withRom(romPath), dir).map(c => c.label)).toEqual(['Health']);
    });

    it('prints the values a placeholder names, through runCodes and --rom', () => {
        const { romPath, dir } = seriesOf(z64);
        const cht = path.join(root, 'list.cht');
        fs.writeFileSync(cht, '[A4BF9306-BF0CDFD1-C:45]\n$Coins\n81000010 ????\n0008 Full\n');
        const out: string[] = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = (chunk: string | Uint8Array) => {
            out.push(String(chunk));
            return true;
        };
        try {
            expect(runCodes(dir, cht, new Map([['rom', romPath]]))).toBe(0);
        } finally {
            process.stdout.write = original;
        }
        expect(out.join('')).toContain('u16 0x80000010 (writes ?): 8 → 5');
        expect(out.join('')).toContain('      values: 08 Full\n');
    });

    it('refuses it without --rom, or with another revision or country', () => {
        const { romPath, dir } = seriesOf(z64);
        expect(() => readCheatFile(LIST, withRom(), dir)).toThrow(
            /for ROM A4BF9306-BF0CDFD1 \(Some Game \(U\) \(V1.0\)\): give --rom/,
        );
        const other = LIST.replace('A4BF9306-BF0CDFD1', 'CD7559AC-B26CF5AE');
        expect(() => readCheatFile(other, withRom(romPath), dir)).toThrow(
            /but .*game.z64 is A4BF9306/,
        );
        const europe = LIST.replace('-C:45]', '-C:50]');
        expect(() => readCheatFile(europe, withRom(romPath), dir)).toThrow(
            /\(country 50\), but .*\(country 45\)/,
        );
    });

    it("refuses a --rom that isn't the ROM the snapshots came from, or isn't a ROM", () => {
        const { dir } = seriesOf(z64);
        const other = Buffer.from(z64);
        other[0x20] = 1; /* same header, another dump */
        const { romPath: otherPath } = seriesOf(other, 'other.z64');
        expect(() => readCheatFile(LIST, withRom(otherPath), dir)).toThrow(
            /isn't the ROM that made/,
        );
        const junk = Buffer.alloc(0x40);
        const { romPath: junkPath, dir: junkDir } = seriesOf(junk, 'junk.bin');
        expect(() => readCheatFile(LIST, withRom(junkPath), junkDir)).toThrow(/isn't an N64 ROM/);
        expect(() => readCheatFile(LIST, withRom(otherPath), root)).toThrow(
            /can't tell which ROM made/,
        );
    });

    it('reads a GameShark list without --rom, and refuses --rom for one', () => {
        const { romPath, dir } = seriesOf(z64);
        expect(readCheatFile('Health\n81000010 0008', withRom(), dir).map(c => c.label)).toEqual([
            'Health',
        ]);
        expect(() => readCheatFile('Health\n81000010 0008', withRom(romPath), dir)).toThrow(
            /--rom checks a Project64 list/,
        );
    });
});

describe('describeTarget for a byte code carrying more', () => {
    it('shows the byte read and the value the list gave', () => {
        const [target] = parseCheats('X\n80000010 FFFF')[0]?.targets ?? [];
        if (!target) throw new Error('no target parsed');
        expect(describeTarget(target)).toBe('u8 0x80000010 (writes 255, listed as FFFF)');
    });
});

describe('describeOptions', () => {
    it('names the values, at most twelve', () => {
        expect(describeOptions([])).toBeUndefined();
        expect(describeOptions([{ value: 0xff, label: 'On' }])).toBe('      values: FF On');
        const many = Array.from({ length: 14 }, (_, i) => ({ value: i, label: `L${i}` }));
        expect(describeOptions(many)).toMatch(/0B L11, \+2 more$/);
    });
});
