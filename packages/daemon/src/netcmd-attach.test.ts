import type { GameState } from '@gameslate/sdk';
import {
    GdbBackoffError,
    NetcmdGameGoneError,
    NetcmdUnansweredError,
    type ConsoleImage,
    type NetcmdMemory,
    type OpenTry,
    type Platform,
} from '@gameslate/sources';
import net from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from './build-pins.js';
import { directAttachOn } from './cli-commands.js';
import { ImageHashes } from './image-hashes.js';
import {
    DUCKSTATION,
    LOOK_INTERVAL_MS,
    NetcmdAttach,
    netcmdSettings,
    RETROARCH,
    type LinkedEmulator,
} from './netcmd-attach.js';
import {
    exposedPortWarning,
    linuxPortExposure,
    windowsNetstatPath,
    windowsPortExposure,
} from './netcmd-exposure.js';

const BUILD = 'SLUS-00001.0badf00d';
const DISC = '/home/user/Games/PSX/game.cue';
const state = (locationId: string) => ({ locationId }) as GameState;

/* RetroArch's RAM as the attach loop sees it: what each sample gives, in turn */
function memoryGiving(
    samples: Array<GameState | Error | null>,
): NetcmdMemory & { closed: boolean } {
    const memory = {
        closed: false,
        buildId: BUILD,
        commandLine: [],
        moduleBase: 0n,
        byteOrder: 'little' as const,
        read: () => null,
        isValidRange: () => true,
        resolveSymbol: () => null,
        refreshMappings: () => {},
        sample: (poll: () => GameState | null): Promise<GameState | null> => {
            const next = samples.shift();
            if (next instanceof Error) return Promise.reject(next);
            poll();
            return Promise.resolve(next ?? null);
        },
        close: () => {
            memory.closed = true;
        },
    };
    return memory;
}

/* a platform that finds the named disc and attaches as `attach` says, through RetroArch's
 * network commands or DuckStation's GDB server */
function platformFor(
    attach: (open: OpenTry) => Promise<NetcmdMemory | null>,
    buildId = BUILD,
    over: 'netcmd' | 'gdb' = 'netcmd',
): Platform {
    const platform: Platform = {
        id: 'test',
        label: 'Test console',
        identify: args => (args[0] === DISC ? image : null),
        ownsBuildId: () => true,
    };
    const image: ConsoleImage = {
        platform,
        buildId,
        path: DISC,
        sha1: () => Promise.resolve('0'),
        withRamAnchor: () => image,
        unverifiedRevision: () => `SLUS-00001 (buildId ${buildId} not in verified offset table)`,
        attach: () => null,
        ...(over === 'netcmd' ? { attachOverNetcmd: attach } : { attachOverGdb: attach }),
    };
    return platform;
}

const plugin: PinnedSource = {
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: new Map([[BUILD, { region: 'US' }]]),
    executableHints: [],
    createSession: () => ({ poll: () => null, close: () => {} }),
    pins: new Map([[BUILD, { kind: 'unsaid' }]]),
};

function fakeDaemon() {
    return {
        bridge: false,
        hasIpcBridge: vi.fn(function (this: { bridge: boolean }) {
            return this.bridge;
        }),
        hasUnintroducedWrapper: vi.fn(() => false),
        reportUnsupported: vi.fn(),
        ingestGameState: vi.fn(),
        ingestGameStopped: vi.fn(),
    };
}

function attachWith(
    platform: Platform,
    opts: {
        exposure?: 'network' | 'loopback' | 'unbound';
        clock?: 'default';
        emulator?: LinkedEmulator;
        /** the emulator's own link on this port, not a faked open */
        port?: number;
    } = {},
) {
    const daemon = fakeDaemon();
    let clock = 0;
    const log = vi.fn();
    const exposure = vi.fn(() => Promise.resolve(opts.exposure ?? 'loopback'));
    const emulator = opts.emulator ?? RETROARCH;
    const attach = new NetcmdAttach(daemon, [plugin], {
        settings: { disc: DISC, emulator, port: opts.port ?? emulator.defaultPort },
        hashes: new ImageHashes({ file: null, log: () => {} }),
        log,
        ...(opts.clock === 'default' ? {} : { now: () => clock }),
        ...(opts.port === undefined
            ? { open: () => Promise.reject(new Error('not used: the platform is faked')) }
            : {}),
        platforms: [platform],
        exposure,
    });
    const tick = async () => {
        clock += 2000;
        await attach.tick();
    };
    return { daemon, attach, tick, log, exposure };
}

