import { guard } from '@mabelguide/sdk';
import { PLATFORMS } from '@mabelguide/sources';
import type * as Sources from '@mabelguide/sources';
import { createN64Platform } from '@mabelguide/sources/consoles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';
import { isUnreadableProgram, platformsRunning } from './unreadable-programs.js';
import { isEmulatorName } from './windows-programs.js';

/*
 * SETTINGS-530 to 535: under the installed service the system refuses `exe`, `cwd`, `maps` and
 * `environ` of every process while `cmdline` stays readable (#850). A refusal is its own result,
 * never "not a game", and the command line alone only ever gives a notice.
 */

interface Fake {
    exe: string;
    /* `maps` refused while the exe is readable */
    mapsRefused?: boolean;
    args: string[];
    /* its parent, for the walk below a wrapper */
    parent?: number;
}
const table = new Map<number, Fake>();
const memoryOpened: number[] = [];

const errorWith = (code: string) => Object.assign(new Error(`${code}: /proc/1/x`), { code });

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const real = actual.processesOf(actual.osFor('linux'));
    return {
        ...actual,
        currentOs: () => ({
            ...actual.osFor('linux'),
            processes: {
                ...real,
                listPids: () => [...table.keys()],
                parentPid: (pid: number) => table.get(pid)?.parent ?? null,
                exePath: (pid: number) => {
                    const fake = table.get(pid);
                    if (fake === undefined) throw errorWith('ENOENT');
                    /* a failure with no system code, whose message names a path */
                    if (fake.exe === 'NO-CODE') throw new Error('boom: /home/user/secret-name/x');
                    if (
                        fake.exe === 'EACCES' ||
                        fake.exe === 'EPERM' ||
                        fake.exe === 'ENOENT' ||
                        fake.exe === 'ESRCH' ||
                        fake.exe === 'EIO' ||
                        fake.exe === 'EMFILE'
                    )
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
    pluginId: 'p',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([['NTST.2', { region: 'x' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([['NTST.2', { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
};
const hashes = new KnownImageHashes();
const platforms = [n64, gameCube];

afterEach(() => {
    table.clear();
    memoryOpened.length = 0;
    vi.restoreAllMocks();
});

describe('a process whose path the system refuses', () => {
    it.each(['EACCES', 'EPERM'] as const)(
        'SETTINGS-530: %s on the program is its own result, not "not a game"',
        code => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            table.set(7, { exe: code, args: ['retroarch', ROM] });
            expect(matchPluginForPid(7, [game], hashes, platforms)).toEqual({
                kind: 'path-refused',
                code,
            });
        },
    );

    it('SETTINGS-530: a process that is gone (ENOENT) is still "not a game"', () => {
        table.set(7, { exe: 'ENOENT', args: ['retroarch', ROM] });
        expect(matchPluginForPid(7, [game], hashes, platforms)).toEqual({
            kind: 'matched',
            match: {},
        });
    });

    it('SETTINGS-530: ESRCH is gone too, and any other error is unreadable: skipped, not "not a game"', () => {
        table.set(7, { exe: 'ESRCH', args: ['retroarch', ROM] });
        expect(matchPluginForPid(7, [game], hashes, platforms)).toEqual({
            kind: 'matched',
            match: {},
        });
        table.set(8, { exe: 'EIO', args: ['retroarch', ROM] });
        expect(matchPluginForPid(8, [game], hashes, platforms)).toEqual({ kind: 'unreadable' });
    });

    it('SETTINGS-530: a refused `maps` counts as refused even when the program path was readable', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        /* a Wine program: its map is read (OSPROC-22), and the system refuses it */
        table.set(7, {
            exe: '/usr/bin/wine64-preloader',
            mapsRefused: true,
            args: ['retroarch', ROM],
        });
        expect(matchPluginForPid(7, [game], hashes, platforms).kind).toBe('path-refused');
    });

    it('SETTINGS-534: the first refusal is one line with the code and nothing of the process, and a later one adds none', async () => {
        vi.resetModules();
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        const fresh = await import('./process-match.js');
        table.set(7, {
            exe: 'EACCES',
            args: ['retroarch', '/home/user/secret-name/roms/game.z64'],
        });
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

describe('a process whose read fails with another system code', () => {
    it('SETTINGS-530: the journal hears of each code once, by the code only, however many processes and looks', async () => {
        vi.resetModules();
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        const fresh = await import('./process-match.js');
        table.set(7, { exe: 'EIO', args: ['retroarch', '/home/user/secret-name/game.z64'] });
        table.set(8, { exe: 'EIO', args: ['retroarch', ROM] });
        table.set(9, { exe: 'EMFILE', args: ['retroarch', ROM] });
        for (const pid of [7, 8, 7, 9, 9, 8]) {
            expect(fresh.matchPluginForPid(pid, [game], hashes, platforms)).toEqual({
                kind: 'unreadable',
            });
        }
        expect(said).toHaveBeenCalledTimes(2);
        const lines = said.mock.calls.map(call => String(call[0]));
        expect(lines[0]).toContain('EIO');
        expect(lines[1]).toContain('EMFILE');
        for (const line of lines) {
            expect(line).not.toContain('secret-name');
            expect(line).not.toContain('/proc/1/x');
        }
        expect(memoryOpened).toEqual([]);
    });
});

describe('the launch wrapper walk over a process that fails with a system code', () => {
    it('SETTINGS-530, 531: EIO leaves the process out of the walk unopened, and the next one is still matched', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const walk = await import('./process-walk.js');
        table.set(1, { exe: '/usr/bin/wrapper', args: ['wrapper'] });
        table.set(7, { exe: 'EIO', parent: 1, args: ['retroarch', ROM] });
        table.set(8, { exe: '/usr/bin/retroarch', parent: 1, args: ['retroarch', ROM] });
        const pids = [...walk.matchedWalk(1, [game], hashes)].map(found => found.pid);
        expect(pids).toEqual([1, 8]);
        expect(memoryOpened).not.toContain(7);
    });
});

describe('a process whose read fails with no system code', () => {
    it('SETTINGS-536: the launch wrapper walk skips it unopened, still matches the next process, and the journal hears of it once by the error name only', async () => {
        vi.resetModules();
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        const fresh = await import('./process-walk.js');
        table.set(1, { exe: '/usr/bin/wrapper', args: ['wrapper'] });
        table.set(7, { exe: 'NO-CODE', parent: 1, args: ['retroarch', ROM] });
        table.set(8, { exe: '/usr/bin/retroarch', parent: 1, args: ['retroarch', ROM] });
        const walked = () => [...fresh.matchedWalk(1, [game], hashes)].map(found => found.pid);
        expect(walked()).toEqual([1, 8]);
        expect(walked()).toEqual([1, 8]);
        expect(memoryOpened).not.toContain(7);
        expect(said).toHaveBeenCalledTimes(1);
        const line = String(said.mock.calls[0]?.[0]);
        expect(line).toContain('Error');
        expect(line).not.toContain('secret-name');
        expect(line).not.toContain('boom');
    });

    it('SETTINGS-536: matchPluginForPid, which direct attach calls, gives it as unreadable instead of throwing', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        table.set(7, { exe: 'NO-CODE', args: ['retroarch', ROM] });
        expect(matchPluginForPid(7, [game], hashes, platforms)).toEqual({ kind: 'unreadable' });
    });
});

describe('gameOnCommandLine', () => {
    const named = (args: string[], among: readonly PinnedSource[] = [game]) => {
        table.set(7, { exe: 'EACCES', args });
        return gameOnCommandLine(7, among, hashes, platforms);
    };

    it("SETTINGS-532, 533: an emulator's program with an absolute ROM a plugin supports names the plugin's game and its launcher hint", () => {
        const found = named(['/usr/bin/retroarch', '-L', '/cores/mupen.so', ROM]);
        expect(found?.plugin).toBe(game);
        expect(found?.launcherHint).toBe(n64.launcherHint);
    });

    it('SETTINGS-532: a Flatpak is matched by its inner emulator, not by bwrap', () => {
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
    ])('SETTINGS-532: %s says nothing', (_, args) => {
        expect(named(args)).toBeNull();
    });

    it("SETTINGS-532: a game no loaded plugin supports says nothing, and a never-read program's name is not a way in", () => {
        expect(named(['retroarch', ROM], [])).toBeNull();
        expect(named(['firefox', ROM])).toBeNull();
    });

    it('SETTINGS-533: only the plugin and the platform hint are given, never the command line or a detail', () => {
        const found = named(['retroarch', ROM]);
        expect(Object.keys(found ?? {}).sort()).toEqual(['launcherHint', 'plugin']);
    });

    it('SETTINGS-531: it opens no memory', () => {
        named(['retroarch', ROM]);
        expect(memoryOpened).toEqual([]);
    });

    it('SETTINGS-532: the match is made with no process id (a platform may read settings by it)', () => {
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

/* One real program name for each emulator pattern a platform lists. A platform that adds a
 * pattern no name here matches fails the first row, so no console is missed (SETTINGS-532). */
const EMULATOR_NAMES = [
    'retroarch',
    'dolphin',
    'dolphin-emu-nogui',
    'flycast',
    'gopher64',
    'mupen64plus',
    'rpcs3',
    'rpcs3.AppImage',
    'RPCS3.APPIMAGE',
    'rpcs3-v0.0.34-17240-d5b1f54a_linux64.AppImage',
    'xenia.exe',
    'xenia_canary.exe',
    'snes9x',
    'snes9x-gtk',
    'snes9x-qt',
    'snes9x-x64.exe',
];

describe('platformsRunning: an emulator is known by its base name on either separator', () => {
    it('SETTINGS-532: every emulator pattern of every platform has a name in the table', () => {
        const patterns = PLATFORMS.flatMap(p => p.emulatorPrograms ?? []);
        expect(patterns.filter(re => !EMULATOR_NAMES.some(name => re.test(name)))).toEqual([]);
    });

    it.each(
        EMULATOR_NAMES.flatMap(name =>
            [name, `/opt/emu/${name}`, `Z:\\games\\emu\\${name}`].map(
                form => [name, form] as const,
            ),
        ),
    )('SETTINGS-532: %s given as %s names the platforms that run it', (name, form) => {
        const expected = PLATFORMS.filter(p => p.emulatorPrograms?.some(re => re.test(name))).map(
            p => p.id,
        );
        guard(expected.length > 0, `a platform runs ${name}`);
        expect(platformsRunning(form, PLATFORMS).map(p => p.id)).toEqual(expected);
    });
});

/* Names recorded on the gaming PC beside a running RPCS3 AppImage (#888): the wrappers an AppImage
 * starts through, and names that only begin like RPCS3's. None is an emulator. */
const NOT_EMULATOR_NAMES = [
    'AppRun.wrapped',
    'AppRun',
    'rpcs3-something-else',
    'rpcs3.AppImage.zsync',
    'rpcs3-v0.0.34-17240-d5b1f54a_linux64.AppImage.sha256',
    'myrpcs3.AppImage',
];

describe('an AppImage is an emulator by its name, and only by it (#888)', () => {
    it.each(NOT_EMULATOR_NAMES)('SETTINGS-538: %s names no platform', name => {
        expect(platformsRunning(`/tmp/.mount_x/${name}`, PLATFORMS)).toEqual([]);
        expect(isUnreadableProgram(`/tmp/.mount_x/${name}`, PLATFORMS)).toBe(false);
        expect(isEmulatorName(name)).toBe(false);
    });

    it.each(['rpcs3.AppImage', 'rpcs3-v0.0.34-17240-d5b1f54a_linux64.AppImage'])(
        'SETTINGS-537: %s is RPCS3 to the notice, the plugin pin and the Windows list',
        name => {
            expect(platformsRunning(name, PLATFORMS).map(p => p.id)).toEqual(['ps3']);
            expect(isUnreadableProgram(`/tmp/${name}`, PLATFORMS)).toBe(true);
            expect(isEmulatorName(name)).toBe(true);
        },
    );

    it('SETTINGS-539: the recorded emulator names and the non-emulator names share no row', () => {
        expect(NOT_EMULATOR_NAMES.filter(n => EMULATOR_NAMES.includes(n))).toEqual([]);
    });
});
