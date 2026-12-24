import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameMemory, GamePlugin } from '@gameslate/sdk/plugin';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { openPluginSession, type MemoryReader } from '../../memory.js';
import { osFor } from '../../os/current.js';
import { createPs3Platform, ps3GameFiles } from './ps3-platform.js';
import { FakeRpcs3, fakeParamSfo, fakePs3GameSfo } from './testing/ps3-fakes.js';

const DISC = '/home/user/games/Test Game';
const EBOOT = `${DISC}/PS3_GAME/USRDIR/EBOOT.BIN`;
const SFO = `${DISC}/PS3_GAME/PARAM.SFO`;

const SELF = Uint8Array.of(0x53, 0x43, 0x45, 0x00, 0x00, 0x00, 0x00, 0x02);
const HDD0 = '/home/user/.config/rpcs3/dev_hdd0';

/* the game's files, its executable included unless `files` names one */
const platformWith = (files: ReadonlyMap<string, Uint8Array>) => {
    const all = new Map([[EBOOT, SELF], ...files]);
    return createPs3Platform({
        readSfo: p => all.get(p) ?? null,
        readHead: (p, n) => all.get(p)?.slice(0, n) ?? null,
        hdd0: () => HDD0,
    });
};

describe('ps3GameFiles', () => {
    it.each([
        ['a disc game', ['rpcs3', '--no-gui', EBOOT], SFO],
        [
            'an installed game',
            ['rpcs3', '/home/user/.config/rpcs3/dev_hdd0/game/NPEB00001/USRDIR/EBOOT.BIN'],
            '/home/user/.config/rpcs3/dev_hdd0/game/NPEB00001/PARAM.SFO',
        ],
        ['an executable named in lower case', ['rpcs3', `${DISC}/PS3_GAME/usrdir/eboot.bin`], SFO],
    ])('finds the PARAM.SFO of %s', (_, args, sfo) => {
        expect(ps3GameFiles(args)?.sfo).toBe(sfo);
    });

    it.each([
        ['no executable', ['rpcs3', '--no-gui']],
        ['an EBOOT.BIN outside a USRDIR', ['rpcs3', '/home/user/EBOOT.BIN']],
        ['a file of another name in a USRDIR', ['rpcs3', `${DISC}/PS3_GAME/USRDIR/game.self`]],
    ])('finds none with %s', (_, args) => {
        expect(ps3GameFiles(args)).toBeNull();
    });
});

