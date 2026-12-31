import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLATFORMS } from '@mabelguide/sources';
import type * as Sources from '@mabelguide/sources';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import { fakePe } from '../../../sources/src/testing/fake-pe.js';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';

/*
 * SHELL-73: a Windows game Steam started under Proton without Mabel's launch option, as the
 * installed service sees it: `exe`, `cwd`, `maps` and `environ` refused, `cmdline` readable. The
 * process tree, the Windows paths and the S: drive are Proton 11's, as the gaming PC has them.
 */

const table = new Map<number, string[]>();
const memoryOpened: number[] = [];
const refused = (): never => {
    throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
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
                listPids: () => [...table.keys()],
                ownerUid: () => process.getuid?.() ?? 0,
                commandLine: (pid: number) => table.get(pid) ?? [],
                exePath: refused,
                workingDirectory: refused,
                environment: refused,
                mappedPeExecutables: refused,
                executableBuildId: refused,
                openMemory: (pid: number) => {
                    memoryOpened.push(pid);
                    return { refused: 'failed' as const };
                },
            },
        }),
    };
});

const { DirectAttach, launchThroughMabel } = await import('./direct-attach.js');
const { windowsGameOnCommandLine } = await import('./windows-command-line.js');

const KNIGHT_BUILD = 'aa'.repeat(16);
const PENITENT_BUILD = 'bb'.repeat(16);
const codeOf = (gameId: string) => Buffer.from(`${gameId}'s own code`);
const sha1 = (bytes: Buffer) => createHash('sha1').update(bytes).digest('hex');

