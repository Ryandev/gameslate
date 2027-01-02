import { guard } from '@mabelguide/sdk';
import type * as Sources from '@mabelguide/sources';
import type { Platform } from '@mabelguide/sources';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { matchPluginForPid } from './process-match.js';
import { mayMapWindowsImages } from './unreadable-programs.js';

/*
 * OSPROC-22, OSPROC-23: a look reads a program's memory map only when Wine can have put a Windows image
 * in it, and finds what it found when every map was read (the map was the biggest cost of a look,
 * #1629). A fake /proc counts the maps; the matching is the real one.
 */
interface Program {
    exe: string;
    args: string[];
    /** the PE images its map holds, and its ELF build id */
    images: { exePath: string; buildId: string }[];
    buildId: string | null;
}
const table = new Map<number, Program>();
let mapsRead: number[] = [];

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const real = actual.processesOf(actual.osFor('linux'));
    return {
        ...actual,
        currentOs: () => ({
            ...actual.osFor('linux'),
            processes: {
                ...real,
                exePath: (pid: number) => table.get(pid)?.exe ?? '',
                commandLine: (pid: number) => table.get(pid)?.args ?? [],
                workingDirectory: () => '/',
                executableBuildId: (pid: number) => table.get(pid)?.buildId ?? null,
                mappedPeExecutables: (pid: number) => {
                    mapsRead.push(pid);
                    return (table.get(pid)?.images ?? []).map(({ exePath, buildId }) => ({
                        exePath,
                        pe: { buildId },
                    }));
                },
            },
        }),
    };
});