describe('the PlayStation 3 platform', () => {
    const platform = platformWith(new Map([[SFO, fakePs3GameSfo('TEST00001', '01.02')]]));

    it('SETTINGS-54: identifies the game by its PARAM.SFO, not by its executable', () => {
        const image = platform.identify(['rpcs3', '--no-gui', EBOOT]);
        expect(image?.buildId).toBe('TEST00001.01.02');
        expect(image?.title).toEqual({
            titleId: 'TEST00001',
            appVersion: '01.02',
            title: 'Test Game',
        });
        expect(image?.path).toBe(EBOOT);
    });

    it('takes a game folder without a PARAM.SFO for no game', () => {
        expect(platformWith(new Map()).identify(['rpcs3', EBOOT])).toBeNull();
    });

    it.each([
        ['a signed executable (SELF)', SELF, 'TEST00001.01.02'],
        ['a decrypted ELF', Uint8Array.of(0x7f, 0x45, 0x4c, 0x46, 2, 2), 'TEST00001.01.02'],
        ['another file named EBOOT.BIN', Uint8Array.of(0x80, 0x37, 0x12, 0x40), undefined],
        ['an executable too short to say', Uint8Array.of(0x53, 0x43), undefined],
    ])('takes %s for a game, or not', (_, eboot, buildId) => {
        const files = new Map([
            [SFO, fakePs3GameSfo()],
            [EBOOT, eboot],
        ]);
        expect(platformWith(files).identify(['rpcs3', EBOOT])?.buildId).toBe(buildId);
    });

    it('SETTINGS-54: refuses a game with an update installed in RPCS3, rather than read it as the disc', () => {
        const files = new Map([
            [SFO, fakePs3GameSfo()],
            [`${HDD0}/game/TEST00001/PARAM.SFO`, fakePs3GameSfo('TEST00001', '01.05')],
        ]);
        expect(() => platformWith(files).identify(['rpcs3', EBOOT])).toThrow(
            "TEST00001 has an update installed in RPCS3, which runs the update's executable",
        );
        /* another game's update is none of its business */
        const other = new Map([
            [SFO, fakePs3GameSfo()],
            [`${HDD0}/game/TEST00002/PARAM.SFO`, fakePs3GameSfo('TEST00002')],
        ]);
        expect(platformWith(other).identify(['rpcs3', EBOOT])?.buildId).toBe('TEST00001.01.02');
    });

    describe("with RPCS3's process: its own settings folder, as RPCS3 finds it", () => {
        const HEADLESS = '/home/user/.local/share/gameslate-dev/rpcs3-headless/config';
        const environ = (vars: string) => (pid: number) => {
            if (pid !== 4242) throw new Error(`asked for process ${pid}`);
            return vars;
        };
        const running = (
            files: ReadonlyMap<string, Uint8Array>,
            readEnviron: (pid: number) => string,
        ) =>
            createPs3Platform({
                readSfo: p => files.get(p) ?? null,
                readHead: (p, n) => (p === EBOOT ? SELF : files.get(p))?.slice(0, n) ?? null,
                hdd0: configDir => `${configDir}/dev_hdd0`,
                readEnviron,
            });
        const updateIn = (configDir: string) =>
            new Map([
                [SFO, fakePs3GameSfo()],
                [
                    `${configDir}/dev_hdd0/game/TEST00001/PARAM.SFO`,
                    fakePs3GameSfo('TEST00001', '01.05'),
                ],
            ]);

        it("SETTINGS-54: refuses a headless run's game with an update in the headless profile's dev_hdd0", () => {
            const platform = running(
                updateIn(`${HEADLESS}/rpcs3`),
                environ(`HOME=/home/user\0XDG_CONFIG_HOME=${HEADLESS}\0GAMESLATE_HEADLESS=1\0`),
            );
            expect(() => platform.identify(['rpcs3', EBOOT], 4242)).toThrow(
                'TEST00001 has an update installed in RPCS3',
            );
        });

        it("reads a headless run's game as the disc when only the player's RPCS3 has its update", () => {
            const platform = running(
                updateIn('/home/user/.config/rpcs3'),
                environ(`HOME=/home/user\0XDG_CONFIG_HOME=${HEADLESS}\0`),
            );
            expect(platform.identify(['rpcs3', EBOOT], 4242)?.buildId).toBe('TEST00001.01.02');
        });

        it("looks under the process's HOME when it has no XDG_CONFIG_HOME", () => {
            const platform = running(
                updateIn('/home/user/.config/rpcs3'),
                environ('HOME=/home/user\0'),
            );
            expect(() => platform.identify(['rpcs3', EBOOT], 4242)).toThrow(
                'TEST00001 has an update installed in RPCS3',
            );
        });

        it("says RPCS3's environment couldn't be read, rather than guess its settings folder", () => {
            const denied = Object.assign(new Error('EACCES: permission denied'), {
                code: 'EACCES',
            });
            const platform = running(updateIn(HEADLESS), () => {
                throw denied;
            });
            expect(() => platform.identify(['rpcs3', EBOOT], 4242)).toThrow(
                "RPCS3's environment couldn't be read, so where its updates are installed isn't known: EACCES",
            );
        });
    });

    it('reads a game installed on the virtual drive as itself', () => {
        const eboot = `${HDD0}/game/TEST00001/USRDIR/EBOOT.BIN`;
        const files = new Map([
            [eboot, SELF],
            [`${HDD0}/game/TEST00001/PARAM.SFO`, fakePs3GameSfo()],
        ]);
        expect(platformWith(files).identify(['rpcs3', eboot])?.buildId).toBe('TEST00001.01.02');
    });

    it.each([
        [
            'is not one',
            Uint8Array.of(1, 2, 3),
            /couldn't be read: not a valid PARAM.SFO: no \\0PSF header/,
        ],
        [
            'names no version',
            fakeParamSfo({ TITLE_ID: 'TEST00001', TITLE: 'x' }),
            /couldn't be read: not a valid PARAM.SFO: no APP_VER/,
        ],
    ])('says a PARAM.SFO that %s couldn’t be read', (_, sfo, message) => {
        expect(() => platformWith(new Map([[SFO, sfo]])).identify(['rpcs3', EBOOT])).toThrow(
            message,
        );
    });

    it('says a revision of a game a plugin knows is not verified, and stays quiet otherwise', () => {
        const image = platform.identify(['rpcs3', EBOOT]);
        expect(image?.unverifiedRevision(['TEST00001.01.00'])).toBe(
            'TEST00001 (buildId TEST00001.01.02 not in verified offset table)',
        );
        expect(image?.unverifiedRevision(['TEST00002.01.02', 'CZLE.2'])).toBeNull();
    });

    it("refuses a RAM anchor, naming the executable by its file's name alone: the header finds its memory", () => {
        const image = platform.identify(['rpcs3', EBOOT]);
        expect(() => image?.withRamAnchor({ romOffset: 0, ramAddress: 0x10000 })).toThrow(
            /^EBOOT\.BIN: a PS3 game's memory is found by its executable's header/,
        );
    });

    it('owns build ids of its form only', () => {
        expect(platform.ownsBuildId('BLES00932.01.00')).toBe(true);
        expect(platform.ownsBuildId('BLES00932')).toBe(false);
        expect(platform.ownsBuildId('BLES00932.1.0')).toBe(false);
    });
});

