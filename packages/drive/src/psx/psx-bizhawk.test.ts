import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { nodeRunFiles } from '../common/run-files.js';
import { loadSeries } from '../common/snapshot-series.js';
import { parsePokeIn } from '../common/poke.js';
import { PSX_BIOS_BYTES, sha1Of } from './psx-bios.js';
import { parsePsxWatch } from './psx-attract.js';
import {
    PSX_LUA_RAM,
    checkBootedBios,
    settlePsxRunFiles,
    copyDisc,
    filePsxSnapshot,
    psxSnapshotLua,
} from './psx-bizhawk.js';
import { PSX_SERIES } from './psx-codes.js';

const RAM_BYTES = 0x200000;
const reader = { files: nodeRunFiles, sleep: () => Promise.resolve() };

let dirs: string[] = [];
const tempDir = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'psx-bizhawk-'));
    dirs.push(d);
    return d;
};
afterEach(() => {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
    dirs = [];
});

describe("a PlayStation movie's BizHawk script", () => {
    it('dumps MainRAM little-endian, and checks the BIOS before the first frame', () => {
        const lua = psxSnapshotLua('C:\\runs\\1', [600], { watches: [], pokes: [] });
        expect(lua).toContain('memory.usememorydomain("MainRAM")');
        expect(lua).toContain('dir .. "bios.rom"');
        expect(lua).toContain('memory.read_u32_le(');
        /* the BIOS check runs once the movie plays, before the first frame advance */
        expect(lua.indexOf('bios dumped')).toBeLessThan(
            lua.indexOf('emu.frameadvance()\n  local n'),
        );
        expect(lua.indexOf('local function note')).toBeLessThan(lua.indexOf('bios dumped'));
    });

    it('reads watches and writes pokes at their offset into the 2 MB RAM, little-endian', () => {
        const lua = psxSnapshotLua('C:\\runs\\1', [600], {
            watches: [parsePsxWatch('0x800f196c:4'), parsePsxWatch('0xa005e240:1')],
            pokes: [parsePokeIn(PSX_LUA_RAM, '1000:u16@0x8005ff28=7')],
        });
        expect(lua).toContain('memory.read_u32_le(0xf196c)');
        expect(lua).toContain('memory.read_u8(0x5e240)');
        expect(lua).toContain('memory.write_u16_le(0x5ff28, 7)');
        const float = psxSnapshotLua('C:\\runs\\1', [600], {
            watches: [],
            pokes: [parsePokeIn(PSX_LUA_RAM, '1000:f32@0x80100000=1')],
        });
        /* an f32 is written as its IEEE bits, in the console's byte order */
        expect(float).toContain('memory.write_u32_le(0x100000, 1065353216)');
    });
});

describe('PlayStation pokes', () => {
    it('take an address in the 2 MB main RAM and refuse one past it', () => {
        expect(parsePokeIn(PSX_LUA_RAM, '1000:u32@0x801ffffc=1')).toMatchObject({
            frame: 1000,
            type: 'u32',
            address: 0x801ffffc,
        });
        expect(() => parsePokeIn(PSX_LUA_RAM, '1000:u8@0x80200000=1')).toThrow(
            "0x80200000 isn't in MainRAM (0x80000000-0x801fffff)",
        );
    });
});

describe('a PlayStation frame filed from a BizHawk run', () => {
    function runFolder(frame: number, ram: Buffer, log: string) {
        const outDir = tempDir();
        fs.writeFileSync(path.join(outDir, `${frame}.ram`), ram);
        fs.writeFileSync(path.join(outDir, `${frame}.png`), 'png');
        fs.writeFileSync(path.join(outDir, `${frame}.state`), 'state');
        return { outDir, snapshotDir: tempDir(), log };
    }

    it('is filed as a PS1 attract sample is, so find and codes read it', async () => {
        const ram = Buffer.alloc(RAM_BYTES);
        ram.writeUInt32LE(0x8006c684, 0x68800);
        const watches = [parsePsxWatch('0x800f196c:4')];
        const run = { ...runFolder(1800, ram, 'snapshot 600\nwatch 1800 3\n'), watches };
        const filed = await filePsxSnapshot(reader, run, 1800);
        expect(filed).toEqual({ dir: path.join(run.snapshotDir, '001800'), reset: false });
        expect(fs.readdirSync(filed.dir).sort()).toEqual([
            'bizhawk.state',
            'ram.bin',
            'ram.json',
            'sample.json',
            'screen.png',
        ]);
        expect(JSON.parse(fs.readFileSync(path.join(filed.dir, 'ram.json'), 'utf8'))).toEqual({
            platform: 'psx',
            byteOrder: 'little',
        });
        expect(JSON.parse(fs.readFileSync(path.join(filed.dir, 'sample.json'), 'utf8'))).toEqual({
            frame: 1800,
            reason: 'watch',
            watched: { '0x800f196c:4': 3 },
        });
        const [snap] = loadSeries(run.snapshotDir, { ...PSX_SERIES, allowPoked: false });
        expect(snap?.frame).toBe(1800);
        expect(snap?.layout).toEqual({ platform: 'psx', byteOrder: 'little' });
    });

    it('refuses a dump that is not 2 MB, or a frame BizHawk took no screenshot of', async () => {
        const short = runFolder(600, Buffer.alloc(0x800000), '');
        await expect(filePsxSnapshot(reader, { ...short, watches: [] }, 600)).rejects.toThrow(
            /8388608 bytes, not the PS1's 2 MB/,
        );
        const run = runFolder(600, Buffer.alloc(RAM_BYTES), '');
        fs.rmSync(path.join(run.outDir, '600.png'));
        await expect(filePsxSnapshot(reader, { ...run, watches: [] }, 600)).rejects.toThrow(
            /no screenshot of frame 600/,
        );
    });
});

