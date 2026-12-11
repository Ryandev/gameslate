import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    atFrames,
    frameDir,
    loadSeries,
    noPokes,
    platformOfSeries,
    ramFileOf,
    writeRamSnapshot,
} from './snapshot-series.js';

const PSX = { platform: 'psx', byteOrder: 'little' } as const;
/* a console's older RAM file, read by its name alone (the N64's is n64/n64-snapshots.ts) */
const OLD_LAYOUT = { platform: 'old', byteOrder: 'big' } as const;
const OLD = [{ file: 'old.bin', layout: OLD_LAYOUT }];
const NONE = { pokedFrames: noPokes, oldFormats: OLD };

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
        expect(ramFileOf(dir, OLD)).toEqual({ file: path.join(dir, 'ram.bin'), layout: PSX });
    });

    it('reads an older RAM file by the layout its console names for it', () => {
        const dir = frameDir(root, 1);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'old.bin'), Buffer.alloc(4));
        expect(ramFileOf(dir, OLD)).toEqual({
            file: path.join(dir, 'old.bin'),
            layout: OLD_LAYOUT,
        });
        expect(ramFileOf(dir, [])).toBeNull();
        expect(ramFileOf(root, OLD)).toBeNull();
    });

    it("refuses RAM it can't tell how to read", () => {
        const dir = frameDir(root, 2);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'ram.bin'), Buffer.alloc(4));
        expect(() => ramFileOf(dir, OLD)).toThrow(/has no ram.json beside it/);
        fs.writeFileSync(path.join(dir, 'ram.json'), '{"platform":"psx"');
        expect(() => ramFileOf(dir, OLD)).toThrow(/isn't JSON/);
        fs.writeFileSync(path.join(dir, 'ram.json'), '{"platform":"psx","byteOrder":"middle"}');
        expect(() => ramFileOf(dir, OLD)).toThrow(/is malformed/);
        writeRamSnapshot(dir, Uint8Array.from([1]), PSX);
        fs.writeFileSync(path.join(dir, 'old.bin'), Buffer.alloc(4));
        expect(() => ramFileOf(dir, OLD)).toThrow(/both ram.bin and old.bin/);
    });

    it('loads a series in frame order with each layout, and names its platform', () => {
        writeRamSnapshot(frameDir(root, 1200), Uint8Array.from([2]), PSX);
        writeRamSnapshot(frameDir(root, 600), Uint8Array.from([1]), PSX);
        fs.mkdirSync(path.join(root, 'notes'));
        const series = loadSeries(root, { ...NONE, allowPoked: false });
        expect(series.map(s => [s.frame, s.ram[0], s.layout.byteOrder])).toEqual([
            [600, 1, 'little'],
            [1200, 2, 'little'],
        ]);
        expect(platformOfSeries(root, OLD)).toBe('psx');
    });

    it('refuses a series two consoles made, and a folder with none', () => {
        expect(() => platformOfSeries(root, OLD)).toThrow(
            /has no snapshots \(<frame>\/ram.bin or <frame>\/old.bin\)/,
        );
        writeRamSnapshot(frameDir(root, 600), Uint8Array.from([1]), PSX);
        fs.mkdirSync(frameDir(root, 700));
        fs.writeFileSync(path.join(frameDir(root, 700), 'old.bin'), Buffer.alloc(1));
        expect(() => loadSeries(root, { ...NONE, allowPoked: false })).toThrow(
            /mixes snapshots of psx and old/,
        );
    });

    it('refuses poked frames unless allowed, by the pokes the console reads', () => {
        writeRamSnapshot(frameDir(root, 600), Uint8Array.from([1]), PSX);
        writeRamSnapshot(frameDir(root, 900), Uint8Array.from([1]), PSX);
        const pokedFrames = (_dir: string, frames: readonly number[]) =>
            frames.filter(f => f > 700);
        expect(() => loadSeries(root, { ...NONE, pokedFrames, allowPoked: false })).toThrow(
            /after a poke \(frames 900;/,
        );
        expect(loadSeries(root, { ...NONE, pokedFrames, allowPoked: true })).toHaveLength(2);
    });

    it.each([
        [undefined, [600, 1200]],
        ['1200', [1200]],
        ['600,1200', [600, 1200]],
    ])('picks the frames --at %s names', (at, frames) => {
        const series = [600, 1200].map(frame => ({ frame, ram: Buffer.alloc(1), layout: PSX }));
        const flags = new Map(at === undefined ? [] : [['at', at]]);
        expect(atFrames(flags, series)).toEqual(frames);
    });

    it.each(['600,', '600,,1200', '6e2', '-600', '0x258', ' 600'])(
        'refuses --at %j: each item is a frame number',
        at => {
            expect(() => atFrames(new Map([['at', at]]), [])).toThrow(/isn't a frame/);
        },
    );
});
