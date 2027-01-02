import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Sources from '@mabelguide/sources';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { FakeOpener } from '../testing/fake-opener.js';

/*
 * SETTINGS-910 to 913 (#1618): a Linux game started from its own icon, as the installed service sees
 * it: `exe`, `cwd`, `maps` and `environ` refused, `cmdline` readable. The AppImage's command line
 * and its two processes are the ones recorded on the newcomer's PC (2027-01-02).
 */

const table = new Map<number, string[]>();
/* the system's own facts of each process; none has the init process above it */
const parents = new Map<number, number>();
const memoryOpened: number[] = [];
const logged: string[] = [];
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
                /* a character a byte, as the kernel's bytes are read */
                commandLine: (pid: number) =>
                    (table.get(pid) ?? []).map(arg => Buffer.from(arg, 'utf8').toString('latin1')),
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
const { linuxGameOnCommandLine } = await import('./linux-command-line.js');

const BUILD = '7c'.repeat(20);
const SHOOTER_NAME = 'old-shooter';
const shooter: PinnedSource = {
    gameId: 'shooter',
    pluginId: 'p',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([[BUILD, { region: 'x' }]]),
    executableHints: [SHOOTER_NAME],
    createSession: () => null,
    pins: new Map([[BUILD, { kind: 'program' }]]),
};
const NOTICE = launchThroughMabel('Old Shooter');
const BLOCKED = 'Not read: Old Shooter is blocked in Settings.';

/* the smallest ELF64 that carries a build id: its header, the id's note and two section headers */
function fakeElf(buildId: string): Buffer {
    const NOTE_AT = 0x100;
    const SECTIONS_AT = 0x200;
    const note = Buffer.concat([
        Buffer.from(new Uint32Array([4, buildId.length / 2, 3]).buffer),
        Buffer.from('GNU\0'),
        Buffer.from(buildId, 'hex'),
    ]);
    const elf = Buffer.alloc(SECTIONS_AT + 2 * 64);
    elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
    elf.writeBigUInt64LE(BigInt(SECTIONS_AT), 40);
    elf.writeUInt16LE(64, 58);
    elf.writeUInt16LE(2, 60);
    elf.set(note, NOTE_AT);
    const section = SECTIONS_AT + 64;
    elf.writeUInt32LE(7, section + 4);
    elf.writeBigUInt64LE(BigInt(NOTE_AT), section + 24);
    elf.writeBigUInt64LE(BigInt(note.length), section + 32);
    return elf;
}
/* an AppImage's own program is its runtime, whose build id is no game's */
function fakeAppImage(): Buffer {
    const runtime = fakeElf('ab'.repeat(20));
    runtime.set([0x41, 0x49, 2], 8);
    return runtime;
}

let home = '';
let hashes = new ImageHashes({ file: null, log: () => {} });
const APPIMAGE = `${SHOOTER_NAME}-0.30.2-linux-x86_64.appimage`;
function put(name: string, bytes: Buffer): string {
    const file = path.join(home, name);
    fs.writeFileSync(file, bytes);
    return file;
}
const iconStarts = (program: string) => [program, '-iwad', 'freeware1.wad', '-window'];
const named = (...args: string[]) => {
    table.set(7, args);
    return linuxGameOnCommandLine(7, [shooter], hashes);
};

function scanning(wrappers: Array<{ pid: number; startTime: string }> = [], blocked = false) {
    const said: Array<string | null> = [];
    const direct = new DirectAttach(
        {
            activeGame: () => null,
            hasIpcBridge: () => wrappers.length > 0,
            hasUnintroducedWrapper: () => false,
            launchWrappers: () => wrappers,
            reportUnsupported: (notice: string | null) => void said.push(notice),
        },
        blocked ? [] : [shooter],
        {
            opener: new FakeOpener(),
            titleOf: () => 'Old Shooter',
            log: line => void logged.push(line),
            hashes,
            steamLibraries: () => [],
        },
        pid => ({ ppid: parents.get(pid) ?? 1, startTime: String(pid) }),
    );
    if (blocked) direct.setBlocked([shooter]);
    const look = () => {
        vi.advanceTimersByTime(2000);
        direct.pollTick();
        return said.at(-1);
    };
    return { look, said };
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['performance'] });
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-linux-')));
    hashes = new ImageHashes({ file: null, log: () => {} });
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    table.clear();
    parents.clear();
    memoryOpened.length = 0;
    logged.length = 0;
    fs.rmSync(home, { recursive: true, force: true });
});

