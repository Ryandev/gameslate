import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import createDebug from 'debug';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import type * as Sources from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';
import { WrappedGame, WrapperProblems } from './launch-wrapper.js';

/*
 * SETTINGS-104: a wrapper, then Steam's reaper, then the `steam.exe` stub Proton starts, then the
 * game, over a fake process table. The game is read; the stub is not opened. The scan walks down
 * through the refused stub to its child.
 */
/* the stub where Proton puts it, and where only the never-readable list (not SETTINGS-70's Wine
 * folders) refuses it */
const STUBS = [
    '/home/user/pfx/drive_c/windows/system32/steam.exe',
    '/home/user/Games/launcher/steam.exe',
];
let STUB = STUBS[0] ?? '';
const GAME = '/home/user/pfx/drive_c/Program Files/Game/game.exe';

const opened: number[] = [];
const processes = {
    parents: new Map([
        [10, 1],
        [11, 10],
        [12, 11],
        [13, 12],
    ]),
    exe: new Map([
        [10, '/usr/bin/mabel'],
        [11, '/home/user/.steam/ubuntu12_32/reaper'],
        [12, '/usr/lib/wine/wine64-preloader'],
        [13, '/usr/lib/wine/wine64-preloader'],
    ]),
    pe: new Map<number, { exePath: string; pe: { buildId: string } }[]>(),
    args: new Map<number, string[]>(),
};

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const real = actual.processesOf(actual.osFor('linux'));
    return {
        ...actual,
        currentOs: () => ({
            ...actual.osFor('linux'),
            processes: {
                ...real,
                listPids: () => [...processes.parents.keys()],
                parentPid: (pid: number) => processes.parents.get(pid) ?? null,
                exePath: (pid: number) => processes.exe.get(pid) ?? '',
                commandLine: (pid: number) => processes.args.get(pid) ?? [],
                workingDirectory: () => '/',
                executableBuildId: () => null,
                mappedPeExecutables: (pid: number) => processes.pe.get(pid) ?? [],
                isRunning: () => true,
                stat: () => ({ ppid: 1, startTime: '1' }),
                openMemory: (pid: number) => {
                    opened.push(pid);
                    return { pid, close() {} };
                },
            },
        }),
        openPluginSession: () => ({ poll: () => null, gone: () => false, close() {} }),
    };
});

const source = (hints: string[]): PinnedSource => ({
    gameId: 'g',
    pluginId: 'p',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([['GAME-PE', { region: 'x' }]]),
    executableHints: hints,
    createSession: () => null,
    pins: new Map([['GAME-PE', { kind: 'program' }]]),
});

async function scan(hints: string[], extra: PinnedSource[] = [], ticks = 1, gameBuild = 'GAME-PE') {
    opened.length = 0;
    processes.pe.set(12, [{ exePath: STUB, pe: { buildId: 'GAME-PE' } }]);
    processes.pe.set(13, [{ exePath: GAME, pe: { buildId: gameBuild } }]);
    const sent: { type: string; [k: string]: unknown }[] = [];
    const reading = {
        plugins: [source(hints), ...extra],
        providers: new Map(),
        hashes: new KnownImageHashes(),
        problems: new WrapperProblems(),
        opener: new FakeOpener(),
        gate: { refused: () => false, titleOf: (id: string) => id },
    };
    const link = { send: (m: { type: string }) => sent.push(m) };
    const wrapped = new WrappedGame(reading, link as never);
    for (let i = 0; i < ticks; i++) await wrapped.tick(10);
    return sent;
}

describe.each(STUBS)('a launch wrapper, then the steam.exe stub at %s, then the game', stub => {
    beforeEach(() => {
        STUB = stub;
    });

    it('SETTINGS-104: the game is read and the stub is not opened', async () => {
        const sent = await scan([]);
        expect(opened).toEqual([13]);
        expect(sent.filter(m => m.type === 'bridge:reading')).toEqual([
            expect.objectContaining({ gameId: 'g', pid: 13 }),
        ]);
    });

    it('SETTINGS-105: the stub leaves no Reading-now record and, unnamed by a plugin, no notice', async () => {
        const sent = await scan([]);
        expect(sent.some(m => m.type === 'bridge:reading' && m.pid === 12)).toBe(false);
        expect(sent.some(m => m.type === 'bridge:unsupported')).toBe(false);
    });

    it('SETTINGS-105: a plugin naming the stub gets the "Not read" notice, with no path, and the game is still read', async () => {
        const sent = await scan(['steam.exe']);
        expect(sent).toContainEqual({
            type: 'bridge:unsupported',
            detail: 'Not read: steam.exe is never read by Mabel.',
        });
        expect(JSON.stringify(sent)).not.toContain('/home/user');
        expect(opened).toEqual([13]);
    });
});

/* a console game's ROM on the command line of a process that is never read: its image is not a
 * way in to the process (SETTINGS-104, 105) */
describe('a refused process whose arguments name a console game', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'never-read-'));
    const rom = path.join(dir, 'game.z64');
    const head = new Uint8Array(0x1040);
    new DataView(head.buffer).setUint32(0, 0x80371240);
    head.set([0x4e, 0x54, 0x53, 0x54, 2], 0x3b);
    fs.writeFileSync(rom, head);
    const n64: PinnedSource = {
        ...source([]),
        gameId: 'n64game',
        supportedBuildIds: new Map([['NTST.2', { region: 'x' }]]),
        pins: new Map([['NTST.2', { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
    };

    beforeEach(() => {
        STUB = STUBS[0] ?? '';
        processes.parents.set(14, 10);
        processes.exe.set(14, '/usr/lib/wine/wine64-preloader');
        processes.args.set(14, ['wine', rom]);
    });
    afterEach(() => {
        processes.parents.delete(14);
        processes.exe.delete(14);
        processes.args.delete(14);
        processes.pe.delete(14);
        createDebug.disable();
    });

    it('SETTINGS-104: a Wine process mapping steam.exe is not opened as the console game its arguments name', async () => {
        processes.pe.set(14, [{ exePath: STUB, pe: { buildId: 'OTHER' } }]);
        const sent = await scan([], [n64]);
        expect(opened).not.toContain(14);
        expect(sent.some(m => m.type === 'bridge:reading' && m.pid === 14)).toBe(false);
    });

    it('SETTINGS-105: a refused native program no plugin names is not opened by the unclaimed-game log either', async () => {
        processes.exe.set(14, '/usr/lib/firefox/firefox');
        createDebug.enable('mabel:unclaimed');
        await scan([]);
        expect(opened).not.toContain(14);
    });

    it('SETTINGS-105: the unclaimed-game log does open a program that is not refused (the control)', async () => {
        processes.exe.set(14, '/usr/lib/wine/wine64-preloader');
        processes.pe.set(14, [{ exePath: '/x/other.exe', pe: { buildId: 'OTHER' } }]);
        createDebug.enable('mabel:unclaimed');
        await scan([]);
        expect(opened).toContain(14);
    });

    it('SETTINGS-105: the Not read notice is sent once, not on every scan tick', async () => {
        /* no game to open, so every tick scans */
        const sent = await scan(['steam.exe'], [], 3, 'NOT-A-BUILD');
        expect(sent.filter(m => m.type === 'bridge:unsupported')).toHaveLength(1);
    });
});