const source = (buildId: string): PinnedSource => ({
    gameId: buildId.toLowerCase(),
    pluginId: `p-${buildId.toLowerCase()}`,
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([[buildId, { region: 'x' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([[buildId, { kind: 'program' }]]),
});
const plugins = [source('NATIVE-ID'), source('GAME-PE'), source('XENIA-PE')];
const xenia: Platform = {
    id: 'x360',
    label: 'Xbox 360',
    identify: () => null,
    emulatorPrograms: [/^xenia_canary\.exe$/i],
};
const hashes = new ImageHashes({ file: null, log: () => {} });
const look = (pid: number) => {
    const matched = matchPluginForPid(pid, plugins, hashes, [xenia]);
    guard(matched.kind === 'matched', 'the fake /proc refuses nothing');
    return matched.match;
};

const GAME = '/home/user/.steam/steam/steamapps/compatdata/7/pfx/drive_c/Game/game.exe';
const XENIA = '/home/user/emu/xenia_canary.exe';
const PROTON = '/home/user/.steam/steam/steamapps/common/Proton 9.0/files/bin/wine64-preloader';
/* [name, the program, its maps read, the plugin it finds] */
const programs: [string, Program, number, string | undefined][] = [
    [
        'a native Linux program',
        {
            exe: '/opt/game/native-game',
            args: ['native-game', '--fullscreen'],
            images: [],
            buildId: 'NATIVE-ID',
        },
        0,
        'p-native-id',
    ],
    [
        'a native program that nothing reads',
        { exe: '/usr/bin/sleep', args: ['sleep', '1000'], images: [], buildId: 'SLEEP-ID' },
        0,
        undefined,
    ],
    [
        'a game under Proton (Steam)',
        {
            exe: PROTON,
            args: ['Z:\\home\\user\\game.exe'],
            images: [{ exePath: GAME, buildId: 'GAME-PE' }],
            buildId: null,
        },
        1,
        'p-game-pe',
    ],
    [
        'a game under a plain wine-preloader',
        {
            exe: '/usr/bin/wine-preloader',
            args: ['wine-preloader'],
            images: [{ exePath: GAME, buildId: 'GAME-PE' }],
            buildId: null,
        },
        1,
        'p-game-pe',
    ],
    [
        'a game under a Wine build with another name (the path says Wine)',
        {
            exe: '/opt/my-wine/bin/runner',
            args: ['runner'],
            images: [{ exePath: GAME, buildId: 'GAME-PE' }],
            buildId: null,
        },
        1,
        'p-game-pe',
    ],
    [
        'a Windows program whose own arguments name its .exe',
        {
            exe: '/opt/runner/launch',
            args: ['launch', 'C:\\Games\\game.exe'],
            images: [{ exePath: GAME, buildId: 'GAME-PE' }],
            buildId: null,
        },
        1,
        'p-game-pe',
    ],
    [
        "a Windows emulator's own exe under Wine (its platform's, never read as a game)",
        {
            exe: PROTON,
            args: ['Z:\\home\\user\\emu\\xenia_canary.exe'],
            images: [{ exePath: XENIA, buildId: 'XENIA-PE' }],
            buildId: null,
        },
        1,
        undefined,
    ],
];

describe('the look reads a program map only when Wine can have put an image in it', () => {
    beforeEach(() => {
        table.clear();
        mapsRead = [];
    });

    it.each(programs)('OSPROC-22, OSPROC-23: %s', (_, program, maps, plugin) => {
        table.set(500, program);
        expect(look(500).plugin?.pluginId).toBe(plugin);
        expect(mapsRead.length).toBe(maps);
    });

    it('OSPROC-22: two hundred native programs cause no map read at all', () => {
        for (let pid = 1000; pid < 1200; pid++)
            table.set(pid, {
                exe: `/tmp/sl${pid}`,
                args: [`sl${pid}`, '1000'],
                images: [],
                buildId: null,
            });
        for (let pid = 1000; pid < 1200; pid++) look(pid);
        expect(mapsRead).toEqual([]);
    });

    it.each([
        ['/usr/bin/wine', [], true],
        ['/usr/lib/wine/wine64', [], true],
        ['/x/Proton - Experimental/files/bin/wine64-preloader', [], true],
        ['/x/runner', ['Z:\\g\\GAME.EXE'], true],
        ['/x/runner', ['/x/game.exe', '-fullscreen'], true],
        ['/x/game.exe', [], true],
        ['/usr/bin/sleep', ['sleep', '1000'], false],
        ['/usr/bin/firefox', ['firefox', '--new-window'], false],
        ['/opt/game/native-game', ['native-game', '/home/user/saves/exe'], false],
    ])('OSPROC-22: %s %j can map a Windows image: %s', (exePath, args, can) => {
        expect(mayMapWindowsImages(exePath, () => args)).toBe(can);
    });

    /* Recorded 2027-01-02 on Ubuntu (Wine 9.0 from the distribution, and the Wine of Steam's
     * "Proton - Experimental", run in a throwaway prefix on a copy of cmd.exe named game.exe):
     * each process's link and arguments as /proc gave them. Every one of them has its Windows
     * file mapped. The Windows programs' arguments start with their Windows path, which holds
     * whatever the Wine build is called; a child like ping is known by its file alone. */
    const STEAM_PROTON = '/home/user/.local/share/Steam/steamapps/common/Proton - Experimental';
    const recorded: [string, string, string[]][] = [
        [
            'Wine 9.0 game',
            '/usr/lib/wine/wine64',
            ['C:\\Game\\game.exe', '/c', 'ping -n 40 127.0.0.1 >nul'],
        ],
        ['Wine 9.0 child', '/usr/lib/wine/wine64', ['ping', '-n', '40', '127.0.0.1']],
        ['Wine 9.0 service', '/usr/lib/wine/wine64', ['C:\\windows\\system32\\services.exe']],
        [
            'Proton game',
            `${STEAM_PROTON}/files/bin/wine64-preloader`,
            ['C:\\Game\\game.exe', '/c', 'ping -n 40 127.0.0.1 >nul'],
        ],
        [
            'Proton child',
            `${STEAM_PROTON}/files/bin/wine64-preloader`,
            ['ping', '-n', '40', '127.0.0.1'],
        ],
        [
            'Proton service',
            `${STEAM_PROTON}/files/bin/wine64-preloader`,
            ['C:\\windows\\system32\\services.exe'],
        ],
    ];

    it.each(recorded)('OSPROC-22: the recorded %s can map a Windows image', (_, exePath, args) => {
        expect(mayMapWindowsImages(exePath, () => args)).toBe(true);
    });

    it.each(recorded.filter(([, , args]) => args.some(arg => /\.exe/i.test(arg))))(
        'OSPROC-22: the recorded %s is still found when its file is not named like Wine',
        (_, __, args) => {
            expect(mayMapWindowsImages('/opt/renamed/runner', () => args)).toBe(true);
        },
    );

    it('OSPROC-22: a program named by its file is not asked for its arguments', () => {
        let asked = 0;
        mayMapWindowsImages('/usr/bin/wine64-preloader', () => (asked++, []));
        expect(asked).toBe(0);
    });
});
