import type { GameState } from '@gameslate/sdk';
import {
    RamNotFoundError,
    type ConsoleImage,
    type ConsoleMemory,
    type Platform,
    type ProcessEntry,
    type RamSearch,
} from '@gameslate/sources';
import { describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from './build-pins.js';
import { ImageHashes } from './image-hashes.js';
import { NetcmdAttach } from './netcmd-attach.js';
import {
    PROCESS_LOOK_MS,
    ProcessAttach,
    runProcessAttach,
    type EmulatorAccess,
    type OpenEmulator,
} from './process-attach.js';

const BUILD = 'SLUS-00001.0badf00d';
const DISC = '/home/user/Games/PSX/game.cue';
const state = (locationId: string) => ({ locationId }) as GameState;

const consoleMemory: ConsoleMemory = {
    buildId: BUILD,
    commandLine: [DISC],
    moduleBase: 0n,
    byteOrder: 'little',
    read: () => null,
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => {},
};

type AttachResult = ConsoleMemory | null | Error;

/* a platform that identifies the named disc and attaches to each emulator as `results` says,
 * by pid; the calls are kept */
function platformFor(results: Map<number, AttachResult[]>) {
    const calls: Array<{ pid: number; commandLine: readonly string[]; search: RamSearch }> = [];
    const platform: Platform = {
        id: 'test',
        label: 'Test console',
        identify: args => (args[0] === DISC ? image : null),
        ownsBuildId: () => true,
    };
    const image: ConsoleImage = {
        platform,
        buildId: BUILD,
        path: DISC,
        sha1: () => Promise.resolve('0'),
        withRamAnchor: () => image,
        unverifiedRevision: () => null,
        attach: (mem, commandLine, search) => {
            const pid = Number(search.memPath.split(':')[1]);
            calls.push({ pid, commandLine, search });
            const next = results.get(pid)?.shift() ?? null;
            if (next instanceof Error) throw next;
            return next;
        },
    };
    return { platform, calls };
}

/* running emulators, by pid, each opened as a fake */
function emulatorsOf(entries: ProcessEntry[], refused = new Map<number, number>()) {
    const opened: Array<OpenEmulator & { closed: boolean; alive: boolean }> = [];
    const access: EmulatorAccess = {
        list: () => entries,
        open: entry => {
            const code = refused.get(entry.pid);
            if (code !== undefined) return { refused: code };
            const emulator = {
                pid: entry.pid,
                closed: false,
                alive: true,
                regions: () => [],
                read: () => null,
                running: () => emulator.alive,
                close: () => {
                    emulator.closed = true;
                },
            };
            opened.push(emulator);
            return emulator;
        },
    };
    return { access, opened };
}

function pluginPolling(states: Array<GameState | null | Error>): PinnedSource {
    return {
        gameId: 'g',
        stateSchemaVersion: 2,
        capabilities: ['location'],
        supportedBuildIds: new Map([[BUILD, { region: 'US' }]]),
        executableHints: [],
        createSession: () => ({
            poll: () => {
                const next = states.shift() ?? null;
                if (next instanceof Error) throw next;
                return next;
            },
            close: () => {},
        }),
        pins: new Map([[BUILD, { kind: 'unsaid' }]]),
    };
}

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
    emulators: EmulatorAccess,
    plugin = pluginPolling([state('a'), state('b')]),
) {
    const daemon = fakeDaemon();
    let clock = 0;
    const log = vi.fn();
    const onProblem = vi.fn();
    const attach = new ProcessAttach(daemon, [plugin], {
        disc: DISC,
        hashes: new ImageHashes({ file: null, log: () => {} }),
        emulators,
        log,
        now: () => clock,
        platforms: [platform],
        onProblem,
    });
    const tick = () => {
        clock += PROCESS_LOOK_MS;
        attach.tick();
    };
    return { daemon, attach, tick, log, onProblem, plugin };
}

const RETROARCH: ProcessEntry = { pid: 40, exeName: 'retroarch.exe' };
const DUCKSTATION: ProcessEntry = { pid: 41, exeName: 'duckstation-qt-x64-ReleaseLTCG.exe' };

