import { guard } from '@gameslate/sdk';
import { PLATFORMS } from '@gameslate/sources';
import type * as Sources from '@gameslate/sources';
import { createN64Platform } from '@gameslate/sources/consoles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';

/*
 * SETTINGS-440 to 445: under the installed service the system refuses `exe`, `cwd`, `maps` and
 * `environ` of every process while `cmdline` stays readable (#850). A refusal is its own result,
 * never "not a game", and the command line alone only ever gives a notice.
 */

interface Fake {
    exe: string;
    /* `maps` refused while the exe is readable */
    mapsRefused?: boolean;
    args: string[];
}
const table = new Map<number, Fake>();
const memoryOpened: number[] = [];

const errorWith = (code: string) => Object.assign(new Error(`${code}: /proc/1/x`), { code });

vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const real = actual.processesOf(actual.osFor('linux'));
    return {
        ...actual,
        currentOs: () => ({
            ...actual.osFor('linux'),
            processes: {
                ...real,
                exePath: (pid: number) => {
                    const fake = table.get(pid);
                    if (fake === undefined) throw errorWith('ENOENT');
                    if (fake.exe === 'EACCES' || fake.exe === 'EPERM' || fake.exe === 'ENOENT')
                        throw errorWith(fake.exe);
                    return fake.exe;
                },
                commandLine: (pid: number) => table.get(pid)?.args ?? [],
                workingDirectory: () => '/',
                executableBuildId: () => null,
                mappedPeExecutables: (pid: number) => {
                    if (table.get(pid)?.mapsRefused) throw errorWith('EACCES');
                    return [];
                },
                openMemory: (pid: number) => {
                    memoryOpened.push(pid);
                    return { refused: 'failed' as const };
                },
            },
        }),
    };
});

const { gameOnCommandLine, matchPluginForPid } = await import('./process-match.js');

/* An N64 ROM's start: z64 magic, then the game code "NTST" and version 2 in the header. */
function romHead(): Uint8Array {
    const head = new Uint8Array(0x1040);
    new DataView(head.buffer).setUint32(0, 0x80371240);
    head.set([0x4e, 0x54, 0x53, 0x54, 2], 0x3b);
    return head;
}
const ROM = '/roms/game.z64';
const n64 = createN64Platform({
    readHead: file => (file === ROM || file === 'game.z64' ? romHead() : null),
});
const gameCube = PLATFORMS.find(p => p.id === 'gamecube');
guard(gameCube !== undefined, 'the GameCube platform exists');