describe('the PlayStation 3 platform on the file system', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ps3-'));
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
    const onDisk = () => createPs3Platform({ hdd0: () => path.join(dir, 'dev_hdd0') });
    /* a game folder under `name`, with an executable; its EBOOT.BIN path */
    const gameFolder = (name: string): string => {
        const usrdir = path.join(dir, name, 'PS3_GAME', 'USRDIR');
        fs.mkdirSync(usrdir, { recursive: true });
        fs.writeFileSync(path.join(usrdir, 'EBOOT.BIN'), SELF);
        return path.join(usrdir, 'EBOOT.BIN');
    };
    const sfoOf = (name: string) => path.join(dir, name, 'PS3_GAME', 'PARAM.SFO');

    it("reads each RPCS3's own dev_hdd0: the player's, then a headless run's, in one daemon", () => {
        const eboot = gameFolder('updated');
        fs.writeFileSync(sfoOf('updated'), fakePs3GameSfo());
        const player = path.join(dir, 'player-config');
        const headless = path.join(dir, 'headless-config');
        const installed = path.join(headless, 'rpcs3', 'dev_hdd0', 'game', 'TEST00001');
        fs.mkdirSync(installed, { recursive: true });
        fs.writeFileSync(path.join(installed, 'PARAM.SFO'), fakePs3GameSfo('TEST00001', '01.05'));
        const platform = createPs3Platform({
            readEnviron: pid => `XDG_CONFIG_HOME=${pid === 1 ? player : headless}\0`,
        });
        expect(platform.identify(['rpcs3', eboot], 1)?.buildId).toBe('TEST00001.01.02');
        expect(() => platform.identify(['rpcs3', eboot], 2)).toThrow(
            'TEST00001 has an update installed in RPCS3',
        );
    });

    it('reads the PARAM.SFO beside USRDIR, and none where there is none', () => {
        const eboot = gameFolder('game');
        expect(onDisk().identify(['rpcs3', eboot])).toBeNull();
        fs.writeFileSync(sfoOf('game'), fakePs3GameSfo());
        expect(onDisk().identify(['rpcs3', eboot])?.buildId).toBe('TEST00001.01.02');
    });

    it('takes a folder named PARAM.SFO, or a game folder that is a file, for no game', () => {
        fs.mkdirSync(sfoOf('folder'), { recursive: true });
        expect(onDisk().identify(['rpcs3', gameFolder('folder')])).toBeNull();
        fs.writeFileSync(path.join(dir, 'a-file'), 'x');
        const through = path.join(dir, 'a-file', 'PS3_GAME', 'USRDIR', 'EBOOT.BIN');
        expect(onDisk().identify(['rpcs3', through])).toBeNull();
    });

    it("doesn't wait on a PARAM.SFO that is a pipe", () => {
        const eboot = gameFolder('pipe');
        execFileSync('mkfifo', [sfoOf('pipe')]);
        expect(onDisk().identify(['rpcs3', eboot])).toBeNull();
    });

    it('refuses a PARAM.SFO too big to be one', () => {
        const eboot = gameFolder('big');
        fs.writeFileSync(sfoOf('big'), new Uint8Array(70_000));
        expect(() => onDisk().identify(['rpcs3', eboot])).toThrow(
            /couldn't be read: PARAM.SFO is more than 65536 bytes/,
        );
    });

    it.skipIf(process.getuid?.() === 0)("says a PARAM.SFO it may not read couldn't be read", () => {
        const eboot = gameFolder('locked');
        fs.writeFileSync(sfoOf('locked'), fakePs3GameSfo());
        fs.chmodSync(sfoOf('locked'), 0o000);
        expect(() => onDisk().identify(['rpcs3', eboot])).toThrow(/couldn't be read: EACCES/);
    });
});

