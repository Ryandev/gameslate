import type { GameState } from '@gameslate/sdk';
import {
    OsUnsupportedError,
    osFor,
    RamNotFoundError,
    type MemoryReader,
    type Os,
    type OpenRefused,
    type OpenedProgram,
    type OsProcesses,
    type ConsoleImage,
    type ConsoleMemory,
    type Platform,
    type ProcessEntry,
    type RamSearch,
} from '@gameslate/sources';
import { describe, expect, it, vi } from 'vitest';
import { allowingDesk } from '../testing/consent.js';
import { switchedOffSource } from '../testing/switched-off-source.js';
import type { PinnedSource } from '../config/build-pins.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';
import { daemonLoop } from '../loop-watch.js';
import {
    PROCESS_LOOK_MS,
    ProcessAttach,
    runProcessAttach,
    type DiscAnswer,
} from './process-attach.js';
import { osEmulators, type EmulatorAccess, type OpenEmulator } from './emulator-access.js';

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
    };
    const image: ConsoleImage = {
        platform,
        buildId: BUILD,
        path: DISC,
        sha1: () => Promise.resolve('0'),
        withRamAnchor: () => image,
        unverifiedRevision: () => null,
        attach: (_mem, commandLine, search) => {
            const pid = Number(search.memPath.split(':')[1]);
            calls.push({ pid, commandLine, search });
            const next = results.get(pid)?.shift() ?? null;
            if (next instanceof Error) throw next;
            return next;
        },
    };
    return { platform, calls };
}

/* Windows' codes for a refused open, as the OS layer says them */
const refusalFor = (code: number): OpenRefused =>
    code === 5
        ? { refused: 'access-denied', code }
        : code === 87
          ? { refused: 'gone', code }
          : { refused: 'failed', code };