const game: PinnedSource = {
    gameId: 'g',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([['NTST.2', { region: 'x' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([['NTST.2', { kind: 'unsaid' }]]),
};
const hashes = new ImageHashes({ file: null, log: () => {} });
const platforms = [n64, gameCube];

afterEach(() => {
    table.clear();
    memoryOpened.length = 0;
    vi.restoreAllMocks();
});

describe('a process whose path the system refuses', () => {
    it.each(['EACCES', 'EPERM'] as const)(
        'SETTINGS-440: %s on the program is its own result, not "not a game"',
        code => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            table.set(7, { exe: code, args: ['retroarch', ROM] });
            expect(matchPluginForPid(7, [game], hashes, platforms)).toEqual({
                kind: 'path-refused',
                code,
            });
        },
    );

    it('SETTINGS-440: a process that is gone (ENOENT) is still "not a game"', () => {
        table.set(7, { exe: 'ENOENT', args: ['retroarch', ROM] });
        expect(matchPluginForPid(7, [game], hashes, platforms)).toEqual({
            kind: 'matched',
            match: {},
        });
    });

    it('SETTINGS-440: a refused `maps` counts as refused even when the program path was readable', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        table.set(7, { exe: '/usr/bin/retroarch', mapsRefused: true, args: ['retroarch', ROM] });
        expect(matchPluginForPid(7, [game], hashes, platforms).kind).toBe('path-refused');
    });

    it('SETTINGS-444: the first refusal is one line with the code and nothing of the process, and a later one adds none', async () => {
        vi.resetModules();
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        const fresh = await import('./process-match.js');
        table.set(7, { exe: 'EACCES', args: ['retroarch', '/home/secret-name/roms/game.z64'] });
        table.set(8, { exe: 'EPERM', args: ['retroarch', ROM] });
        fresh.matchPluginForPid(7, [game], hashes, platforms);
        fresh.matchPluginForPid(8, [game], hashes, platforms);
        fresh.matchPluginForPid(7, [game], hashes, platforms);
        expect(said).toHaveBeenCalledTimes(1);
        const line = String(said.mock.calls[0]?.[0]);
        expect(line).toContain('EACCES');
        expect(line).not.toContain('secret-name');
        expect(line).not.toContain('retroarch /');
        expect(line).not.toContain('/proc/7');
    });
});

describe('gameOnCommandLine', () => {
    const named = (args: string[], among: readonly PinnedSource[] = [game]) => {
        table.set(7, { exe: 'EACCES', args });
        return gameOnCommandLine(7, among, hashes, platforms);
    };

    it("SETTINGS-442, 443: an emulator's program with an absolute ROM a plugin supports names the plugin's game and its launcher hint", () => {
        const found = named(['/usr/bin/retroarch', '-L', '/cores/mupen.so', ROM]);
        expect(found?.plugin).toBe(game);
        expect(found?.launcherHint).toBe(n64.launcherHint);
    });

    it('SETTINGS-442: a Flatpak is matched by its inner emulator, not by bwrap', () => {
        expect(named(['gopher64', ROM])?.plugin).toBe(game);
        expect(named(['bwrap', '--unshare-all', '/usr/bin/gopher64', ROM])).toBeNull();
    });

    it.each([
        ["Steam's reaper above a correctly launched game", ['reaper', '--', 'retroarch', ROM]],
        ['KDE’s file manager called dolphin', ['dolphin', '/roms']],
        ['an editor open on retroarch.cfg', ['kate', '/home/user/.config/retroarch/retroarch.cfg']],
        ['a program that is not an emulator, given the ROM', ['kate', ROM]],
        ['an emulator named only in sh -c', ['sh', '-c', `retroarch ${ROM}`]],
        ['an emulator in a later argument', ['env', 'retroarch', ROM]],
        ['an emulator given a relative ROM', ['retroarch', 'game.z64']],
        ['an emulator with a ROM no plugin supports', ['retroarch', '/roms/other.z64']],
    ])('SETTINGS-442: %s says nothing', (_, args) => {
        expect(named(args)).toBeNull();
    });

    it("SETTINGS-442: a game no loaded plugin supports says nothing, and a never-read program's name is not a way in", () => {
        expect(named(['retroarch', ROM], [])).toBeNull();
        expect(named(['firefox', ROM])).toBeNull();
    });

    it('SETTINGS-443: only the plugin and the platform hint are given, never the command line or a detail', () => {
        const found = named(['retroarch', ROM]);
        expect(Object.keys(found ?? {}).sort()).toEqual(['launcherHint', 'plugin']);
    });

    it('SETTINGS-441: it opens no memory', () => {
        named(['retroarch', ROM]);
        expect(memoryOpened).toEqual([]);
    });

    it('SETTINGS-442: the match is made with no process id (a platform may read settings by it)', () => {
        const asked: Array<number | undefined> = [];
        const watching = {
            ...n64,
            identify: (args: readonly string[], pid?: number) => {
                asked.push(pid);
                return n64.identify(args, pid);
            },
        };
        table.set(7, { exe: 'EACCES', args: ['retroarch', ROM] });
        guard(gameOnCommandLine(7, [game], hashes, [watching]) !== null, 'the ROM was named');
        expect(asked).toEqual([undefined]);
    });
});
