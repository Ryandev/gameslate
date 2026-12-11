import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    frameDir,
    loadSeries,
    noPokes,
    platformOfSeries,
    ramFileOf,
    writeRamSnapshot,
} from './snapshot-series.js';

const PSX = { platform: 'psx', byteOrder: 'little' } as const;

describe('snapshot series on disk', () => {
    let root = '';
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-series-'));
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('files RAM with its layout, byte for byte (golden)', () => {
        const dir = frameDir(root, 600);
        writeRamSnapshot(dir, Uint8Array.from([0x78, 0x56, 0x34, 0x12]), PSX);
        expect(path.basename(dir)).toBe('000600');
        expect([...fs.readFileSync(path.join(dir, 'ram.bin'))]).toEqual([0x78, 0x56, 0x34, 0x12]);
        expect(fs.readFileSync(path.join(dir, 'ram.json'), 'utf8')).toBe(
            '{"platform":"psx","byteOrder":"little"}\n',
        );
        expect(ramFileOf(dir)).toEqual({ file: path.join(dir, 'ram.bin'), layout: PSX });
    });

    it("reads an N64 run's rdram.bin as big-endian N64 RAM", () => {
        const dir = frameDir(root, 1);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'rdram.bin'), Buffer.alloc(4));
        expect(ramFileOf(dir)?.layout).toEqual({ platform: 'n64', byteOrder: 'big' });
        expect(ramFileOf(root)).toBeNull();
    });

    it("refuses RAM it can't tell how to read", () => {
        const dir = frameDir(root, 2);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'ram.bin'), Buffer.alloc(4));
        expect(() => ramFileOf(dir)).toThrow(/has no ram.json beside it/);
        fs.writeFileSync(path.join(dir, 'ram.json'), '{"platform":"psx"');
        expect(() => ramFileOf(dir)).toThrow(/isn't JSON/);
        fs.writeFileSync(path.join(dir, 'ram.json'), '{"platform":"psx","byteOrder":"middle"}');
        expect(() => ramFileOf(dir)).toThrow(/is malformed/);
        writeRamSnapshot(dir, Uint8Array.from([1]), PSX);
        fs.writeFileSync(path.join(dir, 'rdram.bin'), Buffer.alloc(4));
        expect(() => ramFileOf(dir)).toThrow(/both ram.bin and rdram.bin/);
    });

    it('loads a series in frame order with each layout, and names its platform', () => {
        writeRamSnapshot(frameDir(root, 1200), Uint8Array.from([2]), PSX);
        writeRamSnapshot(frameDir(root, 600), Uint8Array.from([1]), PSX);
        fs.mkdirSync(path.join(root, 'notes'));
        const series = loadSeries(root, { allowPoked: false, pokedFrames: noPokes });
        expect(series.map(s => [s.frame, s.ram[0], s.layout.byteOrder])).toEqual([
            [600, 1, 'little'],
            [1200, 2, 'little'],
        ]);
        expect(platformOfSeries(root)).toBe('psx');
    });

    it('refuses a series two consoles made, and a folder with none', () => {
        expect(() => platformOfSeries(root)).toThrow(/has no snapshots/);
        writeRamSnapshot(frameDir(root, 600), Uint8Array.from([1]), PSX);
        fs.mkdirSync(frameDir(root, 700));
        fs.writeFileSync(path.join(frameDir(root, 700), 'rdram.bin'), Buffer.alloc(1));
        expect(() => loadSeries(root, { allowPoked: false, pokedFrames: noPokes })).toThrow(
            /mixes snapshots of psx and n64/,
        );
    });

    it('refuses poked frames unless allowed, by the pokes the console reads', () => {
        writeRamSnapshot(frameDir(root, 600), Uint8Array.from([1]), PSX);
        writeRamSnapshot(frameDir(root, 900), Uint8Array.from([1]), PSX);
        const pokedFrames = (_dir: string, frames: readonly number[]) =>
            frames.filter(f => f > 700);
        expect(() => loadSeries(root, { allowPoked: false, pokedFrames })).toThrow(
            /after a poke \(frames 900;/,
        );
        expect(loadSeries(root, { allowPoked: true, pokedFrames })).toHaveLength(2);
    });
});
