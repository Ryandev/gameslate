import type { GameState } from '@gameslate/sdk';
import {
    NetcmdGameGoneError,
    NetcmdUnansweredError,
    type ConsoleImage,
    type NetcmdMemory,
    type OpenTry,
    osFor,
    type Platform,
} from '@gameslate/sources';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { GameSlateDaemon } from '../server.js';
import { readerDaemon } from '../testing/consent.js';
import { switchedOffSource } from '../testing/switched-off-source.js';
import type { PinnedSource } from '../config/build-pins.js';
import { directAttachOn } from '../cli/commands.js';
import { ImageHashes } from '../pack/image-hashes.js';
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
        readerMayRead: () => true,
        ingestGameStopped: vi.fn(),
        readingNow: { begin: vi.fn(), end: vi.fn() },
    };
}

function attachWith(
    platform: Platform,
    opts: {
        exposure?: 'network' | 'loopback' | 'unbound';
        clock?: 'default';
        real?: GameSlateDaemon;
        /** whether RetroArch answers VERSION; unset: the platform is faked and nothing is asked */
        answers?: () => boolean;
        source?: PinnedSource;
    } = {},
) {
    const fake = fakeDaemon();
    const daemon = opts.real ?? fake;
    let clock = 0;
    const log = vi.fn();
    const attach = new NetcmdAttach(daemon, [opts.source ?? plugin], {
        settings: { disc: DISC, port: 55355 },
        hashes: new ImageHashes({ file: null, log: () => {} }),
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
    return { daemon: fake, attach, tick, log };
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

    it('NETCMD-11, DISC-04: GAMESLATE_DISC names the disc too, and wins over the old name', () => {
        const other = '/home/user/Games/PSX/other.cue';
        expect(netcmdSettings({ GAMESLATE_DISC: DISC })).toEqual({ disc: DISC, port: 55355 });
        expect(netcmdSettings({ GAMESLATE_DISC: DISC, GAMESLATE_NETCMD_DISC: other })).toEqual({
            disc: DISC,
            port: 55355,
        });
        expect(netcmdSettings({ GAMESLATE_DISC: '', GAMESLATE_NETCMD_DISC: other })).toEqual({
            disc: other,
            port: 55355,
        });
        expect(netcmdSettings({ GAMESLATE_DISC: '' })).toBeNull();
    });

    it('NETCMD-16: /proc is scanned only on Linux, and not when switched off', () => {
        expect(directAttachOn({}, osFor('linux').desktop)).toBe(true);
        expect(directAttachOn({}, osFor('win32').desktop)).toBe(false);
        expect(directAttachOn({ GAMESLATE_DIRECT_ATTACH: '0' }, osFor('linux').desktop)).toBe(
            false,
        );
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

describe.each(['none', 'never', 'not-now', 'allow'] as const)(
    'the RetroArch reader, with %s answered',
    answered => {
        it('SETTINGS-107: its states reach no screen: the RetroArch reader refuses every game until it asks too', async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reader-'));
            try {
                const daemon = readerDaemon(dir, answered);
                const memory = memoryGiving([state('a'), state('b')]);
                const { tick } = attachWith(
                    platformFor(() => Promise.resolve(memory)),
                    {
                        real: daemon,
                    },
                );
                await tick();
                await tick();
                await tick();
                expect(daemon.activeGame()).toBeNull();
                expect(daemon.readingNow.list()).toEqual([]);
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    },
);