describe('settings', () => {
    it('NETCMD-11: nothing is read without a disc named; the port is 55355 unless given', () => {
        expect(netcmdSettings({})).toBeNull();
        expect(netcmdSettings({ GAMESLATE_NETCMD_DISC: '' })).toBeNull();
        expect(netcmdSettings({ GAMESLATE_NETCMD_PORT: '55400' })).toBeNull();
        expect(netcmdSettings({ GAMESLATE_NETCMD_DISC: DISC })).toEqual({
            disc: DISC,
            emulator: RETROARCH,
            port: 55355,
        });
        expect(
            netcmdSettings({ GAMESLATE_NETCMD_DISC: DISC, GAMESLATE_NETCMD_PORT: '55400' }),
        ).toEqual({ disc: DISC, emulator: RETROARCH, port: 55400 });
        for (const bad of ['0', '70000', 'abc', '1.5']) {
            expect(() =>
                netcmdSettings({ GAMESLATE_NETCMD_DISC: DISC, GAMESLATE_NETCMD_PORT: bad }),
            ).toThrow(`GAMESLATE_NETCMD_PORT=${bad} isn't a port`);
        }
    });

    it('DUCK-09: GAMESLATE_NETCMD_EMULATOR picks DuckStation, on 2345 unless a port is given', () => {
        const env = { GAMESLATE_NETCMD_DISC: DISC };
        expect(netcmdSettings({ ...env, GAMESLATE_NETCMD_EMULATOR: 'duckstation' })).toEqual({
            disc: DISC,
            emulator: DUCKSTATION,
            port: 2345,
        });
        expect(
            netcmdSettings({
                ...env,
                GAMESLATE_NETCMD_EMULATOR: 'duckstation',
                GAMESLATE_NETCMD_PORT: '2400',
            }),
        ).toEqual({ disc: DISC, emulator: DUCKSTATION, port: 2400 });
        expect(netcmdSettings({ ...env, GAMESLATE_NETCMD_EMULATOR: 'retroarch' })?.emulator).toBe(
            RETROARCH,
        );
        expect(netcmdSettings({ ...env, GAMESLATE_NETCMD_EMULATOR: '' })?.emulator).toBe(RETROARCH);
        for (const bad of ['pcsx2', 'DuckStation', 'toString', '__proto__']) {
            expect(() => netcmdSettings({ ...env, GAMESLATE_NETCMD_EMULATOR: bad })).toThrow(
                `GAMESLATE_NETCMD_EMULATOR=${bad} isn't one GameSlate reads`,
            );
        }
    });

    it('NETCMD-16: /proc is scanned only on Linux, and not when switched off', () => {
        expect(directAttachOn({}, 'linux')).toBe(true);
        expect(directAttachOn({}, 'win32')).toBe(false);
        expect(directAttachOn({}, 'darwin')).toBe(false);
        expect(directAttachOn({ GAMESLATE_DIRECT_ATTACH: '0' }, 'linux')).toBe(false);
    });
});

