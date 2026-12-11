import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { frameDir, writeRamSnapshot } from '../common/snapshot-series.js';
import { runPsxCodes } from './psx-codes.js';

const RAM_BYTES = 64;

describe('drive codes on PlayStation snapshots', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-psx-codes-'));
    const cheats = path.join(dir, 'cheats.txt');
    const write = (frame: number, hp: number) => {
        const ram = Buffer.alloc(RAM_BYTES);
        ram.writeUInt16LE(hp, 0x10);
        ram.writeUInt8(3, 0x21);
        writeRamSnapshot(frameDir(dir, frame), ram, { platform: 'psx', byteOrder: 'little' });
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
            return { code: runPsxCodes(dir, cheats, new Map(flags)), out: out.join('') };
        } finally {
            process.stdout.write = original;
        }
    };
    beforeAll(() => {
        write(600, 0x0120);
        write(1200, 0x0119);
    });
    afterAll(() => fs.rmSync(dir, { recursive: true }));

    it('reads each value little-endian across the series', () => {
        const { code, out } = run('Infinite HP\n80000010 0120\nLives\n30000021 0009');
        expect(code).toBe(0);
        expect(out).toContain('80000010 0120  u16 0x80000010 (writes 288): 288 → 281');
        expect(out).toContain('(changes in 1 of 1 steps)');
        expect(out).toContain('30000021 0009  u8 0x80000021 (writes 9): 3 → 3');
    });

    it('renders a step and a less-than condition as the device means them', () => {
        const { out } = run('Heal\n10000010 0001\nLow HP\nD2000010 0005\nLess\n21000021 0002');
        expect(out).toContain('10000010 0001  u16 0x80000010 (adds 1): 288 → 281');
        expect(out).toContain('D2000010 0005  u16 0x80000010 (if < 5): 288 → 281');
        expect(out).toContain('21000021 0002  u8 0x80000021 (subtracts 2): 3 → 3');
    });

    /* the N64's options are refused before this, by the console's flags (drive.test.ts) */
    it('refuses an address past the RAM', () => {
        expect(() => run('x\n80000100 0001')).toThrow(/past the snapshots' .* MB of RAM/);
    });
});