describe('the BIOS a PlayStation run booted', () => {
    const bios = Buffer.alloc(PSX_BIOS_BYTES, 3);
    const installed = { sha1: sha1Of(bios), name: 'SCPH-TEST', region: 'U' as const, bytes: bios };

    const settled = async (dump: Buffer | undefined, log: string, over: boolean) => {
        const outDir = tempDir();
        if (dump) fs.writeFileSync(path.join(outDir, 'bios.rom'), dump);
        fs.writeFileSync(path.join(outDir, 'log.txt'), log);
        await settlePsxRunFiles(reader, outDir, over);
        return outDir;
    };

    it("passes when BizHawk's BiosROM is the installed BIOS, and names both hashes when not", async () => {
        const outDir = await settled(bios, 'system PSX movie PLAY\nbios dumped\n', false);
        /* recorded, and no copy of the BIOS left behind */
        expect(fs.existsSync(path.join(outDir, 'bios.rom'))).toBe(false);
        await expect(checkBootedBios(reader, outDir, installed)).resolves.toBeUndefined();
        /* settled twice (a partial collect, then the full one): the record still answers */
        await settlePsxRunFiles(reader, outDir, true);
        await expect(checkBootedBios(reader, outDir, installed)).resolves.toBeUndefined();
        const other = Buffer.alloc(PSX_BIOS_BYTES, 4);
        const wrong = await settled(other, 'bios dumped\n', false);
        await expect(checkBootedBios(reader, wrong, installed)).rejects.toThrow(
            `booted a BIOS with sha1 ${sha1Of(other)}, not the SCPH-TEST installed (${installed.sha1})`,
        );
    });

    it('leaves a dump BizHawk may still be writing, and deletes it unrecorded once BizHawk has stopped', async () => {
        const writing = await settled(bios.subarray(0, 4096), 'system PSX movie PLAY\n', false);
        expect(fs.existsSync(path.join(writing, 'bios.rom'))).toBe(true);
        const stopped = await settled(bios.subarray(0, 4096), 'system PSX movie PLAY\n', true);
        expect(fs.readdirSync(stopped)).toEqual(['log.txt']);
        await expect(checkBootedBios(reader, stopped, installed)).rejects.toThrow(
            /no dump of the BIOS/,
        );
    });
});

describe("a PlayStation disc copied into BizHawk's run folder", () => {
    it('copies each file the cue names and rewrites the cue to name the copies', () => {
        const from = tempDir();
        fs.writeFileSync(path.join(from, 'Game (Track 1).bin'), 'one');
        fs.writeFileSync(path.join(from, 'Game (Track 2).bin'), 'two');
        const cue = path.join(from, 'Game.cue');
        fs.writeFileSync(
            cue,
            'FILE "Game (Track 1).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\nFILE "Game (Track 2).bin" BINARY\r\n  TRACK 02 AUDIO\r\n    INDEX 01 00:00:00\r\n',
        );
        const outDir = tempDir();
        const { open, copies } = copyDisc(cue, outDir);
        expect(open).toBe(path.join(outDir, 'rom.cue'));
        expect(copies.map(c => path.basename(c))).toEqual([
            'rom.cue',
            'rom.track01.bin',
            'rom.track02.bin',
        ]);
        expect(fs.readFileSync(open, 'utf8')).toContain(
            'FILE "rom.track02.bin" BINARY\r\n  TRACK 02 AUDIO',
        );
        expect(fs.readFileSync(path.join(outDir, 'rom.track02.bin'), 'utf8')).toBe('two');
    });
});