describe('the attach loop', () => {
    it("NETCMD-13: streams the plugin's state when RetroArch holds the disc's game", async () => {
        const memory = memoryGiving([state('a'), state('b')]);
        const { daemon, tick, log } = attachWith(platformFor(() => Promise.resolve(memory)));
        await tick();
        await tick();
        await tick();
        const ingested: unknown[][] = daemon.ingestGameState.mock.calls;
        expect(ingested.map(c => [c[0], c[1], c[3]])).toEqual([
            ['g', 2, state('a')],
            ['g', 2, state('b')],
        ]);
        expect(log).toHaveBeenCalledWith("Reading g through RetroArch's network commands");
    });

    it('NETCMD-12: an unverified revision is said to the player', async () => {
        const { daemon, tick } = attachWith(
            platformFor(() => Promise.resolve(null), 'SLUS-00001.12345678'),
        );
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenCalledWith(
            'SLUS-00001 (buildId SLUS-00001.12345678 not in verified offset table)',
        );
    });

    it('NETCMD-12: a disc whose sha1 is not the pinned one is refused', async () => {
        const pinned: PinnedSource = {
            ...plugin,
            pins: new Map([[BUILD, { kind: 'image', sha1: 'f'.repeat(40) }]]),
        };
        const daemon = fakeDaemon();
        const attachOverNetcmd = vi.fn(() => Promise.resolve(memoryGiving([])));
        const attach = new NetcmdAttach(daemon, [pinned], {
            settings: { disc: DISC, emulator: RETROARCH, port: 55355 },
            hashes: new ImageHashes({ file: null, log: () => {} }),
            log: () => {},
            platforms: [platformFor(attachOverNetcmd)],
            exposure: () => Promise.resolve('loopback'),
        });
        await attach.tick();
        expect(attachOverNetcmd).not.toHaveBeenCalled();
    });

    it('NETCMD-09: a core that gives no RAM is said, naming the game', async () => {
        const { daemon, tick } = attachWith(
            platformFor(() =>
                Promise.reject(new Error("RetroArch's core gives GameSlate no Test console RAM")),
            ),
        );
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenCalledWith(
            "g: RetroArch's core gives GameSlate no Test console RAM",
        );
    });

    it('RetroArch not answering, or not holding the game, is said nowhere', async () => {
        const unanswered = attachWith(
            platformFor(() => Promise.reject(new NetcmdUnansweredError('no reply'))),
        );
        await unanswered.tick();
        const other = attachWith(platformFor(() => Promise.resolve(null)));
        await other.tick();
        expect(unanswered.daemon.reportUnsupported).not.toHaveBeenCalled();
        expect(other.daemon.reportUnsupported).not.toHaveBeenCalled();
    });

    it('NETCMD-14: RetroArch that stops answering stops the game after three failed samples', async () => {
        const lost = () => new NetcmdUnansweredError('RetroArch answered 0 of 3 reads');
        const memory = memoryGiving([state('a'), lost(), lost(), lost()]);
        const { daemon, tick } = attachWith(platformFor(() => Promise.resolve(memory)));
        for (let i = 0; i < 4; i++) await tick();
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        await tick();
        expect(daemon.ingestGameStopped).toHaveBeenCalledWith('g');
        expect(memory.closed).toBe(true);
    });

    it('NETCMD-14: RAM no longer holding the game stops it at once, and the loop looks again', async () => {
        const first = memoryGiving([state('a'), new NetcmdGameGoneError('gone')]);
        const attachOverNetcmd = vi
            .fn<() => Promise<NetcmdMemory | null>>()
            .mockResolvedValueOnce(first)
            .mockResolvedValue(null);
        const { daemon, tick } = attachWith(platformFor(attachOverNetcmd));
        await tick();
        await tick();
        await tick();
        expect(daemon.ingestGameStopped).toHaveBeenCalledWith('g');
        await tick();
        expect(attachOverNetcmd).toHaveBeenCalledTimes(2);
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): kept by Date.now, the look
     * interval ran out between two ticks a moment apart. Here the wall clock moves 10 s a
     * reading and the monotonic one a millisecond. */
    it('keeps its look interval on a clock the wall clock stepping does not move', async () => {
        const attachOverNetcmd = vi.fn(() => Promise.resolve(null));
        const { attach } = attachWith(platformFor(attachOverNetcmd), { clock: 'default' });
        let wall = Date.now();
        let monotonic = 0;
        const steps = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        const ticks = vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        try {
            await attach.tick();
            await attach.tick();
            expect(attachOverNetcmd).toHaveBeenCalledTimes(1);
            monotonic += LOOK_INTERVAL_MS;
            await attach.tick();
            expect(attachOverNetcmd).toHaveBeenCalledTimes(2);
        } finally {
            steps.mockRestore();
            ticks.mockRestore();
        }
    });

    it('NETCMD-15: stays off while a launch wrapper is connected', async () => {
        const attachOverNetcmd = vi.fn(() => Promise.resolve(memoryGiving([])));
        const { daemon, tick } = attachWith(platformFor(attachOverNetcmd));
        daemon.bridge = true;
        await tick();
        expect(attachOverNetcmd).not.toHaveBeenCalled();
    });

    it('NETCMD-15: a wrapper connecting mid-stream takes over without the game reported stopped', async () => {
        const memory = memoryGiving([state('a'), state('b')]);
        const { daemon, attach, tick } = attachWith(platformFor(() => Promise.resolve(memory)));
        await tick();
        await tick();
        attach.wrapperConnected();
        daemon.bridge = true;
        await tick();
        expect(memory.closed).toBe(true);
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(1);
    });

    it('a sample that ends after the stream stopped is dropped', async () => {
        let release: (s: GameState) => void = () => {};
        const memory = memoryGiving([]);
        memory.sample = () => new Promise(resolve => (release = resolve));
        const { daemon, attach, tick } = attachWith(platformFor(() => Promise.resolve(memory)));
        await tick();
        const sampling = tick();
        attach.wrapperConnected();
        release(state('late'));
        await sampling;
        expect(daemon.ingestGameState).not.toHaveBeenCalled();
    });

    it("NETCMD-18: warns when RetroArch's port listens on the network", async () => {
        const memory = memoryGiving([]);
        const { tick, log } = attachWith(
            platformFor(() => Promise.resolve(memory)),
            {
                exposure: 'network',
            },
        );
        await tick();
        expect(log).toHaveBeenCalledWith(`[WARN] ${exposedPortWarning('retroarch', 55355)}`);
        const quiet = attachWith(platformFor(() => Promise.resolve(memoryGiving([]))));
        await quiet.tick();
        expect(quiet.log.mock.calls.flat().join('\n')).not.toContain('[WARN]');
    });
});

describe('DuckStation', () => {
    it('DUCK-10: reads through the GDB server, its messages naming DuckStation', async () => {
        const memory = memoryGiving([state('a'), new Error('a reply nothing asked for')]);
        const attachOverGdb = vi.fn(() => Promise.resolve(memory));
        const { daemon, tick, log } = attachWith(platformFor(attachOverGdb, BUILD, 'gdb'), {
            emulator: DUCKSTATION,
        });
        await tick();
        await tick();
        await tick();
        expect(attachOverGdb).toHaveBeenCalledTimes(1);
        const ingested: unknown[][] = daemon.ingestGameState.mock.calls;
        expect(ingested.map(c => c[3])).toEqual([state('a')]);
        const lines = log.mock.calls.flat().join('\n');
        expect(lines).toContain("Reading g through DuckStation's GDB server");
        expect(lines).toContain(
            "Reading g through DuckStation's GDB server failed: a reply nothing asked for",
        );
        expect(lines).not.toContain('RetroArch');
    });

    it('DUCK-06: a wait after a dropped connection is said, with its reason', async () => {
        const wait = new GdbBackoffError("DuckStation sent what GameSlate didn't ask for (x)");
        const { daemon, tick } = attachWith(
            platformFor(() => Promise.reject(wait), BUILD, 'gdb'),
            { emulator: DUCKSTATION },
        );
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenCalledWith(wait.message);
    });

    it("DUCK-10: a console DuckStation doesn't read is said so, never sent to RetroArch", async () => {
        const attachOverNetcmd = vi.fn(() => Promise.resolve(memoryGiving([])));
        const { daemon, tick } = attachWith(platformFor(attachOverNetcmd), {
            emulator: DUCKSTATION,
        });
        await tick();
        expect(attachOverNetcmd).not.toHaveBeenCalled();
        expect(daemon.reportUnsupported).toHaveBeenCalledWith(
            "Test console games aren't read through DuckStation's GDB server",
        );
    });

    it('DUCK-06: one connection serves every tick, and closing the reader ends it', async () => {
        const sockets = new Set<net.Socket>();
        let connections = 0;
        const server = net.createServer(socket => {
            connections++;
            sockets.add(socket);
            /* read what comes (`c`), so the client's end is seen */
            socket.resume();
            socket.on('close', () => sockets.delete(socket));
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('no port');
        try {
            const opened: Array<() => Promise<unknown>> = [];
            const attachOverGdb = vi.fn(async (open: OpenTry) => {
                opened.push(open);
                await open();
                return memoryGiving([state('a'), state('b')]);
            });
            const { attach, tick } = attachWith(platformFor(attachOverGdb, BUILD, 'gdb'), {
                emulator: DUCKSTATION,
                port: address.port,
            });
            await tick();
            await tick();
            const [open] = opened;
            if (!open) throw new Error('never attached');
            await open();
            expect(connections).toBe(1);
            attach.close();
            for (let i = 0; i < 400 && sockets.size > 0; i++) {
                await new Promise(r => setTimeout(r, 5));
            }
            expect(sockets.size).toBe(0);
        } finally {
            for (const s of sockets) s.destroy();
            await new Promise<void>(r => server.close(() => r()));
        }
    });

    it("DUCK-11: checks DuckStation's port over TCP, and warns when it listens beyond the PC", async () => {
        const { tick, log, exposure } = attachWith(
            platformFor(() => Promise.resolve(memoryGiving([])), BUILD, 'gdb'),
            { emulator: DUCKSTATION, exposure: 'network' },
        );
        await tick();
        expect(exposure).toHaveBeenCalledWith(2345, 'tcp');
        expect(log).toHaveBeenCalledWith(`[WARN] ${exposedPortWarning('duckstation', 2345)}`);
        expect(exposedPortWarning('duckstation', 2345)).toContain(
            "DuckStation's GDB server (TCP 2345)",
        );
    });
});

describe('where the port listens', () => {
    it('NETCMD-18: reads /proc/net/udp: every interface, loopback only, or not bound', () => {
        const table = (local: string) =>
            `  sl  local_address rem_address   st\n   1: ${local} 00000000:0000 07\n`;
        expect(linuxPortExposure([table('00000000:D83B')], 55355, 'udp')).toBe('network');
        expect(linuxPortExposure([table('0100007F:D83B')], 55355, 'udp')).toBe('loopback');
        expect(linuxPortExposure([table('0100007F:D83C')], 55355, 'udp')).toBe('unbound');
        expect(
            linuxPortExposure(
                [table('0100007F:D83B'), table('00000000000000000000000000000000:D83B')],
                55355,
                'udp',
            ),
        ).toBe('network');
    });

    it("NETCMD-18: reads Windows' netstat the same way", () => {
        const netstat = (local: string) =>
            `\r\nActive Connections\r\n\r\n  Proto  Local Address  Foreign Address  State  PID\r\n  UDP    ${local}  *:*  4321\r\n`;
        expect(windowsPortExposure(netstat('0.0.0.0:55355'), 55355, 'udp')).toBe('network');
        expect(windowsPortExposure(netstat('127.0.0.1:55355'), 55355, 'udp')).toBe('loopback');
        expect(windowsPortExposure(netstat('0.0.0.0:55356'), 55355, 'udp')).toBe('unbound');
        expect(windowsPortExposure(netstat('[::]:55355'), 55355, 'udp')).toBe('network');
    });

    it('DUCK-11: reads listening TCP sockets only, on Linux and Windows', () => {
        const tcp = (local: string, state: string) =>
            `  sl  local_address rem_address   st\n   0: ${local} 00000000:0000 ${state}\n`;
        expect(linuxPortExposure([tcp('0100007F:0929', '0A')], 2345, 'tcp')).toBe('loopback');
        expect(linuxPortExposure([tcp('00000000:0929', '0A')], 2345, 'tcp')).toBe('network');
        /* a connection from GameSlate's own end isn't a listener */
        expect(linuxPortExposure([tcp('00000000:0929', '01')], 2345, 'tcp')).toBe('unbound');
        const netstat = (line: string) =>
            `\r\n  Proto  Local Address  Foreign Address  State  PID\r\n  ${line}\r\n`;
        expect(
            windowsPortExposure(
                netstat('TCP 127.0.0.1:2345 0.0.0.0:0 LISTENING 19168'),
                2345,
                'tcp',
            ),
        ).toBe('loopback');
        expect(
            windowsPortExposure(netstat('TCP 0.0.0.0:2345 0.0.0.0:0 LISTENING 19168'), 2345, 'tcp'),
        ).toBe('network');
        expect(
            windowsPortExposure(
                netstat('TCP 0.0.0.0:2345 127.0.0.1:59012 ESTABLISHED 19168'),
                2345,
                'tcp',
            ),
        ).toBe('unbound');
        /* the state word is Windows' language's: a listener is told by having no peer */
        expect(
            windowsPortExposure(netstat('TCP 0.0.0.0:2345 0.0.0.0:0 ABHÖREN 19168'), 2345, 'tcp'),
        ).toBe('network');
        expect(
            windowsPortExposure(netstat('TCP [::]:2345 [::]:0 LISTENING 19168'), 2345, 'tcp'),
        ).toBe('network');
        /* a UDP socket on the same number isn't DuckStation's */
        expect(windowsPortExposure(netstat('UDP 0.0.0.0:2345 *:* 4321'), 2345, 'tcp')).toBe(
            'unbound',
        );
    });

    it("DUCK-11: runs Windows' own netstat by its full path, never a bare name", () => {
        expect(windowsNetstatPath({ SystemRoot: 'C:\\WINDOWS' })).toBe(
            'C:\\WINDOWS\\System32\\netstat.exe',
        );
        expect(() => windowsNetstatPath({})).toThrow('SystemRoot is not set');
    });
});
