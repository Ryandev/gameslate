import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GamePlugin } from '@gameslate/sources';
import { describe, expect, it } from 'vitest';
import { knownUnsupported, matchN64Rom, matchPluginForPid } from './process-match.js';

const plugin = (
    unsupportedExecutables?: GamePlugin['unsupportedExecutables'],
    buildIds: string[] = [],
): GamePlugin => ({
    gameId: 'g',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map(buildIds.map(b => [b, { region: b }])),
    executableHints: [],
    ...(unsupportedExecutables ? { unsupportedExecutables } : {}),
    createSession: () => null,
});

describe('knownUnsupported', () => {
    it("gives the plugin's reason for an executable it names, ignoring case", () => {
        const plugins = [plugin(), plugin([{ executable: 'doom.exe', reason: 'Closed source.' }])];
        expect(knownUnsupported(plugins, 'DOOM.EXE')).toBe('Closed source.');
        expect(knownUnsupported(plugins, 'dsda-doom')).toBeUndefined();
    });
});

/* A ROM image's start: z64 magic, then the game code "NTST" and version 2 in the header. */
function romHead(): Uint8Array {
    const head = new Uint8Array(0x1040);
    new DataView(head.buffer).setUint32(0, 0x80371240);
    head.set([0x4e, 0x54, 0x53, 0x54, 2], 0x3b);
    return head;
}

describe('matchN64Rom', () => {
    const readHead = (path: string) => (path === '/roms/game.z64' ? romHead() : null);

    it('matches the plugin that verified the ROM on the command line', () => {
        const n64 = plugin(undefined, ['NTST.2']);
        const match = matchN64Rom(['gopher64', '/roms/game.z64'], [plugin(), n64], readHead);
        expect(match?.plugin).toBe(n64);
        expect(match?.n64Rom?.gameCode).toBe('NTST');
    });

    it('stays quiet about ROMs no plugin knows, and processes without one', () => {
        expect(
            matchN64Rom(['gopher64', '/roms/game.z64'], [plugin(undefined, ['NTST.1'])], readHead),
        ).toBeNull();
        expect(matchN64Rom(['firefox'], [plugin(undefined, ['NTST.2'])], readHead)).toBeNull();
    });
});

describe('matchN64Rom with a RAM anchor', () => {
    const readHead = (path: string) => (path === '/roms/game.z64' ? romHead() : null);
    const anchored: GamePlugin = {
        ...plugin(),
        supportedBuildIds: new Map([
            ['NTST.2', { region: 'us', ramAnchor: { romOffset: 0x1300, ramAddress: 0x80042f50 } }],
        ]),
    };

    it("reads the anchor's bytes from the ROM for the search", () => {
        const code = new Uint8Array(64).fill(9);
        /* a first ROM-named file that isn't a ROM: the anchor comes from the one that matched */
        const read = (p: string, offset: number, length: number) =>
            p === '/roms/game.z64' && offset === 0x1300 && length === 64 ? code : null;
        const match = matchN64Rom(
            ['retroarch', '/roms/notes.z64', '/roms/game.z64'],
            [anchored],
            readHead,
            read,
        );
        expect(match?.n64Rom?.ramAnchor?.code).toBe(code);
    });

    /* not swallowed with the /proc errors: the player is told why the game won't attach */
    it("says so when the ROM can't give them", () => {
        const match = matchN64Rom(
            ['retroarch', '/roms/game.z64'],
            [anchored],
            readHead,
            () => null,
        );
        expect(match).toEqual({
            unsupportedDetail: expect.stringMatching(
                /^g: \/roms\/game.z64 has no 64 bytes at 0x1300/,
            ),
        });
    });
});

/* Review fix: a relative ROM path was opened against the daemon's working directory, so an
 * emulator started from the ROM's folder was never matched. */
describe('matchPluginForPid', () => {
    it("finds a relative ROM path in the emulator's own working directory", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-roms-'));
        fs.writeFileSync(path.join(dir, 'game.z64'), romHead());
        const n64 = plugin(undefined, ['NTST.2']);
        /* a stand-in emulator: started in the ROM's folder with just its file name */
        const emulator = spawn(
            process.execPath,
            ['-e', 'setTimeout(() => {}, 10000)', 'game.z64'],
            {
                cwd: dir,
            },
        );
        try {
            await new Promise(resolve => emulator.once('spawn', resolve));
            expect(matchPluginForPid(emulator.pid ?? 0, [n64]).plugin).toBe(n64);
        } finally {
            emulator.kill();
        }
    });
});