describe('a Linux game started without Mabel, under the installed service', () => {
    it('SETTINGS-910, SETTINGS-912: an AppImage started from its icon is named, never opened nor its path said, and the notice goes when it stops', () => {
        const args = iconStarts(put(APPIMAGE, fakeAppImage()));
        /* the game, and the runtime's second process that serves its files */
        table.set(6735, args);
        table.set(6740, args);
        const { look } = scanning();
        look();
        expect(look()).toBe(NOTICE);
        expect(memoryOpened).toEqual([]);
        expect(logged).toEqual([]);
        expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(APPIMAGE);
        table.clear();
        expect(look()).toBeNull();
    });

    it('SETTINGS-910: a blocked one is said to be blocked, not how to launch it', () => {
        table.set(50, iconStarts(put(APPIMAGE, fakeAppImage())));
        expect(scanning([], true).look()).toBe(BLOCKED);
    });

    it('SETTINGS-913: started through Mabel it says nothing, though the AppImage leaves a process outside the wrapper', () => {
        const args = iconStarts(put(APPIMAGE, fakeAppImage()));
        table.set(6661, ['node', 'mabel.mjs', 'run', '--', ...args]);
        table.set(6735, args);
        table.set(6740, args);
        parents.set(6735, 6661);
        const { look, said } = scanning([{ pid: 6661, startTime: '6661' }]);
        look();
        look();
        expect(said).toEqual([]);
        /* the same two with no wrapper above either are the game started without it */
        parents.clear();
        table.delete(6661);
        look();
        expect(look()).toBe(NOTICE);
    });

    it.each([
        ['as typed', []],
        ['behind a program Steam puts first', ['/home/user/steam-runtime/run', '--']],
    ])(
        'SETTINGS-913: nor when a script inside the AppImage started the game by another command (%s)',
        (_how, before) => {
            const args = iconStarts(put(APPIMAGE, fakeAppImage()));
            table.set(6661, ['node', 'mabel.mjs', 'run', '--', ...before, ...args]);
            table.set(6735, ['/tmp/.mount_old-shAbC123/usr/bin/game-main', ...args.slice(1)]);
            table.set(6740, args);
            parents.set(6735, 6661);
            const { look, said } = scanning([{ pid: 6661, startTime: '6661' }]);
            look();
            look();
            expect(said).toEqual([]);
            /* another copy, started with a command of its own, is still said */
            table.set(6800, [args[0] ?? '', '-iwad', 'another.wad']);
            look();
            expect(look()).toBe(NOTICE);
        },
    );

    it('SETTINGS-915: one look isn’t enough: a game on its way up through Mabel, or on its way out, is never said', () => {
        const args = iconStarts(put(APPIMAGE, fakeAppImage()));
        table.set(6735, args);
        const { look, said } = scanning();
        look();
        table.clear();
        look();
        table.set(6735, args);
        look();
        expect(said).toEqual([]);
        expect(look()).toBe(NOTICE);
        table.clear();
        expect(look()).toBeNull();
    });
});

