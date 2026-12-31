import type { GameState } from '@mabelguide/sdk';
import {
    NetcmdGameGoneError,
    NetcmdUnansweredError,
    type ConsoleImage,
    type NetcmdMemory,
    type OpenTry,
    osFor,
    type Platform,
} from '@mabelguide/sources';
import { describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import { daemonLoop } from '../loop-watch.js';
import { allowingDesk } from '../testing/consent.js';
import type { EmulatorDesk } from './emulator-question.js';
import { switchedOffSource } from '../testing/switched-off-source.js';
import type { PinnedSource } from '../config/build-pins.js';
import { directAttachOn } from '../cli/commands.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';
import { LOOK_INTERVAL_MS, NetcmdAttach, netcmdSettings } from './netcmd-attach.js';
import { exposedPortWarning } from './netcmd-exposure.js';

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
    pluginId: 'p',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: new Map([[BUILD, { region: 'US' }]]),
    executableHints: [],
    createSession: () => ({ poll: () => null, close: () => {} }),
    pins: new Map([[BUILD, { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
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
        readingNow: { begin: vi.fn(), end: vi.fn() },
    };
}

function attachWith(
    platform: Platform,
    opts: {
        exposure?: 'network' | 'loopback' | 'unbound';
        clock?: 'default';
        /** whether RetroArch answers VERSION; unset: the platform is faked and nothing is asked */
        answers?: () => boolean;
        source?: PinnedSource;
        opener?: FakeOpener;
        desk?: EmulatorDesk;
    } = {},
) {
    const daemon = fakeDaemon();
    let clock = 0;
    const log = vi.fn();
    const attach = new NetcmdAttach(daemon, opts.desk ?? allowingDesk(), [opts.source ?? plugin], {
        settings: { disc: DISC, port: 55355 },
        opener: opts.opener ?? new FakeOpener(),
        hashes: new KnownImageHashes(),
        problem: () => null,
        log,
        ...(opts.clock === 'default' ? {} : { now: () => clock }),
        open: () =>
            opts.answers
                ? Promise.resolve({
                      version: () => Promise.resolve(opts.answers?.() ? '1.20.0' : null),
                      close: () => {},
                  } as unknown as Awaited<ReturnType<OpenTry>>)
                : Promise.reject(new Error('not used: the platform is faked')),
        platforms: [platform],
        exposure: () => Promise.resolve(opts.exposure ?? 'loopback'),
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
        expect(netcmdSettings({ MABEL_NETCMD_DISC: '' })).toBeNull();
        expect(netcmdSettings({ MABEL_NETCMD_PORT: '55400' })).toBeNull();
        expect(netcmdSettings({ MABEL_NETCMD_DISC: DISC })).toEqual({
            disc: DISC,
            port: 55355,
        });
        expect(netcmdSettings({ MABEL_NETCMD_DISC: DISC, MABEL_NETCMD_PORT: '55400' })).toEqual({
            disc: DISC,
            port: 55400,
        });
        for (const bad of ['0', '70000', 'abc', '1.5']) {
            expect(() =>
                netcmdSettings({ MABEL_NETCMD_DISC: DISC, MABEL_NETCMD_PORT: bad }),
            ).toThrow(`MABEL_NETCMD_PORT=${bad} isn't a port`);
        }
    });

    it('NETCMD-11, DISC-04: MABEL_DISC names the disc too, and wins over the old name', () => {
        const other = '/home/user/Games/PSX/other.cue';
        expect(netcmdSettings({ MABEL_DISC: DISC })).toEqual({ disc: DISC, port: 55355 });
        expect(netcmdSettings({ MABEL_DISC: DISC, MABEL_NETCMD_DISC: other })).toEqual({
            disc: DISC,
            port: 55355,
        });
        expect(netcmdSettings({ MABEL_DISC: '', MABEL_NETCMD_DISC: other })).toEqual({
            disc: other,
            port: 55355,
        });
        expect(netcmdSettings({ MABEL_DISC: '' })).toBeNull();
    });

    it('NETCMD-16: /proc is scanned only on Linux, and not when switched off', () => {
        expect(directAttachOn({}, osFor('linux').desktop)).toBe(true);
        expect(directAttachOn({}, osFor('win32').desktop)).toBe(false);
        expect(directAttachOn({ MABEL_DIRECT_ATTACH: '0' }, osFor('linux').desktop)).toBe(false);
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
            { answers: () => true },
        );
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenCalledWith(
            'SLUS-00001 (buildId SLUS-00001.12345678 not in verified offset table)',
            undefined,
            { gameId: 'g', buildId: 'SLUS-00001.12345678' },
        );
    });

    it('SHELL-33: the plain words wait for RetroArch to answer; with it not running, only the line is said, and the words follow when it starts', async () => {
        let running = false;
        const { daemon, tick } = attachWith(
            platformFor(() => Promise.resolve(null), 'SLUS-00001.12345678'),
            { answers: () => running },
        );
        const line = 'SLUS-00001 (buildId SLUS-00001.12345678 not in verified offset table)';
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(line);
        running = true;
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(line, undefined, {
            gameId: 'g',
            buildId: 'SLUS-00001.12345678',
        });
        running = false;
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(line);
    });

    it('NETCMD-12: a disc whose sha1 is not the pinned one is refused', async () => {
        const pinned: PinnedSource = {
            ...plugin,
            pins: new Map([[BUILD, { kind: 'image', sha1s: ['f'.repeat(40)] }]]),
        };
        const daemon = fakeDaemon();
        const attachOverNetcmd = vi.fn(() => Promise.resolve(memoryGiving([])));
        const attach = new NetcmdAttach(daemon, allowingDesk(), [pinned], {
            settings: { disc: DISC, port: 55355 },
            opener: new FakeOpener(),
            hashes: new KnownImageHashes(),
            problem: () => null,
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
                Promise.reject(new Error("RetroArch's core gives Mabel no Test console RAM")),
            ),
        );
        await tick();
        expect(daemon.reportUnsupported).toHaveBeenCalledWith(
            "g: RetroArch's core gives Mabel no Test console RAM",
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

    it("SETTINGS-71: records RetroArch's commands as the way it reads, until it stops", async () => {
        const lost = () => new NetcmdUnansweredError('RetroArch answered 0 of 3 reads');
        const memory = memoryGiving([state('a'), lost(), lost(), lost()]);
        const { daemon, tick } = attachWith(platformFor(() => Promise.resolve(memory)));
        await tick();
        expect(daemon.readingNow.begin).toHaveBeenCalledWith('g', {
            program: 'RetroArch',
            pid: null,
            buildId: expect.any(String),
            how: "through RetroArch's network commands",
        });
        for (let i = 0; i < 4; i++) await tick();
        expect(daemon.readingNow.end).toHaveBeenCalledWith('g');
    });

    it('REPORTS-54: a plugin that may not restart yet has nothing asked of RetroArch', async () => {
        const attachTo = vi.fn(() => Promise.resolve(memoryGiving([])));
        const waiting = { ...plugin, switchedOff: () => ({ retryInMs: 1 }) };
        const { tick } = attachWith(platformFor(attachTo), { source: waiting });
        for (let i = 0; i < 5; i++) await tick();
        expect(attachTo).not.toHaveBeenCalled();
    });

    it('REPORTS-53, 54: a plugin switched off is read again once it may restart, the game never said to have stopped', async () => {
        const off = switchedOffSource(plugin, state('a'));
        const memory = {
            ...memoryGiving([]),
            sample: (poll: () => GameState | null) => Promise.resolve(poll()),
        };
        const { daemon, tick, log } = attachWith(
            platformFor(() => Promise.resolve(memory)),
            { source: off.plugin },
        );
        await tick();
        await tick();
        off.switchOff(60_000);
        const said = log.mock.calls.length;
        for (let i = 0; i < 5; i++) await tick();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(1);
        expect(off.counts).toEqual({ opened: 1, closed: 0, polled: 1 });
        off.allow();
        await tick();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(2);
        expect(off.counts).toEqual({ opened: 2, closed: 1, polled: 2 });
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledTimes(said);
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

describe('PLUGINLOAD-04: the network-command reader opens the plugin once RetroArch holds the game, before the session', () => {
    /* the calls in the order they come: the gate asked, the open, RetroArch's memory, the session */
    function ordered(opener: FakeOpener, calls: string[]) {
        const source: PinnedSource = {
            ...plugin,
            switchedOff: () => {
                calls.push('gate');
                return null;
            },
            createSession: () => {
                calls.push('createSession');
                return { poll: () => null, close: () => {} };
            },
        };
        const memory = memoryGiving([state('a')]);
        const attachOverNetcmd = () => {
            calls.push('openMemory');
            return Promise.resolve(memory);
        };
        return { ...attachWith(platformFor(attachOverNetcmd), { source, opener }), memory };
    }

    it('PLUGINLOAD-04: the plugin is opened once, after RetroArch gives the game and before the session is made', async () => {
        const calls: string[] = [];
        const opener = new FakeOpener(() => calls.push('open'));
        const { tick } = ordered(opener, calls);
        await tick();
        expect(opener.asked).toEqual(['p']);
        const order = calls.filter(c => c !== 'gate');
        expect(order).toEqual(['openMemory', 'open', 'createSession']);
        expect(calls.indexOf('gate')).toBeLessThan(calls.indexOf('open'));
        expect(calls.lastIndexOf('gate')).toBeGreaterThan(calls.indexOf('open'));
        await tick();
        await tick();
        expect(opener.asked).toEqual(['p']);
    });

    it('PLUGINLOAD-04: RetroArch not holding the game opens no plugin, however many looks', async () => {
        const opener = new FakeOpener();
        const { tick } = attachWith(
            platformFor(() => Promise.resolve(null)),
            { opener },
        );
        for (let i = 0; i < 10; i++) await tick();
        expect(opener.asked).toEqual([]);
    });

    it('PLUGINLOAD-04: RetroArch not answering opens no plugin', async () => {
        const opener = new FakeOpener();
        const { tick } = attachWith(
            platformFor(() => Promise.reject(new NetcmdUnansweredError('no reply'))),
            { opener },
        );
        for (let i = 0; i < 5; i++) await tick();
        expect(opener.asked).toEqual([]);
    });

    it('PLUGINLOAD-04: an opener that refuses leaves no session made and the memory closed', async () => {
        const calls: string[] = [];
        const opener = new FakeOpener(() => {}, true);
        const { tick, memory, daemon } = ordered(opener, calls);
        await tick();
        expect(calls).not.toContain('createSession');
        expect(memory.closed).toBe(true);
        expect(daemon.ingestGameState).not.toHaveBeenCalled();
    });

    it('PLUGINLOAD-04: a plugin switched off while it opens makes no session', async () => {
        const calls: string[] = [];
        let off = false;
        const opener = new FakeOpener(() => (off = true));
        const source: PinnedSource = {
            ...plugin,
            switchedOff: () => (off ? { retryInMs: 60_000 } : null),
            createSession: () => {
                calls.push('createSession');
                return { poll: () => null, close: () => {} };
            },
        };
        const memory = memoryGiving([state('a')]);
        const { tick } = attachWith(
            platformFor(() => Promise.resolve(memory)),
            {
                source,
                opener,
            },
        );
        await tick();
        expect(opener.asked).toEqual(['p']);
        expect(calls).toEqual([]);
        expect(memory.closed).toBe(true);
    });

    it('REPORTS-28: what follows the open, the session and the listing, runs under a name', async () => {
        const calls: string[] = [];
        const run = vi.spyOn(daemonLoop, 'run').mockImplementation((name, task) => {
            calls.push(`in:${name}`);
            try {
                return task();
            } finally {
                calls.push(`out:${name}`);
            }
        });
        try {
            const { tick } = ordered(new FakeOpener(), calls);
            await tick();
        } finally {
            run.mockRestore();
        }
        expect(calls.filter(c => c !== 'gate')).toEqual([
            'openMemory',
            'in:RetroArch memory read',
            'createSession',
            'out:RetroArch memory read',
        ]);
    });

    it('PLUGINLOAD-04: the player forgetting or pausing the game while the plugin opens makes no session', async () => {
        let allowed = true;
        const desk: EmulatorDesk = { ...allowingDesk(), mayReadRun: () => allowed };
        const opener = new FakeOpener(() => (allowed = false));
        const calls: string[] = [];
        const source: PinnedSource = {
            ...plugin,
            createSession: () => {
                calls.push('createSession');
                return { poll: () => null, close: () => {} };
            },
        };
        const memory = memoryGiving([state('a')]);
        const { tick, daemon } = attachWith(
            platformFor(() => Promise.resolve(memory)),
            { source, opener, desk },
        );
        await tick();
        expect(opener.asked).toEqual(['p']);
        expect(calls).toEqual([]);
        expect(memory.closed).toBe(true);
        expect(daemon.readingNow.begin).not.toHaveBeenCalled();
    });

    it('PLUGINLOAD-04: a look while the open is awaited does not ask again', async () => {
        const opener = new FakeOpener();
        const memory = memoryGiving([state('a')]);
        const { attach } = attachWith(
            platformFor(() => Promise.resolve(memory)),
            { opener },
        );
        await Promise.all([attach.tick(), attach.tick(), attach.tick()]);
        expect(opener.asked).toEqual(['p']);
    });
});