describe('the process reader', () => {
    it("WINMEM-05, 06: streams the named disc's game from the emulator that holds it", () => {
        const { platform, calls } = platformFor(
            new Map([
                [40, [null, null]],
                [41, [null, consoleMemory]],
            ]),
        );
        const { access, opened } = emulatorsOf([RETROARCH, DUCKSTATION]);
        const { daemon, tick, log } = attachWith(platform, access);
        tick();
        tick();
        tick();
        tick();
        expect(calls.map(c => c.pid)).toEqual([40, 41, 40, 41]);
        /* the named disc stands for the command line; the search reads through the handle */
        expect(calls[0]?.commandLine).toEqual([DISC]);
        expect(calls[0]?.search).toEqual({ memPath: 'win32:40', readThroughMemory: true });
        const ingested: unknown[][] = daemon.ingestGameState.mock.calls;
        expect(ingested.map(c => [c[0], c[3]])).toEqual([
            ['g', state('a')],
            ['g', state('b')],
        ]);
        expect(log).toHaveBeenCalledWith(
            'Reading g in duckstation-qt-x64-ReleaseLTCG.exe (PID 41)',
        );
        /* each emulator opened once across looks; the one not read is let go */
        expect(opened.map(e => [e.pid, e.closed])).toEqual([
            [40, true],
            [41, false],
        ]);
    });

    it('WINMEM-05: an emulator not running the named disc is quiet, even past the 60 s search', () => {
        const { platform } = platformFor(
            new Map([
                [40, [new RamNotFoundError('SLUS-00001 is running, but its code was not found')]],
            ]),
        );
        const { access } = emulatorsOf([RETROARCH]);
        const { daemon, tick, onProblem } = attachWith(platform, access);
        tick();
        expect(daemon.reportUnsupported).not.toHaveBeenCalled();
        expect(onProblem).not.toHaveBeenCalled();
        expect(daemon.ingestGameState).not.toHaveBeenCalled();
    });

    it('WINMEM-07: another failure is said, naming the game and the emulator, and recorded by its branch', () => {
        const { platform } = platformFor(new Map([[40, [new Error('found in two places'), null]]]));
        const { access } = emulatorsOf([RETROARCH]);
        const { daemon, tick, onProblem } = attachWith(platform, access);
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            'g in retroarch.exe: found in two places',
        );
        expect(onProblem).toHaveBeenCalledWith({
            source: 'reader',
            kind: 'game-not-identified',
            reason: 'attach-failed',
            console: 'test',
        });
        /* cleared once the search no longer fails */
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(null);
    });

    it('WINMEM-07: an emulator run as administrator is said; one that exited before the open is not', () => {
        const { platform, calls } = platformFor(new Map());
        const { access } = emulatorsOf(
            [RETROARCH, DUCKSTATION],
            new Map([
                [40, 5],
                [41, 87],
            ]),
        );
        const { daemon, tick } = attachWith(platform, access);
        tick();
        expect(calls).toEqual([]);
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            "g: retroarch.exe runs as administrator, so GameSlate can't read it. Start it as yourself, or start GameSlate as administrator too.",
        );
    });

    it("WINMEM-07: any other refusal is said with Windows' code, and recorded", () => {
        const { platform } = platformFor(new Map());
        const { access } = emulatorsOf([RETROARCH], new Map([[40, 31]]));
        const { daemon, tick, onProblem } = attachWith(platform, access);
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            "g: Windows wouldn't open retroarch.exe for reading (error 31)",
        );
        expect(onProblem).toHaveBeenCalledWith({
            source: 'reader',
            kind: 'game-not-identified',
            reason: 'attach-failed',
        });
    });

    it('WINMEM-07: an emulator that exited before the open, alone, is not said', () => {
        const { platform, calls } = platformFor(new Map());
        const { access } = emulatorsOf([DUCKSTATION], new Map([[41, 87]]));
        const { daemon, tick } = attachWith(platform, access);
        tick();
        expect(calls).toEqual([]);
        expect(daemon.reportUnsupported).not.toHaveBeenCalled();
    });

    it('WINMEM-06: stops the game when the emulator exits, and closes its handle', () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        const { daemon, attach, tick, log } = attachWith(platform, access);
        tick();
        tick();
        expect(attach.streaming).toBe(true);
        const emulator = opened[0];
        if (!emulator) throw new Error('not opened');
        emulator.alive = false;
        tick();
        expect(daemon.ingestGameStopped).toHaveBeenCalledWith('g');
        expect(emulator.closed).toBe(true);
        expect(attach.streaming).toBe(false);
        expect(log).toHaveBeenCalledWith('g: retroarch.exe exited');
    });

    it('WINMEM-06: three failed samples in a row stop the game; one alone does not', () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access } = emulatorsOf([RETROARCH]);
        const failing = pluginPolling([
            new Error('torn'),
            state('a'),
            new Error('torn'),
            new Error('torn'),
            new Error('torn'),
        ]);
        const { daemon, tick, log } = attachWith(platform, access, failing);
        for (let i = 0; i < 5; i++) tick();
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        tick();
        expect(daemon.ingestGameStopped).toHaveBeenCalledWith('g');
        expect(log).toHaveBeenCalledWith('Reading g in retroarch.exe failed: torn');
    });

    it('WINMEM-06: hands the game over to a launch wrapper, telling no screen it stopped', () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        const { daemon, attach, tick } = attachWith(platform, access);
        tick();
        daemon.bridge = true;
        tick();
        expect(attach.streaming).toBe(false);
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        expect(opened[0]?.closed).toBe(true);
    });

    it('WINMEM-06: a source switched off in the cog stops its game', () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access } = emulatorsOf([RETROARCH]);
        const { daemon, attach, tick } = attachWith(platform, access);
        tick();
        attach.setPlugins([]);
        expect(daemon.ingestGameStopped).toHaveBeenCalledWith('g');
    });

    it('WINMEM-05: a disc no plugin reads opens no emulator', () => {
        const { platform } = platformFor(new Map());
        const { access, opened } = emulatorsOf([RETROARCH]);
        const daemon = fakeDaemon();
        const attach = new ProcessAttach(daemon, [], {
            disc: DISC,
            hashes: new ImageHashes({ file: null, log: () => {} }),
            emulators: access,
            log: () => {},
            now: () => PROCESS_LOOK_MS,
            platforms: [platform],
        });
        attach.tick();
        expect(opened).toEqual([]);
    });
});

