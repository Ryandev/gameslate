import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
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
        [10, '/usr/bin/gameslate'],
        [11, '/home/user/.steam/ubuntu12_32/reaper'],
        [12, '/usr/lib/wine/wine64-preloader'],
        [13, '/usr/lib/wine/wine64-preloader'],
    ]),
    pe: new Map<number, { exePath: string; pe: { buildId: string } }[]>(),
};

vi.mock('@gameslate/sources', async importOriginal => {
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
                commandLine: () => [],
                workingDirectory: () => '/',
                executableBuildId: () => null,
                mappedPeExecutables: (pid: number) => processes.pe.get(pid) ?? [],
                isRunning: () => true,
                openMemory: (pid: number) => {
                    opened.push(pid);
                    return { pid, close() {} };
                },
            },
        }),
        openPluginSession: () => ({ poll: () => null, close() {} }),
    };
});

const source = (hints: string[]): PinnedSource => ({
    gameId: 'g',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([['GAME-PE', { region: 'x' }]]),
    executableHints: hints,
    createSession: () => null,
    pins: new Map([['GAME-PE', { kind: 'program' }]]),
});

function scan(hints: string[]) {
    opened.length = 0;
    processes.pe.set(12, [{ exePath: STUB, pe: { buildId: 'GAME-PE' } }]);
    processes.pe.set(13, [{ exePath: GAME, pe: { buildId: 'GAME-PE' } }]);
    const sent: { type: string; [k: string]: unknown }[] = [];
    const reading = {
        plugins: [source(hints)],
        providers: new Map(),
        hashes: new ImageHashes({ file: null, log: () => {} }),
        problems: new WrapperProblems(),
        gate: { refused: () => false, titleOf: (id: string) => id },
    };
    const link = { send: (m: { type: string }) => sent.push(m) };
    new WrappedGame(reading, link as never).tick(10);
    return sent;
}

describe.each(STUBS)('a launch wrapper, then the steam.exe stub at %s, then the game', stub => {
    beforeEach(() => {
        STUB = stub;
    });

    it('SETTINGS-104: the game is read and the stub is not opened', () => {
        const sent = scan([]);
        expect(opened).toEqual([13]);
        expect(sent.filter(m => m.type === 'bridge:reading')).toEqual([
            expect.objectContaining({ gameId: 'g', pid: 13 }),
        ]);
    });

    it('SETTINGS-105: the stub leaves no Reading-now record and, unnamed by a plugin, no notice', () => {
        const sent = scan([]);
        expect(sent.some(m => m.type === 'bridge:reading' && m.pid === 12)).toBe(false);
        expect(sent.some(m => m.type === 'bridge:unsupported')).toBe(false);
    });

    it('SETTINGS-105: a plugin naming the stub gets the "Not read" notice, with no path, and the game is still read', () => {
        const sent = scan(['steam.exe']);
        expect(sent).toContainEqual({
            type: 'bridge:unsupported',
            detail: 'Not read: steam.exe is never read by GameSlate.',
        });
        expect(JSON.stringify(sent)).not.toContain('/home/user');
        expect(opened).toEqual([13]);
    });
});
