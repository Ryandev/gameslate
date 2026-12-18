import type { GameState } from '@gameslate/sdk';
import {
    NetcmdGameGoneError,
    NetcmdUnansweredError,
    type ConsoleImage,
    type NetcmdMemory,
    type Platform,
} from '@gameslate/sources';
import { describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from './build-pins.js';
import { directAttachOn } from './cli-commands.js';
import { ImageHashes } from './image-hashes.js';
import { LOOK_INTERVAL_MS, NetcmdAttach, netcmdSettings } from './netcmd-attach.js';
import {
    exposedPortWarning,
    linuxPortExposure,
    WINDOWS_NETSTAT_TABLES,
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

/* a platform that finds the named disc and attaches as `attach` says */
function platformFor(attach: () => Promise<NetcmdMemory | null>, buildId = BUILD): Platform {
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
        attachOverNetcmd: attach,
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
        ahead?: () => boolean;
    } = {},
) {
    const daemon = fakeDaemon();
    let clock = 0;
    const log = vi.fn();
    const attach = new NetcmdAttach(daemon, [plugin], {
        settings: { disc: DISC, port: 55355 },
        hashes: new ImageHashes({ file: null, log: () => {} }),
        log,
        ...(opts.clock === 'default' ? {} : { now: () => clock }),
        open: () => Promise.reject(new Error('not used: the platform is faked')),
        platforms: [platform],
        exposure: () => Promise.resolve(opts.exposure ?? 'loopback'),
        ...(opts.ahead ? { readerAhead: opts.ahead } : {}),
    });
    const tick = async () => {
        clock += 2000;
        await attach.tick();
    };
    return { daemon, attach, tick, log };
}

describe('settings', () => {
    it('NETCMD-11: nothing is read without a disc named; the port is 55355 unless given', () => {
        expect(netcmdSettings({})).toBeNull();
        expect(netcmdSettings({ GAMESLATE_NETCMD_DISC: '' })).toBeNull();
        expect(netcmdSettings({ GAMESLATE_NETCMD_PORT: '55400' })).toBeNull();
        expect(netcmdSettings({ GAMESLATE_NETCMD_DISC: DISC })).toEqual({
            disc: DISC,
            port: 55355,
        });
        expect(
            netcmdSettings({ GAMESLATE_NETCMD_DISC: DISC, GAMESLATE_NETCMD_PORT: '55400' }),
        ).toEqual({ disc: DISC, port: 55400 });
        for (const bad of ['0', '70000', 'abc', '1.5']) {
            expect(() =>
                netcmdSettings({ GAMESLATE_NETCMD_DISC: DISC, GAMESLATE_NETCMD_PORT: bad }),
            ).toThrow(`GAMESLATE_NETCMD_PORT=${bad} isn't a port`);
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
            settings: { disc: DISC, port: 55355 },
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
        expect(log).toHaveBeenCalledWith(`[WARN] ${exposedPortWarning(55355)}`);
        const quiet = attachWith(platformFor(() => Promise.resolve(memoryGiving([]))));
        await quiet.tick();
        expect(quiet.log.mock.calls.flat().join('\n')).not.toContain('[WARN]');
    });
});

describe('a reader ahead of it (WINMEM-08)', () => {
    it('hands its game over to the process reader with no stop on the screens, and reads again once that stops', async () => {
        const first = memoryGiving([state('a'), state('b')]);
        const attachOverNetcmd = vi
            .fn<() => Promise<NetcmdMemory | null>>()
            .mockResolvedValueOnce(first)
            .mockResolvedValue(null);
        let ahead = false;
        const { daemon, tick } = attachWith(platformFor(attachOverNetcmd), {
            ahead: () => ahead,
        });
        await tick();
        await tick();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(1);
        ahead = true;
        await tick();
        expect(first.closed).toBe(true);
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        await tick();
        expect(attachOverNetcmd).toHaveBeenCalledTimes(1);
        /* the process reader stopped (the emulator exited, or it couldn't read on) */
        ahead = false;
        await tick();
        expect(attachOverNetcmd).toHaveBeenCalledTimes(2);
    });
});

describe('a reader ahead of it, over its notice (WINMEM-08)', () => {
    it('clears what it said when it stands down', async () => {
        const attachOverNetcmd = vi.fn(() => Promise.reject(new Error('the core gives no RAM')));
        let ahead = false;
        const { daemon, tick } = attachWith(platformFor(attachOverNetcmd), {
            ahead: () => ahead,
        });
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith('g: the core gives no RAM');
        ahead = true;
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(null);
    });
});

describe('where the port listens', () => {
    it('NETCMD-18: reads /proc/net/udp: every interface, loopback only, or not bound', () => {
        const table = (local: string) =>
            `  sl  local_address rem_address   st\n   1: ${local} 00000000:0000 07\n`;
        expect(linuxPortExposure([table('00000000:D83B')], 55355)).toBe('network');
        expect(linuxPortExposure([table('0100007F:D83B')], 55355)).toBe('loopback');
        expect(linuxPortExposure([table('0100007F:D83C')], 55355)).toBe('unbound');
        expect(
            linuxPortExposure(
                [table('0100007F:D83B'), table('00000000000000000000000000000000:D83B')],
                55355,
            ),
        ).toBe('network');
    });

    it("NETCMD-18: reads Windows' netstat the same way", () => {
        const netstat = (local: string) =>
            `\r\nActive Connections\r\n\r\n  Proto  Local Address  Foreign Address  State  PID\r\n  UDP    ${local}  *:*  4321\r\n`;
        expect(windowsPortExposure(netstat('0.0.0.0:55355'), 55355)).toBe('network');
        expect(windowsPortExposure(netstat('127.0.0.1:55355'), 55355)).toBe('loopback');
        expect(windowsPortExposure(netstat('0.0.0.0:55356'), 55355)).toBe('unbound');
        expect(windowsPortExposure(netstat('[::]:55355'), 55355)).toBe('network');
    });

    it("NETCMD-18: runs Windows' own netstat by its full path, for IPv4 and IPv6 both", () => {
        /* a bare name is looked for in the working folder (the unpacked zip) before System32 */
        expect(windowsNetstatPath({ SystemRoot: 'C:\\WINDOWS' })).toBe(
            'C:\\WINDOWS\\System32\\netstat.exe',
        );
        expect(() => windowsNetstatPath({})).toThrow('SystemRoot is not set');
        expect(WINDOWS_NETSTAT_TABLES).toEqual(['UDP', 'UDPv6']);
    });
});