const source = (gameId: string, buildId: string): PinnedSource => ({
    gameId,
    pluginId: 'p',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([[buildId, { region: 'x' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([[buildId, { kind: 'program', gameCodeSha1: [sha1(codeOf(gameId))] }]]),
});
const knight = source('knight', KNIGHT_BUILD);
const penitent = source('penitent', PENITENT_BUILD);
const TITLES: Record<string, string> = { knight: 'Hollow Knight', penitent: 'Blasphemous' };

let library = '';
let hashes = new ImageHashes({ file: null, log: () => {} });
const common = () => path.join(library, 'steamapps', 'common');

/* a Unity game's folder: its player, and the code that says which game it is */
function install(folder: string, program: string, bytes: Buffer, code: Buffer): string {
    const dir = path.join(common(), folder);
    const managed = path.join(dir, `${program}_Data`, 'Managed');
    fs.mkdirSync(managed, { recursive: true });
    fs.writeFileSync(path.join(dir, `${program}.exe`), bytes);
    fs.writeFileSync(path.join(dir, 'UnityPlayer.dll'), '');
    fs.writeFileSync(path.join(managed, 'Assembly-CSharp.dll'), code);
    return path.join(dir, `${program}.exe`);
}

const onZ = (file: string) => `Z:${file.replaceAll('/', '\\')}`;
const onS = (file: string, root = library) =>
    `S:\\${path.relative(root, file).replaceAll('/', '\\')}`;

/* Steam's launch of `file` as Linux lists it, the game's own process last */
function steamStarts(file: string, windowsPath: string): void {
    const proton = path.join(common(), 'Proton 11.0');
    const wine = `${proton}/files/lib/wine/x86_64-unix/wine`;
    const played = [`${proton}/proton`, 'waitforexitandrun', file];
    [
        ['/home/user/.local/share/Steam/steamrt64/reaper', 'SteamLaunch', '--', ...played],
        ['python3', ...played],
        [`${wine}server`],
        ['c:\\windows\\system32\\steam.exe', file],
        ['C:\\windows\\system32\\services.exe'],
        [`${path.dirname(windowsPath)}\\UnityCrashHandler64.exe`, '--attach', '300', '1'],
        [windowsPath],
    ].forEach((args, i) => table.set(100 + i, args));
}

function scan(plugins: readonly PinnedSource[], blocked: readonly PinnedSource[] = []) {
    const notices: Array<string | null> = [];
    const daemon = {
        activeGame: () => null,
        hasIpcBridge: () => false,
        hasUnintroducedWrapper: () => false,
        launchWrappers: () => [],
        reportUnsupported: (notice: string | null) => void notices.push(notice),
    };
    const direct = new DirectAttach(
        daemon,
        plugins,
        {
            opener: new FakeOpener(),
            titleOf: id => TITLES[id] ?? id,
            log: () => {},
            hashes,
            steamLibraries: () => ['/nowhere/Steam', library],
        },
        () => ({ ppid: 1, startTime: '1' }),
    );
    direct.setBlocked(blocked);
    return { direct, notices };
}

/* the scan until it says something: the first look only starts the game code's hash */
async function noticeOf(plugins: readonly PinnedSource[], blocked: readonly PinnedSource[] = []) {
    const { direct, notices } = scan(plugins, blocked);
    vi.useFakeTimers({ toFake: ['performance'] });
    await vi.waitFor(
        () => {
            vi.advanceTimersByTime(2000);
            direct.pollTick();
            expect(notices.at(-1)).toBeTypeOf('string');
        },
        { timeout: 20_000, interval: 10 },
    );
    return notices.at(-1);
}

/* what the command line alone gives, with the game code's sha1 already worked out */
async function named(plugins: readonly PinnedSource[], args: string[], codeFile?: string) {
    table.set(7, args);
    if (codeFile !== undefined) {
        const code = {
            path: codeFile,
            sha1: () => Promise.resolve(sha1(fs.readFileSync(codeFile))),
        };
        await vi.waitFor(() => expect(hashes.sha1Of(code).state).toBe('hashed'), {
            timeout: 20_000,
        });
    }
    return windowsGameOnCommandLine(7, plugins, { hashes, steamLibraries: () => [library] });
}
const codeBeside = (exe: string) =>
    path.join(exe.replace(/\.exe$/, '_Data'), 'Managed', 'Assembly-CSharp.dll');

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    library = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-proton-')));
    hashes = new ImageHashes({ file: null, log: () => {} });
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    table.clear();
    memoryOpened.length = 0;
    fs.rmSync(library, { recursive: true, force: true });
});

const installKnight = () =>
    install('Hollow Knight', 'hollow_knight', fakePe(KNIGHT_BUILD), codeOf('knight'));
const installPenitent = () =>
    install('Blasphemous', 'Blasphemous', fakePe(PENITENT_BUILD), codeOf('penitent'));

describe('a Windows game Steam started without Mabel, under the installed service', () => {
    it.each([
        ['on Proton’s S: drive, the Steam library', onS],
        ['on Z:, the whole disk', onZ],
        [
            'on an S: that is the library’s steamapps',
            (f: string) => onS(f, path.join(library, 'steamapps')),
        ],
    ])('SHELL-73: Hollow Knight is named, never opened, %s', async (_, windowsPath) => {
        const file = installKnight();
        steamStarts(file, windowsPath(file));
        expect(await noticeOf([penitent, knight])).toBe(launchThroughMabel('Hollow Knight'));
        expect(memoryOpened).toEqual([]);
    });

    it("SHELL-73: Blasphemous's Windows version is named", async () => {
        const file = installPenitent();
        steamStarts(file, onS(file));
        expect(await noticeOf([knight, penitent])).toBe(launchThroughMabel('Blasphemous'));
        expect(memoryOpened).toEqual([]);
    });

    it('SHELL-73: a blocked one is said to be blocked', async () => {
        const file = installKnight();
        steamStarts(file, onS(file));
        expect(await noticeOf([], [knight])).toBe(
            'Not read: Hollow Knight is blocked in Settings.',
        );
    });

    it('SHELL-73, SETTINGS-532: an emulator started without its launcher is still named', async () => {
        const rom = path.join(library, 'game.z64');
        const head = Buffer.alloc(0x1040);
        head.writeUInt32BE(0x80371240);
        head.set([0x4e, 0x54, 0x53, 0x54, 2], 0x3b);
        fs.writeFileSync(rom, head);
        const cartridge: PinnedSource = {
            ...source('knight', 'NTST.2'),
            pins: new Map([['NTST.2', { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
        };
        hashes = new KnownImageHashes();
        table.set(7, ['/usr/bin/retroarch', '-L', '/cores/mupen64plus_next.so', rom]);
        const hint = PLATFORMS.find(p => p.id === 'n64')?.launcherHint;
        expect(hint).toBeTypeOf('string');
        expect(await noticeOf([cartridge])).toBe(launchThroughMabel('Hollow Knight', hint));
        expect(memoryOpened).toEqual([]);
    });
});

describe('windowsGameOnCommandLine takes no path at its word', () => {
    it('SHELL-73: the game is named by its file, and only the plugin is given', async () => {
        const file = installKnight();
        expect(await named([knight], [onS(file)], codeBeside(file))).toEqual({ plugin: knight });
    });

    it('SHELL-73: a folder with an accent is found, as the kernel gives its bytes', async () => {
        library = path.join(library, 'Jeux éà');
        const file = installKnight();
        const bytes = Buffer.from(onZ(file), 'utf8').toString('latin1');
        expect(await named([knight], [bytes], codeBeside(file))).toEqual({ plugin: knight });
    });

    it('SHELL-73: another program or another game with that name says nothing', async () => {
        const other = install('A', 'hollow_knight', fakePe('cc'.repeat(16)), codeOf('knight'));
        expect(await named([knight], [onS(other)])).toBeNull();
        /* the same stock Unity player, with another game's code */
        const twin = install('B', 'hollow_knight', fakePe(KNIGHT_BUILD), codeOf('another'));
        expect(await named([knight], [onS(twin)], codeBeside(twin))).toBeNull();
    });

    it('SHELL-73: only the program itself counts, by a whole path on a drive that is known', async () => {
        const file = installKnight();
        await named([knight], [onS(file)], codeBeside(file));
        for (const args of [
            ['c:\\windows\\system32\\steam.exe', file],
            ['reaper', '--', onS(file)],
            [file],
            ['hollow_knight.exe'],
            [`C:${onS(file).slice(2)}`],
            [onS(path.join(path.dirname(file), 'gone.exe'))],
            [],
        ])
            expect(await named([knight], args), args.join(' ')).toBeNull();
    });

    it('SHELL-73, SETTINGS-104: a never-read program is not named, whatever its file holds', async () => {
        const file = install('F', 'firefox', fakePe(KNIGHT_BUILD), codeOf('knight'));
        expect(await named([knight], [onS(file)], codeBeside(file))).toBeNull();
    });

    it('SHELL-73: a FIFO named like a game says nothing and holds nothing up', async () => {
        const pipe = path.join(library, 'hollow_knight.exe');
        execFileSync('mkfifo', [pipe]);
        expect(await named([knight], [onZ(pipe)])).toBeNull();
    });
});