/* running emulators, by pid, each opened as a fake */
function emulatorsOf(entries: ProcessEntry[], refused = new Map<number, number>()) {
    const opened: Array<OpenEmulator & { closed: boolean; alive: boolean }> = [];
    const access: EmulatorAccess = {
        list: () => entries,
        identify: entry => ({ startTime: '1', path: `C:\\Emulators\\${entry.exeName}` }),
        refusalText: (entry, refusal) => osFor('win32').refusalText(entry.exeName, refusal),
        open: entry => {
            const code = refused.get(entry.pid);
            if (code !== undefined) return refusalFor(code);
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
        pins: new Map([[BUILD, { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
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
        readingNow: { begin: vi.fn(), end: vi.fn() },
    };
}

function attachWith(
    platform: Platform,
    emulators: EmulatorAccess,
    plugin = pluginPolling([state('a'), state('b')]),
    disc: () => DiscAnswer = () => ({ path: DISC }),
) {
    const daemon = fakeDaemon();
    let clock = 0;
    const log = vi.fn();
    const onProblem = vi.fn();
    const attach = new ProcessAttach(daemon, allowingDesk(), [plugin], {
        disc,
        hashes: new KnownImageHashes(),
        problem: () => null,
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

const RETROARCH: ProcessEntry = { pid: 40, parentPid: 1, exeName: 'retroarch.exe' };
const DUCKSTATION: ProcessEntry = {
    pid: 41,
    parentPid: 1,
    exeName: 'duckstation-qt-x64-ReleaseLTCG.exe',
};

describe('the process reader', () => {
    it("DISC-02, 03: reads the disc found when there is one; with none, says the search's notice and opens nothing", () => {
        const { platform, calls } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        let found: { path: string } | { notice: string } = {
            notice: "GameSlate didn't find a game disc.",
        };
        const { daemon, tick } = attachWith(platform, access, undefined, () => found);
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            "GameSlate didn't find a game disc.",
        );
        expect(opened).toEqual([]);
        expect(calls).toEqual([]);
        found = { path: DISC };
        tick();
        expect(calls.map(c => c.pid)).toEqual([40]);
        tick();
        expect(daemon.ingestGameState).toHaveBeenCalled();
        /* a disc taken away, or a second one copied in, while the game runs doesn't cut it off:
         * the emulator still holds the game; the search's answer counts at the next look */
        const streamed = vi.mocked(daemon.ingestGameState).mock.calls.length;
        found = { notice: 'GameSlate found more than one game disc: a.cue, b.cue.' };
        tick();
        expect(opened.map(e => [e.pid, e.closed])).toEqual([[40, false]]);
        expect(vi.mocked(daemon.ingestGameState).mock.calls.length).toBeGreaterThan(streamed);
    });

    it("DISC-20, DISC-21: a 'no disc' notice reaches the screens only while an emulator runs; one about a disc that was found does at once", () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const entries: ProcessEntry[] = [];
        const { access } = emulatorsOf(entries);
        let answer: DiscAnswer = { notice: 'No disc here.', whenEmulatorRuns: true };
        const { daemon, tick } = attachWith(platform, access, undefined, () => answer);
        tick();
        expect(daemon.reportUnsupported).not.toHaveBeenCalled();
        entries.push(RETROARCH);
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith('No disc here.');
        entries.length = 0;
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(null, 'No disc here.');
        answer = { notice: 'Found a.cue: another version.' };
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith('Found a.cue: another version.');
    });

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

    it('REPORTS-54: a plugin that may not restart yet has no emulator opened or searched for it', () => {
        const { platform, calls } = platformFor(new Map([[40, [consoleMemory, consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        let retryInMs = 1;
        const plugin = {
            ...pluginPolling([state('a')]),
            switchedOff: () => (retryInMs > 0 ? { retryInMs } : null),
        };
        const { attach, tick } = attachWith(platform, access, plugin);
        for (let i = 0; i < 5; i++) tick();
        expect([opened.length, calls.length]).toEqual([0, 0]);
        retryInMs = 0;
        tick();
        expect(attach.streaming).toBe(true);
    });

    it('REPORTS-53, 54: a plugin switched off is read again once it may restart, on the open emulator, the game never said to have stopped', () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        const off = switchedOffSource(pluginPolling([]), state('a'));
        const { daemon, tick, log } = attachWith(platform, access, off.plugin);
        tick();
        tick();
        off.switchOff(60_000);
        const said = log.mock.calls.length;
        for (let i = 0; i < 5; i++) tick();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(1);
        expect(off.counts).toEqual({ opened: 1, closed: 0, polled: 1 });
        off.allow();
        tick();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(2);
        expect(off.counts).toEqual({ opened: 2, closed: 1, polled: 2 });
        expect(daemon.ingestGameStopped).not.toHaveBeenCalled();
        expect(opened.map(e => e.closed)).toEqual([false]);
        expect(log).toHaveBeenCalledTimes(said);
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
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            null,
            'g in retroarch.exe: found in two places',
        );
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
        const { daemon, tick, onProblem } = attachWith(platform, access);
        tick();
        expect(calls).toEqual([]);
        /* a refusal the player can fix is no reader failure to report */
        expect(onProblem).not.toHaveBeenCalled();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            /* never "start GameSlate as administrator": it and its plugins would get those rights */
            `g: retroarch.exe runs as administrator, so GameSlate can't read it. Start it as yourself (not "Run as administrator").`,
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

    it("SETTINGS-71: records the emulator's process while it reads, and drops the record when it stops", () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        const { daemon, tick } = attachWith(platform, access);
        tick();
        tick();
        expect(daemon.readingNow.begin).toHaveBeenCalledWith('g', {
            program: 'retroarch.exe',
            pid: 40,
            buildId: expect.any(String),
            how: "emulator's memory",
        });
        expect(daemon.readingNow.end).not.toHaveBeenCalled();
        const emulator = opened[0];
        if (!emulator) throw new Error('not opened');
        emulator.alive = false;
        tick();
        expect(daemon.readingNow.end).toHaveBeenCalledWith('g');
    });

    it('SETTINGS-104, 105: a never-readable program among the running ones is not opened or recorded; the emulator beside it is read', () => {
        const { platform } = platformFor(new Map([[40, [consoleMemory]]]));
        const NEVER = { ...DUCKSTATION, pid: 77, exeName: 'Discord.exe' };
        const { access, opened } = emulatorsOf([NEVER, RETROARCH]);
        const { daemon, tick } = attachWith(platform, access);
        tick();
        tick();
        expect(opened.map(e => e.pid)).toEqual([40]);
        expect(daemon.readingNow.begin).toHaveBeenCalledTimes(1);
        expect(daemon.readingNow.begin).toHaveBeenCalledWith(
            'g',
            expect.objectContaining({ program: 'retroarch.exe', pid: 40 }),
        );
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

    it('SETTINGS-856: a console whose RAM is gone stops the game, and is looked for again', () => {
        let gone = false;
        const lost: ConsoleMemory = { ...consoleMemory, isGone: () => gone };
        const { platform, calls } = platformFor(new Map([[40, [lost, consoleMemory]]]));
        const { access, opened } = emulatorsOf([RETROARCH]);
        const { daemon, tick } = attachWith(
            platform,
            access,
            pluginPolling([state('a'), state('b'), state('c')]),
        );
        tick();
        tick();
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(1);
        gone = true;
        tick();
        /* what was read as it went is not sent */
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(1);
        expect(daemon.ingestGameStopped).toHaveBeenCalledWith('g');
        expect(opened.map(e => e.closed)).toEqual([true]);
        tick();
        tick();
        expect(calls).toHaveLength(2);
        expect(daemon.ingestGameState).toHaveBeenCalledTimes(2);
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
        const attach = new ProcessAttach(daemon, allowingDesk(), [], {
            disc: () => ({ path: DISC }),
            hashes: new KnownImageHashes(),
            problem: () => null,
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

    /* a read that holds the daemon's event loop is named in its log (REPORTS-28) */
    it('REPORTS-28: runs each look as the emulator memory read', () => {
        vi.useFakeTimers();
        const run = vi.spyOn(daemonLoop, 'run');
        try {
            const looks: string[] = [];
            const tick = vi.fn(() => {
                looks.push(run.mock.calls.length === 1 ? 'inside run' : 'outside run');
            });
            run.mockImplementation((name, task) => {
                expect(name).toBe('emulator memory read');
                const result = task();
                expect(looks).toEqual(['inside run']);
                return result;
            });
            const stop = runProcessAttach({ tick, close: () => {} }, 100, () => {});
            vi.advanceTimersByTime(100);
            stop();
            expect(run).toHaveBeenCalledTimes(1);
            expect(looks).toEqual(['inside run']);
        } finally {
            run.mockRestore();
            vi.useRealTimers();
        }
    });
});

/* a Windows whose process table is `entries`, its opens are kept, the rest refused by name */
function fakeOs(
    entries: ProcessEntry[],
    open: (pid: number) => MemoryReader | OpenRefused = () => ({
        refused: 'access-denied',
        code: 5,
    }),
    program: (pid: number) => OpenedProgram | OpenRefused = () => ({ refused: 'gone' }),
) {
    const opened: number[] = [];
    const refuse = (operation: string) => () => {
        throw new OsUnsupportedError('windows', operation, 'a fake');
    };
    const processes: OsProcesses = {
        list: () => entries,
        listPids: () => entries.map(e => e.pid),
        parentPid: () => null,
        isRunning: () => true,
        emulators: () => entries.filter(e => e.exeName !== 'chrome.exe' && e.pid !== process.pid),
        openMemory: pid => {
            opened.push(pid);
            return open(pid);
        },
        ownerUid: refuse('ownerUid'),
        exePath: refuse('exePath'),
        commandLine: refuse('commandLine'),
        workingDirectory: refuse('workingDirectory'),
        environment: refuse('environment'),
        stat: refuse('stat'),
        executableBuildId: refuse('executableBuildId'),
        mappedPeExecutables: refuse('mappedPeExecutables'),
        memoryFile: refuse('memoryFile'),
        udpSocketTables: refuse('udpSocketTables'),
    };
    const bound = { count: 0 };
    const os: Os = {
        id: 'windows',
        processes,
        network: osFor('win32').network,
        desktop: osFor('win32').desktop,
        dirs: osFor('win32').dirs,
        refusalText: (exe, refusal) => osFor('win32').refusalText(exe, refusal),
        isFileNamed: (file, name) => osFor('win32').isFileNamed(file, name),
        ownReader: 'process-memory',
        games: {
            programs: pid => program(pid),
            games: () => {
                throw new Error('an emulator is never opened as a PC game');
            },
        },
        bind: () => void bound.count++,
    };
    return { os, opened, bound };
}

describe("the Windows reader's emulators come from the OS's process view", () => {
    it('OSPROC-06: lists known emulators by name, never this process, and opens one by its id', () => {
        const { os, opened, bound } = fakeOs([
            RETROARCH,
            DUCKSTATION,
            { pid: 50, parentPid: 1, exeName: 'chrome.exe' },
            { pid: process.pid, parentPid: 1, exeName: 'retroarch.exe' },
        ]);
        const access = osEmulators(os);
        expect(bound.count).toBe(1);
        expect(access.list()).toEqual([RETROARCH, DUCKSTATION]);
        expect(access.open(RETROARCH)).toEqual({ refused: 'access-denied', code: 5 });
        expect(opened).toEqual([40]);
    });

    it("OSPROC-06: an opened emulator reads through the OS's reader, and its running() and close() are the reader's own", () => {
        const regions = [{ start: 0x1000n, end: 0x2000n }];
        const running = vi.fn(() => false);
        const close = vi.fn();
        const reader = {
            pid: 40,
            running,
            close,
            sharedReadableRegions: () => regions,
        } as unknown as MemoryReader;
        const { os, opened } = fakeOs([RETROARCH], () => reader);
        const emulator = osEmulators(os).open(RETROARCH);
        if ('refused' in emulator) throw new Error('refused');
        expect(opened).toEqual([40]);
        expect(emulator.pid).toBe(40);
        expect(emulator.regions()).toEqual(regions);
        expect(emulator.running()).toBe(false);
        expect(running).toHaveBeenCalledOnce();
        emulator.close();
        expect(close).toHaveBeenCalledOnce();
    });

    it('SETTINGS-120: telling which run an emulator is opens no memory, and keeps no handle; another program under its id has gone', () => {
        const close = vi.fn();
        const file = (name: string) => ({
            pid: 40,
            path: `C:\\Emulators\\${name}`,
            startTime: 133_000n,
            close,
        });
        const answers: Array<OpenedProgram | OpenRefused> = [
            file('RetroArch.exe'),
            file('chrome.exe'),
            { refused: 'access-denied', code: 5 },
        ];
        const { os, opened } = fakeOs([RETROARCH], undefined, () => {
            const next = answers.shift();
            if (!next) throw new Error('asked too often');
            return next;
        });
        const access = osEmulators(os);
        expect(access.identify(RETROARCH)).toEqual({
            startTime: '133000',
            path: 'C:\\Emulators\\RetroArch.exe',
        });
        expect(close).toHaveBeenCalledTimes(1);
        expect(access.identify(RETROARCH)).toEqual({ refused: 'gone' });
        expect(close).toHaveBeenCalledTimes(2);
        expect(access.identify(RETROARCH)).toEqual({ refused: 'access-denied', code: 5 });
        expect(opened).toEqual([]);
    });

    it("OSPROC-06: what a refusal says is the OS's own wording for that emulator", () => {
        const { os } = fakeOs([RETROARCH]);
        const said = osEmulators({
            ...os,
            refusalText: (exe, refusal) => `${exe} was ${refusal.refused}`,
        }).refusalText(RETROARCH, { refused: 'failed' });
        expect(said).toBe('retroarch.exe was failed');
    });

    it('OSPROC-07: a koffi.node that is not there stops the reader as it starts, naming the file', () => {
        const where = '/home/user/GameSlate/app/koffi.node';
        expect(() => osEmulators(osFor('win32', { koffiPath: where }))).toThrow(
            /app\/koffi\.node isn't there/,
        );
        expect(() => osEmulators(osFor('win32'))).toThrow(/koffi\.node wasn't given/);
    });

    it('SHELL-37: a disc in a revision no plugin verified is said with its game and build id, beside the line', () => {
        const other = 'SLUS-00001.deadbeef';
        const platform: Platform = {
            id: 'test',
            label: 'Test console',
            identify: args => (args[0] === DISC ? image : null),
        };
        const image: ConsoleImage = {
            platform,
            buildId: other,
            path: DISC,
            sha1: () => Promise.resolve('0'),
            withRamAnchor: () => image,
            unverifiedRevision: () => `SLUS-00001 (buildId ${other} not in verified offset table)`,
            attach: () => null,
        };
        const { daemon, tick } = attachWith(platform, emulatorsOf([RETROARCH]).access);
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(
            `SLUS-00001 (buildId ${other} not in verified offset table)`,
            undefined,
            { gameId: 'g', buildId: other },
        );
    });

    it('SHELL-33: with no emulator running only the line is said, never "we found"; the words come when one runs', () => {
        const other = 'SLUS-00001.deadbeef';
        const platform: Platform = {
            id: 'test',
            label: 'Test console',
            identify: args => (args[0] === DISC ? image : null),
        };
        const image: ConsoleImage = {
            platform,
            buildId: other,
            path: DISC,
            sha1: () => Promise.resolve('0'),
            withRamAnchor: () => image,
            unverifiedRevision: () => `SLUS-00001 (buildId ${other} not in verified offset table)`,
            attach: () => null,
        };
        const entries: ProcessEntry[] = [];
        const { daemon, tick } = attachWith(platform, emulatorsOf(entries).access);
        const line = `SLUS-00001 (buildId ${other} not in verified offset table)`;
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(line);
        entries.push(RETROARCH);
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(line, undefined, {
            gameId: 'g',
            buildId: other,
        });
        entries.length = 0;
        tick();
        expect(daemon.reportUnsupported).toHaveBeenLastCalledWith(line);
    });
});