describe('the loop (WINMEM-07)', () => {
    it('says a failure that recurs at every look once, and again when it changes', () => {
        vi.useFakeTimers();
        try {
            const errors = ['no snapshot', 'no snapshot', 'no snapshot', 'other', 'no snapshot'];
            const attach = {
                tick: () => {
                    const next = errors.shift();
                    if (next) throw new Error(next);
                },
                close: vi.fn(),
            };
            const log = vi.fn();
            const stop = runProcessAttach(attach, 100, log);
            vi.advanceTimersByTime(600);
            stop();
            expect(log.mock.calls.map(c => String(c[0]))).toEqual([
                "Reading the emulator's memory: no snapshot",
                "Reading the emulator's memory: other",
                "Reading the emulator's memory: no snapshot",
            ]);
            expect(attach.close).toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('both readers (WINMEM-08)', () => {
    it("RetroArch's network commands stand down while the process reader streams", async () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access } = emulatorsOf([RETROARCH]);
        const { daemon, attach, tick } = attachWith(platform, access);
        const netcmdPlatform: Platform = {
            ...platform,
            identify: args => (args[0] === DISC ? netcmdImage : null),
        };
        const attachOverNetcmd = vi.fn(() => Promise.resolve(null));
        const netcmdImage: ConsoleImage = {
            platform: netcmdPlatform,
            buildId: BUILD,
            path: DISC,
            sha1: () => Promise.resolve('0'),
            withRamAnchor: () => netcmdImage,
            unverifiedRevision: () => null,
            attach: () => null,
            attachOverNetcmd,
        };
        let clock = 0;
        const netcmd = new NetcmdAttach(daemon, [pluginPolling([])], {
            settings: { disc: DISC, port: 55355 },
            hashes: new ImageHashes({ file: null, log: () => {} }),
            log: () => {},
            now: () => (clock += 2000),
            open: () => Promise.reject(new Error('not used')),
            platforms: [netcmdPlatform],
            readerAhead: () => attach.streaming,
        });
        /* before the process reader finds the game, RetroArch is asked */
        await netcmd.tick();
        expect(attachOverNetcmd).toHaveBeenCalledTimes(1);
        tick();
        expect(attach.streaming).toBe(true);
        await netcmd.tick();
        await netcmd.tick();
        expect(attachOverNetcmd).toHaveBeenCalledTimes(1);
    });
});