describe('linuxGameOnCommandLine takes no name at its word', () => {
    it('SETTINGS-911: a plain program is named when its file is a build the plugin pins', () => {
        const file = put(SHOOTER_NAME, fakeElf(BUILD));
        expect(named(...iconStarts(file))?.plugin).toBe(shooter);
        put(SHOOTER_NAME, fakeElf('cc'.repeat(20)));
        expect(named(...iconStarts(file))).toBeNull();
        put(SHOOTER_NAME, Buffer.from('#!/bin/sh\n'));
        expect(named(...iconStarts(file))).toBeNull();
        expect(named(put('another-name', fakeElf(BUILD)))).toBeNull();
    });

    it('SETTINGS-911: a Unity game’s player is named only with the code the build pins beside it', async () => {
        const code = Buffer.from('this game’s code');
        const sha1 = createHash('sha1').update(code).digest('hex');
        const file = put('Unity Game.x86_64', fakeElf(BUILD));
        const managed = path.join(home, 'Unity Game_Data', 'Managed');
        fs.mkdirSync(managed, { recursive: true });
        const assembly = path.join(managed, 'Assembly-CSharp.dll');
        fs.writeFileSync(path.join(home, 'UnityPlayer.so'), '');
        fs.writeFileSync(assembly, code);
        vi.useRealTimers();
        await vi.waitFor(() =>
            expect(hashes.sha1Of({ path: assembly, sha1: () => Promise.resolve(sha1) }).state).toBe(
                'hashed',
            ),
        );
        const unity = (pinned: string): PinnedSource => ({
            ...shooter,
            executableHints: ['Unity Game.x86_64'],
            pins: new Map([[BUILD, { kind: 'program', gameCodeSha1: [pinned] }]]),
        });
        table.set(7, [file]);
        expect(linuxGameOnCommandLine(7, [unity(sha1)], hashes)).not.toBeNull();
        expect(linuxGameOnCommandLine(7, [unity('0'.repeat(40))], hashes)).toBeNull();
    });

    it.each([
        `${SHOOTER_NAME}.AppImage`,
        'Old-Shooter-v2.0.4-x86_64.AppImage',
        `${SHOOTER_NAME}_1.0.appimage`,
    ])('SETTINGS-911: %s is the program’s AppImage, in a folder with an accent too', name => {
        home = path.join(home, 'Jeux éà');
        fs.mkdirSync(home);
        expect(named(put(name, fakeAppImage()))?.plugin).toBe(shooter);
        home = path.dirname(home);
    });

    it.each([
        `${SHOOTER_NAME}-launcher.AppImage`,
        `my-${SHOOTER_NAME}-1.0.AppImage`,
        `${SHOOTER_NAME}s-1.0.AppImage`,
        `${SHOOTER_NAME}-1.0.AppImage.zsync`,
        `${SHOOTER_NAME}-1.0.zip`,
    ])('SETTINGS-911: %s is not, whatever it holds', name => {
        expect(named(put(name, fakeAppImage()))).toBeNull();
    });

    it('SETTINGS-911: a file with an AppImage’s name that is none says nothing', () => {
        expect(named(put(APPIMAGE, fakeElf('ab'.repeat(20))))).toBeNull();
        expect(named(put(APPIMAGE, Buffer.from('notes about the game')))).toBeNull();
        expect(named(path.join(home, 'gone', APPIMAGE))).toBeNull();
    });

    it('SETTINGS-911: a program inside an AppImage’s mount counts by its exact name', () => {
        const at = (program: string) => named(`/tmp/.mount_old-shAbC123/usr/bin/${program}`);
        expect(at(SHOOTER_NAME)?.plugin).toBe(shooter);
        expect(at(`${SHOOTER_NAME}-tool`)).toBeNull();
        expect(named(`/tmp/${SHOOTER_NAME}`)).toBeNull();
        expect(named(`/tmp/.mount_x/../${SHOOTER_NAME}`)).toBeNull();
        expect(named(`/home/user/.mount_x/${SHOOTER_NAME}`)).toBeNull();
    });

    it('SETTINGS-911: a browser tab, an editor, a launcher or a script with the name says nothing', () => {
        const game = put(APPIMAGE, fakeAppImage());
        for (const args of [
            ['/opt/google/chrome/chrome', `https://example.org/${APPIMAGE}`],
            ['/usr/bin/gedit', game],
            ['/usr/bin/python3', game],
            ['/home/user/.local/share/Steam/reaper', 'SteamLaunch', '--', game],
            ['/bin/sh', '-c', game],
            /* relative: the folder it started in is refused */
            [`./${APPIMAGE}`],
            [SHOOTER_NAME],
            [],
        ])
            expect(named(...args)).toBeNull();
    });

    it('SETTINGS-911: a plugin can’t name a program that is never read, an emulator, or a game with no build', () => {
        const claims = (hint: string, program: string, builds = shooter.supportedBuildIds) => {
            table.set(7, [program]);
            const plugin = { ...shooter, executableHints: [hint], supportedBuildIds: builds };
            return linuxGameOnCommandLine(7, [plugin], hashes);
        };
        for (const hint of ['firefox', 'rpcs3']) {
            expect(claims(hint, put(`${hint}-1.0.AppImage`, fakeAppImage()))).toBeNull();
            expect(claims(hint, `/tmp/.mount_x/usr/bin/${hint}`)).toBeNull();
            expect(claims(hint, put(hint, fakeElf(BUILD)))).toBeNull();
            /* the file is judged by the program's own name, whatever the declared one holds */
            for (const file of [`${hint}-1.0`, `${hint}-1.0.AppImage`, `${hint}-x86_64.AppImage`]) {
                expect(claims(file, put(file, fakeElf(BUILD)))).toBeNull();
                expect(claims(file, `/tmp/.mount_x/usr/bin/${file}`)).toBeNull();
            }
            expect(claims(`${hint}-1`, put(`${hint}-1-2.AppImage`, fakeAppImage()))).toBeNull();
        }
        /* and a game whose own name has a version in it is still named */
        const second = put('old-shooter-2', fakeElf(BUILD));
        expect(claims('old-shooter-2', second)).not.toBeNull();
        expect(claims(SHOOTER_NAME, put(APPIMAGE, fakeAppImage()), new Map())).toBeNull();
    });

    it('SETTINGS-911: a FIFO named like a game holds nothing up', () => {
        for (const name of [SHOOTER_NAME, APPIMAGE]) {
            const fifo = path.join(home, name);
            execFileSync('mkfifo', [fifo]);
            expect(named(fifo)).toBeNull();
        }
    });
});
