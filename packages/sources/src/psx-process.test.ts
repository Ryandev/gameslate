import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LiveCopyPicker, SAMPLE_GAP_MS } from './n64-live-copy.js';
import { MemorySearches } from './n64-search.js';
import { PSX_RAM_BYTES, psxBuildId } from './psx.js';
import {
    discFileFromCommandLine,
    parseCueTrackPath,
    parseM3uFirstEntry,
    psxMemoryOf,
    withPsxRamAnchor,
} from './psx-process.js';
import { fakePsxEmulator, fakePsxImage } from './testing/psx-fakes.js';

describe('PSX command-line disc resolution and background RAM attach', () => {
    it('resolves .bin, .cue and .m3u command-line arguments to the underlying disc', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-'));
        try {
            const { image } = fakePsxImage();
            const binPath = path.join(dir, 'Chrono.Cross.CD1.bin');
            const cuePath = path.join(dir, 'Chrono.Cross.CD1.cue');
            const m3uPath = path.join(dir, 'Chrono Cross.m3u');
            fs.writeFileSync(binPath, image);
            fs.writeFileSync(
                cuePath,
                'FILE "Chrono.Cross.CD1.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n',
            );
            fs.writeFileSync(m3uPath, '# multi-disc\nChrono.Cross.CD1.cue\n');

            const fromCue = discFileFromCommandLine(['retroarch', '-L', 'beetle.so', cuePath]);
            const fromM3u = discFileFromCommandLine(['retroarch', m3uPath]);
            expect(fromCue?.path).toBe(binPath);
            expect(fromCue?.disc.serial).toBe('SLUS-01041');
            expect(fromM3u?.path).toBe(binPath);
            expect(psxBuildId(fromM3u!.disc)).toBe(psxBuildId(fromCue!.disc));

            const anchored = withPsxRamAnchor(fromCue!.disc, binPath, {
                romOffset: 0x1c00,
                ramAddress: 0x80011400,
            });
            expect(anchored.ramAnchor?.code.length).toBe(64);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('parses quoted and unquoted .cue FILE lines and .m3u playlists', () => {
        expect(parseCueTrackPath('FILE "disc 1.bin" BINARY', '/roms')).toBe('/roms/disc 1.bin');
        expect(parseCueTrackPath('FILE disc1.bin BINARY', '/roms')).toBe('/roms/disc1.bin');
        expect(parseM3uFirstEntry('\n# comment\ndisc1.cue\ndisc2.cue', '/roms')).toBe(
            '/roms/disc1.cue',
        );
    });

    it('searches 2 MB PSX RAM in a worker and picks the changing copy when shadowed', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-psx-mem-'));
        try {
            const { image, exe } = fakePsxImage();
            const binPath = path.join(dir, 'game.bin');
            fs.writeFileSync(binPath, image);
            const { disc } = discFileFromCommandLine(['emu', binPath])!;

            const shadow = fakePsxEmulator(exe, 0n, 0);
            const live = fakePsxEmulator(exe, BigInt(PSX_RAM_BYTES), 0);
            const memFile = path.join(dir, 'proc.mem');
            const flushMemFile = () => {
                const combined = new Uint8Array(PSX_RAM_BYTES * 2);
                combined.set(shadow.ram, 0);
                combined.set(live.ram, PSX_RAM_BYTES);
                fs.writeFileSync(memFile, combined);
            };
            flushMemFile();

            let clock = 1000;
            const searches = new MemorySearches(() => clock);
            const picker = new LiveCopyPicker(() => clock);
            const procMem = {
                regions: () => [
                    { start: 0n, end: BigInt(PSX_RAM_BYTES) },
                    { start: BigInt(PSX_RAM_BYTES), end: BigInt(PSX_RAM_BYTES * 2) },
                ],
                read: (a: bigint, n: number) => shadow.read(a, n) ?? live.read(a, n),
            };

            /* First call kicks off the background worker; wait until it finishes and takes sample 1 */
            let attached = psxMemoryOf(procMem, disc, ['emu', binPath], {
                memPath: memFile,
                searches,
                picker,
            });
            for (let i = 0; i < 40 && attached === null; i++) {
                await new Promise(r => setTimeout(r, 25));
                attached = psxMemoryOf(procMem, disc, ['emu', binPath], {
                    memPath: memFile,
                    searches,
                    picker,
                });
            }
            expect(attached).toBeNull();

            /* Advance live RAM words and clock past SAMPLE_GAP_MS; second sample picks live 2 MB */
            const liveView = new DataView(live.ram.buffer);
            for (let i = 0; i < 120; i++) liveView.setUint32(0x50000 + i * 4, i + 1, true);
            clock += SAMPLE_GAP_MS + 10;
            attached = psxMemoryOf(procMem, disc, ['emu', binPath], {
                memPath: memFile,
                searches,
                picker,
            });
            expect(attached).not.toBeNull();
            expect(attached?.read(0x80050000n, 4)?.readUInt32LE(0)).toBe(1);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
