import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORMS, type ConsoleImage, type Platform } from '@gameslate/sources';
import { storedZip } from './n64/m64-bk2.js';
import { movieSyncSettings } from './n64/bk2-settings.js';
import {
    bizhawkMovieCopy,
    collectRunId,
    parsePeek,
    resumeFrame,
    runDrive,
    splitFlags,
    tasInBizhawk,
} from './drive.js';
import { type BizhawkHost, nodeRunFiles } from './n64/bizhawk-run.js';
import { idleMovie } from './n64/attract.js';
import { readBk2 } from './n64/bk2.js';
import { pokesKey, readAlterations, readPokes } from './n64/poke.js';
import { sha1 } from './n64/tas-run.js';
import { tasInput } from './n64/altered-run.js';
import { frameDir, writeRamSnapshot } from './common/snapshot-series.js';
import { type DriveConsole, imagePinOf, platformOfGame, tasOfGame } from './drive-consoles.js';

describe('gameslate drive', () => {
    it.each([
        [undefined, undefined],
        ['5000', 5000],
    ])('reads --resume %s as %s', (flag, frame) => {
        expect(resumeFrame(flag)).toBe(frame);
    });

    it.each(['0', '-5', '5.5', 'abc', '', '0x1000', '1e4', ' 5000'])(
        'refuses --resume %j',
        flag => {
            expect(() => resumeFrame(flag)).toThrow(/isn't a frame/);
        },
    );

    it('reads --collect as the run id the command printed', () => {
        expect(collectRunId(undefined)).toBeUndefined();
        expect(collectRunId('1796603917403')).toBe('1796603917403');
    });

    /* the id names a folder under runs\: nothing else may reach outside it */
    it.each(['..', '../emulators', 'm64-1', '', '12/34'])('refuses --collect %j', flag => {
        expect(() => collectRunId(flag)).toThrow(/isn't a run id/);
    });

    it('collects with --collect, never starting or installing BizHawk', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-collect-'));
        const never = (what: string) => () => {
            throw new Error(`--collect ${what} BizHawk`);
        };
        const host: BizhawkHost = {
            gameslateDir: () => path.join(root, 'GameSlate'),
            windowsPath: p => `W:${p}`,
            release: never('fetched'),
            install: never('installed'),
            start: never('started'),
            alive: () => false,
            kill: never('stopped'),
            running: () => [],
            sleep: () => Promise.resolve(),
            now: () => 0,
            files: nodeRunFiles,
        };
        try {
            await expect(
                tasInBizhawk(
                    {
                        moviePath: path.join(root, 'm.bk2'),
                        movieFile: storedZip([
                            ['Header.txt', Buffer.from('MovieVersion BizHawk v2.0\n')],
                            ['SyncSettings.json', Buffer.from('{"o":{"Core":1,"VideoPlugin":4}}')],
                        ]),
                        header: new Map([
                            ['emuVersion', 'Version 2.9.1'],
                            ['Core', 'Mupen64Plus'],
                        ]),
                        rom: path.join(root, 'rom.z64'),
                        romSha1: 'ab'.repeat(20),
                        targets: [7500],
                        flags: new Map([
                            ['emulator', 'bizhawk'],
                            ['collect', '1796603917403'],
                        ]),
                        log: () => undefined,
                    },
                    host,
                ),
            ).rejects.toThrow(/^no BizHawk run 1796603917403 to collect/);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('files a poked run apart, with pokes.json, and snapshots before and after each poke', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-poke-'));
        const home = process.env.HOME;
        process.env.HOME = root;
        let script = '';
        const host: BizhawkHost = {
            gameslateDir: () => path.join(root, 'GameSlate'),
            windowsPath: p => `W:${p}`,
            release: tag => ({
                tag_name: tag,
                assets: [
                    {
                        name: 'BizHawk-win-x64.zip',
                        browser_download_url: 'https://example.com/b.zip',
                    },
                ],
            }),
            install: (_, dir) => {
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(path.join(dir, 'EmuHawk.exe'), 'MZ');
            },
            start: (_, args) => {
                const lua =
                    args.find(a => a.startsWith('--lua=W:'))?.slice('--lua=W:'.length) ?? '';
                script = fs.readFileSync(lua, 'utf8');
                fs.writeFileSync(
                    path.join(path.dirname(lua), 'log.txt'),
                    'system N64 movie PLAY\n',
                );
                fs.writeFileSync(path.join(path.dirname(lua), 'done.txt'), 'done');
                return 4242;
            },
            alive: () => false,
            kill: () => undefined,
            running: () => [],
            sleep: () => Promise.resolve(),
            now: () => 0,
            files: nodeRunFiles,
        };
        const rom = Buffer.alloc(0x1000);
        rom.writeUInt32BE(0x80371240, 0);
        const movieFile = idleMovie({
            frames: 2000,
            rom,
            romSha1: 'ab'.repeat(20),
            bizhawkVersion: '2.9.1',
        });
        const romPath = path.join(root, 'rom.z64');
        fs.writeFileSync(romPath, rom);
        const moviePath = path.join(root, 'm.bk2');
        fs.writeFileSync(moviePath, movieFile);
        const poke = '1300:u32@0x801cab40=1234';
        try {
            const run = {
                moviePath,
                movieFile,
                header: readBk2(movieFile).header,
                rom: romPath,
                romSha1: 'ab'.repeat(20),
                targets: [1500],
                flags: new Map([
                    ['emulator', 'bizhawk'],
                    ['poke', poke],
                ]),
                log: () => undefined,
            };
            expect(await tasInBizhawk(run, host)).toBe(0);
            const runs = path.join(root, 'GameSlate', 'runs');
            const record: unknown = JSON.parse(
                fs.readFileSync(path.join(runs, fs.readdirSync(runs)[0] ?? '', 'run.json'), 'utf8'),
            );
            const key = pokesKey([
                { frame: 1300, type: 'u32', address: 0x801cab40, value: 1234, hold: false },
            ]);
            expect(record).toMatchObject({
                snapshotDir: expect.stringMatching(new RegExp(`-bizhawk-2\\.9\\.1-poke-${key}$`)),
            });
            const snapshotDir = (record as { snapshotDir: string }).snapshotDir;
            expect(snapshotDir.startsWith(root)).toBe(true);
            expect(readPokes(snapshotDir)).toHaveLength(1);
            expect(script).toContain(
                'local targets = { [1300] = true, [1330] = true, [1420] = true, [1500] = true }',
            );
        } finally {
            process.env.HOME = home;
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('plays a pressed run from a pressed copy of the movie, filed apart as a poked run', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-press-'));
        const home = process.env.HOME;
        process.env.HOME = root;
        let script = '';
        let played = Buffer.alloc(0);
        const host: BizhawkHost = {
            gameslateDir: () => path.join(root, 'GameSlate'),
            windowsPath: p => `W:${p}`,
            release: tag => ({
                tag_name: tag,
                assets: [
                    {
                        name: 'BizHawk-win-x64.zip',
                        browser_download_url: 'https://example.com/b.zip',
                    },
                ],
            }),
            install: (_, dir) => {
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(path.join(dir, 'EmuHawk.exe'), 'MZ');
            },
            start: (_, args) => {
                const lua =
                    args.find(a => a.startsWith('--lua=W:'))?.slice('--lua=W:'.length) ?? '';
                script = fs.readFileSync(lua, 'utf8');
                const movieArg = args.find(a => a.startsWith('--movie=W:')) ?? '';
                played = fs.readFileSync(movieArg.slice('--movie=W:'.length));
                fs.writeFileSync(
                    path.join(path.dirname(lua), 'log.txt'),
                    'system N64 movie PLAY\n',
                );
                fs.writeFileSync(path.join(path.dirname(lua), 'done.txt'), 'done');
                return 4242;
            },
            alive: () => false,
            kill: () => undefined,
            running: () => [],
            sleep: () => Promise.resolve(),
            now: () => 0,
            files: nodeRunFiles,
        };
        const rom = Buffer.alloc(0x1000);
        rom.writeUInt32BE(0x80371240, 0);
        const movieFile = idleMovie({
            frames: 2000,
            rom,
            romSha1: 'ab'.repeat(20),
            bizhawkVersion: '2.9.1',
        });
        const romPath = path.join(root, 'rom.z64');
        fs.writeFileSync(romPath, rom);
        const moviePath = path.join(root, 'm.bk2');
        fs.writeFileSync(moviePath, movieFile);
        try {
            const run = {
                moviePath,
                movieFile,
                header: readBk2(movieFile).header,
                rom: romPath,
                romSha1: 'ab'.repeat(20),
                targets: [1500],
                flags: new Map([['emulator', 'bizhawk']]),
                input: tasInput(new Map([['press', '1300:Start']]), 2000, () => Buffer.alloc(0)),
                log: () => undefined,
            };
            expect(await tasInBizhawk(run, host)).toBe(0);
            const runs = path.join(root, 'GameSlate', 'runs');
            const record: unknown = JSON.parse(
                fs.readFileSync(path.join(runs, fs.readdirSync(runs)[0] ?? '', 'run.json'), 'utf8'),
            );
            const key = pokesKey([], [{ frame: 1300, button: 'Start' }]);
            expect(record).toMatchObject({
                snapshotDir: expect.stringMatching(new RegExp(`-bizhawk-2\\.9\\.1-poke-${key}$`)),
            });
            const snapshotDir = (record as { snapshotDir: string }).snapshotDir;
            expect(snapshotDir.startsWith(root)).toBe(true);
            expect(readAlterations(snapshotDir)?.presses).toEqual([
                { frame: 1300, button: 'Start', hold: 4 },
            ]);
            /* the folder is the unpressed movie's, with the presses' key */
            expect(snapshotDir).toContain(sha1(movieFile).slice(0, 12));
            expect(
                readBk2(played).frames.flatMap((f, i) => (f.pad.buttons.has('Start') ? [i] : [])),
            ).toEqual([1300, 1301, 1302, 1303]);
            expect(fs.readFileSync(moviePath)).toEqual(movieFile);
            expect(script).toContain(
                'local targets = { [1300] = true, [1330] = true, [1420] = true, [1500] = true }',
            );
        } finally {
            process.env.HOME = home;
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('refuses --collect on RetroArch, which keeps no run folder', async () => {
        await expect(
            runDrive(['tas', 'm.bk2', 'rom.z64', '7500', '--collect', '1796603917403']),
        ).rejects.toThrow(/--collect needs --emulator bizhawk/);
    });

    it('reads a peek as a guest address and a size of 1, 2 or 4', () => {
        expect(parsePeek('0x8011acb4:2')).toEqual({ address: 0x8011acb4n, size: 2 });
        expect(() => parsePeek('0x8011acb4:3')).toThrow(/isn't 0x<address>/);
        expect(() => parsePeek('8011acb4:2')).toThrow(/isn't 0x<address>/);
    });

    it('refuses --resume on RetroArch, whose replay always starts from frame 0', async () => {
        await expect(
            runDrive(['tas', 'm.bk2', 'rom.z64', '7500', '--resume', '5000']),
        ).rejects.toThrow(/--resume needs --emulator bizhawk/);
    });

    it('refuses --video on RetroArch, which would replay the movie unchanged', async () => {
        await expect(
            runDrive(['tas', 'm.bk2', 'rom.z64', '7500', '--video', 'gliden64']),
        ).rejects.toThrow(/--video needs --emulator bizhawk/);
    });

    it('replays the copy --video and --cpu ask for on BizHawk', () => {
        const movie = storedZip([
            ['Header.txt', Buffer.from('MovieVersion BizHawk v2.0\n')],
            ['SyncSettings.json', Buffer.from('{"o":{"Core":2,"VideoPlugin":3}}')],
        ]);
        const flags = splitFlags(['--video', 'angrylion', '--cpu', 'interpreter']).flags;
        const copy = bizhawkMovieCopy(movie, flags);
        if (!copy) throw new Error('expected a copy');
        expect(movieSyncSettings(copy)).toEqual({ VideoPlugin: 5, Core: 1 });
        expect(() => bizhawkMovieCopy(movie, splitFlags([]).flags)).toThrow(/Jabo/);
    });

    it.each(['poke', 'poke-file'])(
        "refuses --%s on RetroArch: BizHawk's script writes them",
        async name => {
            await expect(
                runDrive(['tas', 'm.bk2', 'rom.z64', '7500', `--${name}`, '1000:u8@0x801cab84=1']),
            ).rejects.toThrow(/--poke and --poke-file need --emulator bizhawk/);
        },
    );

    it.each([
        ['--press', '1000:Start'],
        ['--steps', 'Start'],
        ['--steps-file', 'x.steps'],
        ['--steps-at', '1000'],
        ['--quiet', '1000-1100'],
    ])(
        "refuses %s on RetroArch for a TAS: BizHawk's copy of the movie carries presses",
        async (name, value) => {
            await expect(
                runDrive(['tas', 'm.bk2', 'rom.z64', '7500', name, value]),
            ).rejects.toThrow(
                /--press, --steps, --steps-file, --steps-at and --quiet on a TAS need --emulator bizhawk/,
            );
        },
    );

    it('refuses --cpu on RetroArch, which would replay the movie unchanged', async () => {
        await expect(
            runDrive(['tas', 'm.bk2', 'rom.z64', '7500', '--cpu', 'interpreter']),
        ).rejects.toThrow(/--cpu needs --emulator bizhawk/);
    });

    it("prints a subcommand's usage for --help, and exits 0 without running it", async () => {
        const out: string[] = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = (chunk: string | Uint8Array) => out.push(String(chunk)) > 0;
        try {
            /* tas used to read --help as a flag missing its value and throw */
            expect(await runDrive(['tas', '--help'])).toBe(0);
            /* freeze used to signal pid NaN */
            expect(await runDrive(['freeze', '-h'])).toBe(0);
        } finally {
            process.stdout.write = original;
        }
        expect(out[0]).toMatch(/^usage: gameslate drive tas /);
        expect(out[1]).toMatch(/^usage: gameslate drive freeze /);
    });

    it('prints its usage for an unknown or incomplete command', async () => {
        const errors: string[] = [];
        const original = console.error;
        console.error = (line: string) => errors.push(line);
        try {
            expect(await runDrive(['jump'])).toBe(1);
            expect(await runDrive(['frame', '123'])).toBe(1);
            expect(await runDrive(['codes', '/snapshots'])).toBe(1);
            expect(await runDrive(['find', '/a', '/b'])).toBe(1);
        } finally {
            console.error = original;
        }
        expect(errors[0]).toMatch(/usage: gameslate drive/);
    });

    it('splits --flags from the arguments in order', () => {
        const { flags, rest } = splitFlags(['movie.bk2', '--port', '55361', 'rom.z64', '2500']);
        expect(Object.fromEntries(flags)).toEqual({ port: '55361' });
        expect(rest).toEqual(['movie.bk2', 'rom.z64', '2500']);
        expect(() => splitFlags(['--core'])).toThrow(/needs a value/);
    });
});

describe('drive find and codes, by the console that made the series', () => {
    const quiet = async (run: () => Promise<number>) => {
        const original = process.stdout.write.bind(process.stdout);
        const out: string[] = [];
        process.stdout.write = (chunk: string | Uint8Array) => {
            out.push(String(chunk));
            return true;
        };
        try {
            return { code: await run(), out: out.join('') };
        } finally {
            process.stdout.write = original;
        }
    };
    const series = (write: (dir: string, frame: number, value: number) => void) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-drive-series-'));
        [5, 9, 12].forEach((value, i) => write(dir, (i + 1) * 600, value));
        return dir;
    };

    it('searches a PlayStation series little-endian, with its own cheat lists', async () => {
        const dir = series((dir, frame, value) => {
            const ram = Buffer.alloc(32);
            ram.writeUInt32LE(value, 8);
            writeRamSnapshot(frameDir(dir, frame), ram, { platform: 'psx', byteOrder: 'little' });
        });
        try {
            const found = await quiet(() => runDrive(['find', dir, '--values', '5,9,12']));
            expect(found.code).toBe(0);
            expect(found.out).toContain('#1  0x80000008  u32/s32  5 → 9 → 12');
            const cheats = path.join(dir, 'cheats.txt');
            fs.writeFileSync(cheats, 'Count\n30000008 0063');
            const codes = await quiet(() => runDrive(['codes', dir, cheats]));
            expect(codes.out).toContain('u8 0x80000008 (writes 99): 5 → 9 → 12');
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it("refuses the N64's own flags on a PlayStation series, and takes --poked (a PS1 replay pokes)", async () => {
        const dir = series((dir, frame, value) => {
            const ram = Buffer.alloc(32);
            ram.writeUInt32LE(value, 8);
            writeRamSnapshot(frameDir(dir, frame), ram, { platform: 'psx', byteOrder: 'little' });
        });
        try {
            const found = await quiet(() =>
                runDrive(['find', dir, '--values', '5,9,12', '--poked', 'allow']),
            );
            expect(found.code).toBe(0);
            expect(found.out).toContain('0x80000008');
            const cheats = path.join(dir, 'cheats.txt');
            fs.writeFileSync(cheats, 'Count\n30000008 0063');
            await expect(runDrive(['codes', dir, cheats, '--rom', 'x.z64'])).rejects.toThrow(
                /--rom doesn't apply to codes on psx snapshots/,
            );
            await expect(
                runDrive(['codes', dir, cheats, '--flag-base', '0x80001000']),
            ).rejects.toThrow(/--flag-base doesn't apply to codes on psx snapshots/);
            await expect(
                runDrive(['find', dir, '--values', '5,9', '--at', '600,1200x']),
            ).rejects.toThrow(/"1200x" isn't a frame/);
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it("names a console drive can't search, instead of reading it as another's", async () => {
        const dir = series((dir, frame, value) => {
            const ram = Buffer.alloc(32);
            ram.writeUInt32LE(value, 8);
            writeRamSnapshot(frameDir(dir, frame), ram, { platform: 'gba', byteOrder: 'little' });
        });
        try {
            await expect(runDrive(['find', dir, '--values', '5,9,12'])).rejects.toThrow(
                "drive can't search snapshots of gba yet",
            );
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it("reads an N64 series' cheat lists as the N64's", async () => {
        const dir = series((dir, frame, value) => {
            fs.mkdirSync(frameDir(dir, frame));
            const ram = Buffer.alloc(32);
            ram.writeUInt32BE(value, 8);
            fs.writeFileSync(path.join(frameDir(dir, frame), 'rdram.bin'), ram);
        });
        try {
            const cheats = path.join(dir, 'cheats.txt');
            /* 30 is no N64 code type: read as the PlayStation's, it would be an 8-bit write */
            fs.writeFileSync(cheats, 'Count\n30000008 0063');
            await expect(runDrive(['codes', dir, cheats])).rejects.toThrow(/code type 30/);
            fs.writeFileSync(cheats, 'Count\n8000000B 0063');
            const codes = await quiet(() => runDrive(['codes', dir, cheats]));
            expect(codes.out).toContain('u8 0x8000000B (writes 99): 5 → 9 → 12');
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });
});

describe('platformOfGame', () => {
    const platform = (id: string, ext: string): Platform => {
        const self: Platform = {
            id,
            label: id,
            ownsBuildId: () => false,
            identify: args =>
                args[0]?.endsWith(ext)
                    ? ({ platform: self, buildId: id, path: args[0] } as ConsoleImage)
                    : null,
        };
        return self;
    };
    const platforms = [platform('n64', '.z64'), platform('psx', '.cue')];

    it('names the platform whose game the file is, by an absolute path', () => {
        expect(platformOfGame('discs/game.cue', platforms)).toBe('psx');
        expect(platformOfGame('game.z64', platforms)).toBe('n64');
        expect(platformOfGame('notes.txt', platforms)).toBeUndefined();
        const seen: string[] = [];
        platformOfGame('game.cue', [
            {
                id: 'x',
                label: 'x',
                ownsBuildId: () => false,
                identify: args => (seen.push(...args), null),
            },
        ]);
        expect(seen).toEqual([path.resolve('game.cue')]);
    });
});

describe('imagePinOf', () => {
    it("SETTINGS-49: gives a .v64 dump's build id and its big-endian sha1, as a manifest pins it", async () => {
        const rom = new Uint8Array(0x1040);
        new DataView(rom.buffer).setUint32(0, 0x80371240);
        rom.set([0x4e, 0x54, 0x53, 0x54, 2], 0x3b);
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pin-'));
        try {
            const v64 = path.join(dir, 'game.v64');
            fs.writeFileSync(
                v64,
                rom.map((_, i) => rom[i ^ 1] ?? 0),
            );
            expect(await imagePinOf(v64, PLATFORMS)).toEqual({
                id: 'NTST.2',
                sha1: createHash('sha1').update(rom).digest('hex'),
            });
            const notes = path.join(dir, 'notes.txt');
            fs.writeFileSync(notes, 'not a game');
            await expect(imagePinOf(notes, PLATFORMS)).rejects.toThrow(
                "notes.txt isn't a game image any console reads",
            );
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('tasOfGame', () => {
    const platform = (id: string, ext: string): Platform => {
        const self: Platform = {
            id,
            label: id,
            ownsBuildId: () => false,
            identify: args =>
                args[0]?.endsWith(ext)
                    ? ({ platform: self, buildId: id, path: args[0] } as ConsoleImage)
                    : null,
        };
        return self;
    };
    const tasOf = (id: string): DriveConsole =>
        ({ id, tas: () => Promise.resolve(id === 'psx' ? 2 : 1) }) as unknown as DriveConsole;

    it("replays a disc on the PS1's console, and a ROM, or a file not there, on the N64's", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tas-of-game-'));
        try {
            const cue = path.join(dir, 'game.cue');
            fs.writeFileSync(cue, '');
            const consoles = [tasOf('n64'), tasOf('psx')];
            const platforms = [platform('n64', '.z64'), platform('psx', '.cue')];
            const run = {
                moviePath: 'm.bk2',
                game: cue,
                frameList: '1',
                flags: new Map(),
                log: () => undefined,
            };
            expect(await tasOfGame(consoles, platforms, cue)(run)).toBe(2);
            expect(await tasOfGame(consoles, platforms, path.join(dir, 'rom.z64'))(run)).toBe(1);
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it("names a game it can't read by neither path nor file name", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tas-of-game-'));
        try {
            const cue = path.join(dir, 'My Game.cue');
            fs.writeFileSync(cue, '');
            const unreadable: Platform = {
                id: 'psx',
                label: 'psx',
                ownsBuildId: () => false,
                identify: () => {
                    const cause = Object.assign(new Error(`EACCES: open '${cue}'`), {
                        code: 'EACCES',
                        syscall: 'open',
                    });
                    throw new Error(`a disc couldn't be read: ${cause.message}`, { cause });
                },
            };
            expect(() => tasOfGame([tasOf('psx')], [unreadable], cue)).toThrow(
                /^the game couldn't be read \(EACCES\)$/,
            );
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });
});
