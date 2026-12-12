import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cueToc, parseCue, psxDiscHash } from './psx-disc-hash.js';

const SECTOR = 2352;
/* a recognisable stand-in for a disc's first sectors: no game data in the repo */
const pattern = (sectors: number) =>
    Buffer.from(Array.from({ length: sectors * SECTOR }, (_, i) => (i * 7) & 0xff));

let dir = '';
afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = '';
});

function disc(cue: string, files: Record<string, Buffer>): string {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'psx-disc-'));
    for (const [name, bytes] of Object.entries(files))
        fs.writeFileSync(path.join(dir, name), bytes);
    fs.writeFileSync(path.join(dir, 'game.cue'), cue);
    return path.join(dir, 'game.cue');
}

const TWO_FILES = [
    'FILE "game (Track 1).bin" BINARY',
    '  TRACK 01 MODE2/2352',
    '    INDEX 01 00:00:00',
    'FILE "game (Track 2).bin" BINARY',
    '  TRACK 02 AUDIO',
    '    PREGAP 00:02:00',
    '    INDEX 01 00:00:00',
].join('\r\n');

describe("BizHawk's PlayStation disc hash (the .bk2 header's SHA1)", () => {
    /*
     * The goldens are a CRC-32 over the TOC BizHawk builds (session format, first and last track,
     * 100 slots of control, exists, LBA; the lead-out in slot 100) and the first 26 raw sectors,
     * worked out apart from this code. The same reading gives 074DD6D9 for the US Vagrant Story
     * disc, TASVideos movie 6315M's header value (2026-12-12).
     */
    it('hashes a one-track disc', () => {
        const cue = disc('FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n', {
            'game.bin': pattern(30),
        });
        expect(psxDiscHash(cue)).toBe('B8DC4638');
    });

    it('places a later file’s track after the earlier files and its pregap, and the lead-out after all', () => {
        const sheet = parseCue(TWO_FILES);
        expect(sheet.files).toEqual(['game (Track 1).bin', 'game (Track 2).bin']);
        const toc = cueToc(sheet, [30, 100]);
        expect(toc.sessionFormat).toBe(0x20);
        expect(toc.tracks).toEqual([
            { number: 1, control: 4, lba: 0 },
            { number: 2, control: 0, lba: 30 + 150 },
        ]);
        expect(toc.leadout).toBe(30 + 150 + 100);
        const cue = disc(TWO_FILES, {
            'game (Track 1).bin': pattern(30),
            'game (Track 2).bin': Buffer.alloc(100 * SECTOR),
        });
        expect(psxDiscHash(cue)).toBe('880E3F3C');
    });

    it('reads a cue saved with a UTF-8 BOM, as BizHawk does', () => {
        const sheet = parseCue(`\uFEFF${TWO_FILES}`);
        expect(sheet.files).toEqual(['game (Track 1).bin', 'game (Track 2).bin']);
    });

    it('makes the session CD-XA once any track is MODE2, as BizHawk 2.9.1 does (CUE_Compile.cs)', () => {
        const audioFirst = parseCue(
            'FILE "a.bin" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nTRACK 02 MODE2/2352\nINDEX 01 00:10:00\n',
        );
        expect(cueToc(audioFirst, [3000]).sessionFormat).toBe(0x20);
        const noMode2 = parseCue('FILE "a.bin" BINARY\nTRACK 01 MODE1/2352\nINDEX 01 00:00:00\n');
        expect(cueToc(noMode2, [3000]).sessionFormat).toBe(0);
    });

    it.each([
        ['no tracks', 'FILE "a.bin" BINARY\n', /has no tracks/],
        [
            'a track 1 that skips into its file',
            'FILE "a.bin" BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:02:00\n',
            /track 1 doesn't start/,
        ],
        [
            'a mode the PS1 has no use for',
            'FILE "a.bin" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\n',
            /MODE1\/2048/,
        ],
        [
            'a track with no INDEX 01',
            'FILE "a.bin" BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nINDEX 00 00:10:00\n',
            /track 2 has no INDEX 01/,
        ],
    ])('refuses a cue with %s', (_name, cue, message) => {
        expect(() => parseCue(cue)).toThrow(message);
    });

    it('refuses an image that isn’t whole raw sectors, or too short to hash', () => {
        const cue = 'FILE "game.bin" BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\n';
        expect(() => psxDiscHash(disc(cue, { 'game.bin': Buffer.alloc(SECTOR * 30 + 1) }))).toThrow(
            /whole 2352-byte sectors/,
        );
        fs.rmSync(dir, { recursive: true });
        expect(() => psxDiscHash(disc(cue, { 'game.bin': pattern(10) }))).toThrow(
            /shorter than the 26 sectors/,
        );
    });
});