describe('openPluginSession for a PlayStation 3 game', () => {
    it('reads the guest through the reader, and has it read the mappings again when asked', () => {
        const fake = new FakeRpcs3();
        const refreshMappings = vi.fn(() => fake.refreshMappings());
        const reader: MemoryReader = {
            pid: process.pid,
            exePath: '/tmp/.mount_rpcs3/usr/bin/rpcs3',
            buildId: null,
            isPie: true,
            moduleBase: 0n,
            symbols: new Map(),
            refreshMappings,
            isValidRange: () => false,
            resolveSymbol: () => null,
            read: (a, n) => {
                const bytes = fake.read(a, n);
                return bytes ? Buffer.from(bytes) : null;
            },
            findModule: () => null,
            imageRegions: () => [],
            readableRegions: () => {
                throw new Error("a PS3's guest is found in shared memory");
            },
            sharedReadableRegions: () => fake.regions(),
            running: () => true,
            close: () => {},
        };
        const captured: { memory?: GameMemory } = {};
        const plugin: GamePlugin = {
            gameId: 'g',
            stateSchemaVersion: 1,
            capabilities: [],
            supportedBuildIds: new Map([['TEST00001.01.02', { region: 'eu' }]]),
            executableHints: [],
            createSession: m => {
                captured.memory = m;
                return { poll: () => null, close: () => {} };
            },
        };
        const image = platformWith(new Map([[SFO, fakePs3GameSfo()]])).identify(['rpcs3', EBOOT]);
        if (!image) throw new Error('not identified');
        expect(openPluginSession(plugin, reader, image, osFor('linux'))).not.toBeNull();
        expect(refreshMappings).toHaveBeenCalledTimes(1);
        const attached = captured.memory;
        expect(attached?.read(0x10010n, 4)?.data).toEqual(Buffer.of(0, 2, 0, 0x15));
        fake.allocate(0x3000_0000n, Uint8Array.of(9));
        attached?.refreshMappings();
        expect(refreshMappings).toHaveBeenCalledTimes(2);
        expect(attached?.read(0x3000_0000n, 1)?.data).toEqual(Buffer.of(9));
    });
});
