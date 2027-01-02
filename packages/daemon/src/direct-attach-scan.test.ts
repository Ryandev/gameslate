import fs from 'node:fs';
import type { GameState } from '@mabelguide/sdk';
import type { PinnedSource } from './config/build-pins.js';
import { IMAGE_SHA1, KnownImageHashes } from './testing/known-image-hashes.js';
import type * as Consoles from '@mabelguide/sources/consoles';
import type * as Sources from '@mabelguide/sources';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener, settle } from './testing/fake-opener.js';
import { daemonLoop } from './loop-watch.js';
import type { KnownWrapper, ProcStat } from './attach/launch-descent.js';

/*
 * "Closing the sandbox" item 4: the daemon reads memory only from a game descended from a
 * connected launch wrapper. A fake /proc: the wrapper is 20, its game 40; 50 runs outside it;
 * 103 is a launch wrapper's own process (this daemon's script with the ROM after it).
 */

const plugin: PinnedSource = {
    gameId: 'oot',
    pluginId: 'p',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map([['CZLE.2', { region: 'us' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([['CZLE.2', { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
};

let match: {
    plugin?: PinnedSource;
    console?: { platform: { launcherHint?: string } };
    unsupportedDetail?: string;
    unsupportedVersion?: { gameId: string; buildId: string | null };
    refused?: true;
    refusedProgram?: string;
} = {};
const opened: number[] = [];
const closed: number[] = [];
/* the calls that matter to the order of the open, in order (PLUGINLOAD-04) */
const calls: string[] = [];
/* how often a session was read */
let reads = 0;
let failsToOpen = new Set<number>();

/* a match per pid, where a test needs processes to differ */
let matchOf: ((pid: number, plugins: readonly PinnedSource[]) => typeof match) | null = null;
/* processes whose path the system refuses (SETTINGS-530), and what their command line names */
const pathRefused = new Set<number>();
/* processes whose read failed with another system code (EIO, EMFILE: SETTINGS-530): skipped */
const unreadable = new Set<number>();
let commandLineGame:
    | ((
          pid: number,
          plugins: readonly PinnedSource[],
      ) => { plugin: PinnedSource; launcherHint?: string | undefined } | null)
    | null = null;
vi.mock('./attach/process-match.js', () => ({
    matchPluginForPid: (pid: number, plugins: readonly PinnedSource[]) =>
        unreadable.has(pid)
            ? { kind: 'unreadable' }
            : pathRefused.has(pid)
              ? { kind: 'path-refused', code: 'EACCES' }
              : { kind: 'matched', match: matchOf ? matchOf(pid, plugins) : match },
    gameOnCommandLine: (pid: number, plugins: readonly PinnedSource[]) =>
        commandLineGame ? commandLineGame(pid, plugins) : null,
}));
const actual = await vi.importActual<typeof Consoles>('@mabelguide/sources/consoles');
const { n64Platform, psxPlatform } = actual;
const sources = await vi.importActual<typeof Sources>('@mabelguide/sources');
vi.mock('@mabelguide/sources', () => ({
    /* the clock the scans are spaced by, as the module has it; the fake timers move it */
    monotonicMs: () => performance.now(),
    /* what `isUnreadableProgram` judges a program by */
    get PLATFORMS() {
        return sources.PLATFORMS;
    },
    /* the real Linux process table over the fake /proc above, but for the arguments and the
     * reader */
    currentOs: () => ({
        id: 'linux',
        processes: {
            ...sources.processesOf(sources.osFor('linux')),
            commandLine: (pid: number) =>
                pid === 103
                    ? [
                          ...['node', '--max-semi-space-size=4', ...process.argv.slice(1, 2)],
                          ...['run', '--', 'emu', 'game.z64'],
                      ]
                    : ['emu', 'game.z64'],
            openMemory: (pid: number) => {
                opened.push(pid);
                calls.push('openMemory');
                return { pid } as never;
            },
        } satisfies Partial<Sources.OsProcesses>,
    }),
    processesOf: (os: { processes: unknown }) => os.processes,
    openPluginSession: (_p: unknown, reader: { pid: number }) => {
        calls.push('createSession');
        if (failsToOpen.has(reader.pid)) throw new Error("the game's RAM is in 2 places");
        return {
            poll: () => (reads++, fresh),
            close: () => void closed.push(reader.pid),
        };
    },
}));

const { DirectAttach, isMabelProcess, launchThroughMabel } =
    await import('./attach/direct-attach.js');

/* a wrapper's state missing npcs, which the daemon's own read fills */
const wrapperState: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [],
};
const fresh: GameState = { ...wrapperState, npcs: [] };

const wrapper: KnownWrapper = { pid: 20, startTime: '200' };
let tree: Record<number, [number, number] | undefined> = {};
const readStat = (pid: number): ProcStat | null => {
    const e = tree[pid];
    return e ? { ppid: e[0], startTime: String(e[1]) } : null;
};

function setup(opts: {
    bridge: boolean;
    wrappers: KnownWrapper[];
    pids: string[];
    active?: string | null;
    /** a connected wrapper that hasn't sent `bridge:hello` (an older bundle's) */
    unintroduced?: boolean;
    /** the player blocked the game: it is no source, but is named (SETTINGS-75) */
    blocked?: boolean;
    /** why the block file can't be used (SETTINGS-78) */
    blocksProblem?: string;
    /** the source the wrapper's game matches, and what is asked to open it (PLUGINLOAD-04) */
    plugin?: PinnedSource;
    opener?: FakeOpener;
}) {
    vi.spyOn(fs, 'readdirSync').mockImplementation(((p: string) =>
        p === '/proc' ? opts.pids : []) as unknown as typeof fs.readdirSync);
    vi.spyOn(fs, 'statSync').mockReturnValue({ uid: process.getuid?.() ?? 0 } as fs.Stats);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const notices: Array<string | null> = [];
    const versions: unknown[] = [];
    const onlyIfs: Array<string | undefined> = [];
    const lines: string[] = [];
    const daemon = {
        activeGame: () => opts.active ?? null,
        hasIpcBridge: () => opts.bridge,
        hasUnintroducedWrapper: () => opts.unintroduced ?? false,
        launchWrappers: () => opts.wrappers,
        reportUnsupported: (r: string | null, onlyIf?: string, found?: unknown) => {
            notices.push(r);
            onlyIfs.push(onlyIf);
            versions.push(found);
        },
    };
    const direct = new DirectAttach(
        daemon,
        opts.blocked ? [] : [opts.plugin ?? plugin],
        {
            opener: opts.opener ?? new FakeOpener(),
            titleOf: id => (id === 'oot' ? 'Ocarina of Time' : 'unknown'),
            blocksProblem: () => opts.blocksProblem ?? null,
            log: line => lines.push(line),
            hashes: new KnownImageHashes(),
            steamLibraries: () => [],
        },
        readStat,
    );
    if (opts.blocked) direct.setBlocked([plugin]);
    /* asked again at once, but where a test gives it a rest (REPORTS-66) */
    vi.spyOn(direct.pace, 'restMs').mockReturnValue(0);
    return { direct, notices, versions, onlyIfs, lines, daemon: opts };
}

beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    match = { plugin };
    matchOf = null;
    pathRefused.clear();
    unreadable.clear();
    commandLineGame = null;
    opened.length = 0;
    closed.length = 0;
    calls.length = 0;
    reads = 0;
    failsToOpen = new Set();
    tree = { 1: [0, 1], 10: [1, 100], 20: [10, 200], 40: [20, 400], 50: [1, 500], 103: [20, 1030] };
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/* a game started without Mabel is said once two looks in a row find it (SETTINGS-915) */
function lookTwice(direct: { pollTick: () => void }): void {
    direct.pollTick();
    vi.advanceTimersByTime(2000);
    direct.pollTick();
}

describe('a game running outside a launch wrapper', () => {
    it('SETTINGS-915: is said at the second look in a row, and counted anew once a game has streamed', () => {
        const game = setup({ bridge: false, wrappers: [], pids: ['50'] });
        const look = () => {
            vi.advanceTimersByTime(2000);
            game.direct.pollTick();
            return game.notices.length;
        };
        expect(look()).toBe(0);
        game.daemon.active = 'oot';
        expect(look()).toBe(0);
        game.daemon.active = null;
        expect(look()).toBe(0);
        expect(look()).toBe(1);
    });

    it('SETTINGS-910: is never opened, and the player is told how to launch it through Mabel', () => {
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(direct);
        expect(opened).toEqual([]);
        expect(notices).toEqual([
            'Launch Ocarina of Time through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command%',
        ]);
    });

    it('SETTINGS-75: a blocked game is never opened, and the player is told it is blocked, not how to launch it', () => {
        matchOf = (_pid, plugins) => (plugins.includes(plugin) ? { plugin } : {});
        const { direct, notices } = setup({
            bridge: false,
            wrappers: [],
            pids: ['50'],
            blocked: true,
        });
        direct.pollTick();
        expect(opened).toEqual([]);
        expect(notices).toEqual(['Not read: Ocarina of Time is blocked in Settings.']);
    });

    it('SETTINGS-105: a never-readable program a plugin names is never opened, and the player is told with its cleaned name only', () => {
        matchOf = pid => (pid === 50 ? { refused: true, refusedProgram: 'firefox' } : {});
        const { direct, notices, lines } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        direct.pollTick();
        expect(opened).toEqual([]);
        expect(notices).toEqual(['Not read: firefox is never read by Mabel.']);
        expect(lines.join('\n')).not.toContain('firefox --');
    });

    it('SETTINGS-104: a refused process does not stop the scan: a game after it is still named', () => {
        matchOf = pid => (pid === 50 ? { refused: true, refusedProgram: 'steam.exe' } : { plugin });
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50', '60'] });
        tree[60] = [1, 600];
        lookTwice(direct);
        expect(notices[0]).toMatch(/^Launch Ocarina of Time through Mabel/);
    });

    it('SETTINGS-78: with the block file damaged the notice says that, not that the game is blocked', () => {
        matchOf = (_pid, plugins) => (plugins.includes(plugin) ? { plugin } : {});
        const { direct, notices } = setup({
            bridge: false,
            wrappers: [],
            pids: ['50'],
            blocked: true,
            blocksProblem: "Can't read what you blocked Mabel from reading: damaged",
        });
        direct.pollTick();
        expect(notices).toEqual([
            "Not read: Ocarina of Time. Can't read what you blocked Mabel from reading: damaged.",
        ]);
    });

    it('OSPROC-18, 19: a later look does not read a program found to be nothing again, but does when its id is reused', () => {
        const fullLooks: number[] = [];
        matchOf = pid => {
            fullLooks.push(pid);
            return {};
        };
        vi.spyOn(fs, 'readlinkSync').mockReturnValue('/usr/bin/sleep');
        const { direct } = setup({ bridge: false, wrappers: [], pids: ['50', '60'] });
        tree[60] = [1, 600];
        for (let look = 0; look < 3; look++) {
            direct.pollTick();
            vi.advanceTimersByTime(1300);
        }
        /* each program is asked once about the switched-on sources and once about the blocked ones */
        expect(fullLooks).toEqual([50, 50, 60, 60]);
        tree[50] = [1, 501];
        direct.pollTick();
        expect(fullLooks).toEqual([50, 50, 60, 60, 50, 50]);
    });

    it('names the N64 launcher for an emulated game', () => {
        match = { plugin, console: { platform: n64Platform } };
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(direct);
        expect(notices[0]).toMatch(/use ~\/\.local\/bin\/n64-mabel\)$/);
    });

    it('names the PS1 launcher for an emulated PlayStation game', () => {
        match = { plugin, console: { platform: psxPlatform } };
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(direct);
        expect(notices[0]).toMatch(
            /\(for ChimeraOS's PS1 launcher, use ~\/\.local\/bin\/ps1-mabel\)$/,
        );
    });

    it.each([
        [
            'a build no plugin reads',
            { unsupportedDetail: 'x.exe (buildId 1 not in table)' },
            'x.exe (buildId 1 not in table)',
        ],
    ])('reports %s as before', (_, found, want) => {
        match = found;
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        direct.pollTick();
        expect(notices).toEqual([want]);
    });

    it("SHELL-37: with nothing to read it says nothing, so it can't wipe another reader's notice; its own is taken back by its own words", () => {
        match = { unsupportedDetail: 'x.exe (buildId 1 not in table)' };
        const { direct, notices, onlyIfs } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        direct.pollTick();
        match = {};
        vi.advanceTimersByTime(60_000);
        direct.pollTick();
        vi.advanceTimersByTime(60_000);
        direct.pollTick();
        expect(notices).toEqual(['x.exe (buildId 1 not in table)', null]);
        expect(onlyIfs).toEqual([undefined, 'x.exe (buildId 1 not in table)']);
    });

    it("SHELL-37: with nothing found and nothing said by this scan, no one else's notice is taken down", () => {
        match = {};
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        direct.pollTick();
        vi.advanceTimersByTime(60_000);
        direct.pollTick();
        expect(notices).toEqual([]);
    });

    it('SHELL-37: a known game in an unchecked build is reported with its game and build id beside the line', () => {
        match = {
            unsupportedDetail: 'soh.elf (buildId abc not in verified offset table)',
            unsupportedVersion: { gameId: 'oot', buildId: 'abc' },
        };
        const { direct, notices, versions } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        direct.pollTick();
        expect(notices).toEqual(['soh.elf (buildId abc not in verified offset table)']);
        expect(versions).toEqual([{ gameId: 'oot', buildId: 'abc' }]);
    });

    it('is reported while a wrapper is connected, if it runs outside every wrapper', () => {
        const { direct, notices } = setup({
            bridge: true,
            wrappers: [wrapper],
            pids: ['40', '50'],
        });
        lookTwice(direct);
        expect(opened).toEqual([]);
        expect(notices).toEqual([expect.stringMatching(/^Launch Ocarina of Time through Mabel/)]);
    });

    it("leaves a connected wrapper's own game, and its reports, to the wrapper", () => {
        const { direct, notices } = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        lookTwice(direct);
        match = { unsupportedDetail: 'x.exe (buildId 1 not in table)' };
        vi.advanceTimersByTime(2000);
        setup({ bridge: true, wrappers: [wrapper], pids: ['50'] });
        lookTwice(direct);
        expect(notices).toEqual([]);
    });

    it('is named over a build no plugin reads, wherever it is in /proc', () => {
        matchOf = pid => (pid === 45 ? { unsupportedDetail: 'x.exe (buildId 1)' } : { plugin });
        tree[45] = [1, 450];
        const s = setup({ bridge: false, wrappers: [], pids: ['45', '50'] });
        lookTwice(s.direct);
        expect(s.notices).toEqual([expect.stringMatching(/^Launch Ocarina of Time/)]);
    });

    it('clears its own notice once the game is relaunched through a wrapper', () => {
        const s = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(s.direct);
        s.daemon.bridge = true;
        s.daemon.wrappers = [wrapper];
        s.daemon.pids = ['40'];
        vi.advanceTimersByTime(2000);
        lookTwice(s.direct);
        vi.advanceTimersByTime(2000);
        lookTwice(s.direct);
        expect(s.notices).toEqual([expect.stringMatching(/^Launch Ocarina of Time/), null]);
    });

    it("isn't claimed while a wrapper that never introduced itself may have launched it", () => {
        const s = setup({ bridge: true, wrappers: [], pids: ['50'], unintroduced: true });
        lookTwice(s.direct);
        expect(s.notices).toEqual([]);
    });

    it("says the scan failed, rather than leave an old notice up, when /proc can't be read", () => {
        const s = setup({ bridge: false, wrappers: [], pids: ['50'] });
        vi.mocked(fs.readdirSync).mockImplementation(() => {
            throw new Error('EACCES');
        });
        s.direct.pollTick();
        expect(s.notices).toEqual(["Mabel couldn't check the running games: EACCES"]);
    });

    it('says nothing while a game streams', () => {
        const { direct, notices } = setup({
            bridge: false,
            wrappers: [],
            pids: ['50'],
            active: 'oot',
        });
        lookTwice(direct);
        expect(notices).toEqual([]);
    });

    it("isn't filled into a wrapper's state, even when it matches the wrapper's game", () => {
        const { direct } = setup({ bridge: true, wrappers: [wrapper], pids: ['50'] });
        expect(direct.enrich('oot', wrapperState)).toBe(wrapperState);
        expect(opened).toEqual([]);
    });
});

describe('a process whose path the system refuses (SETTINGS-530 to 535)', () => {
    /* what it would match if its path could be read: a game that must still never be opened */
    beforeEach(() => {
        pathRefused.add(50);
    });

    it('SETTINGS-532, 533: a game its command line names is told how to launch it, and never opened', () => {
        commandLineGame = pid => (pid === 50 ? { plugin } : null);
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(direct);
        expect(opened).toEqual([]);
        expect(notices).toEqual([
            'Launch Ocarina of Time through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command%',
        ]);
    });

    it("SETTINGS-533: the notice carries the platform's own launcher hint", () => {
        commandLineGame = pid =>
            pid === 50 ? { plugin, launcherHint: n64Platform.launcherHint } : null;
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(direct);
        expect(notices).toEqual([
            `Launch Ocarina of Time through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command% (for ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel)`,
        ]);
    });

    it('SETTINGS-533: a blocked game is told it is blocked, not how to launch it', () => {
        commandLineGame = (pid, plugins) =>
            pid === 50 && plugins.includes(plugin) ? { plugin } : null;
        const { direct, notices } = setup({
            bridge: false,
            wrappers: [],
            pids: ['50'],
            blocked: true,
        });
        direct.pollTick();
        expect(opened).toEqual([]);
        expect(notices).toEqual(['Not read: Ocarina of Time is blocked in Settings.']);
    });

    it('SETTINGS-530: a refused process nothing names says nothing, and the scan goes on to the next', () => {
        commandLineGame = pid => (pid === 60 ? { plugin } : null);
        tree[60] = [1, 600];
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50', '60'] });
        lookTwice(direct);
        expect(opened).toEqual([]);
        expect(notices).toEqual([expect.stringMatching(/^Launch Ocarina of Time through/)]);
        const alone = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(alone.direct);
        expect(alone.notices).toEqual([]);
    });

    it("SETTINGS-531: a refused process is never attached to, though it would match the wrapper's game", () => {
        pathRefused.add(40);
        commandLineGame = () => ({ plugin });
        const { direct } = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        expect(direct.enrich('oot', wrapperState)).toBe(wrapperState);
        expect(opened).toEqual([]);
    });
});

describe('a process whose read fails with another system code (SETTINGS-530, 531)', () => {
    beforeEach(() => {
        unreadable.add(50);
        /* what its command line would say, were it asked: a notice may never come of it */
        commandLineGame = pid => (pid === 50 ? { plugin } : null);
    });

    it('SETTINGS-530: says nothing, though its command line names a game', () => {
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50'] });
        lookTwice(direct);
        expect(notices).toEqual([]);
        expect(opened).toEqual([]);
    });

    it('SETTINGS-530: the scan goes on to the next process, which is a game', () => {
        tree[60] = [1, 600];
        matchOf = pid => (pid === 60 ? { plugin } : {});
        const { direct, notices } = setup({ bridge: false, wrappers: [], pids: ['50', '60'] });
        lookTwice(direct);
        expect(notices).toEqual([expect.stringMatching(/^Launch Ocarina of Time through/)]);
    });

    it("SETTINGS-531: is never attached to, though it would match the wrapper's game, and the next descendant is", async () => {
        unreadable.add(40);
        const alone = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        expect(await enriched(alone.direct)).toBe(wrapperState);
        expect(opened).toEqual([]);
        tree[41] = [20, 410];
        const both = setup({ bridge: true, wrappers: [wrapper], pids: ['40', '41'] });
        expect(await enriched(both.direct)).toEqual(fresh);
        expect(opened).toEqual([41]);
    });
});

/* The plugin is opened before the game's memory (PLUGINLOAD-04), so a session is made at the
 * first state after the open settles: `enriched` is that first state, then the one that is filled. */
async function enriched(direct: ReturnType<typeof setup>['direct']) {
    direct.enrich('oot', wrapperState);
    await settle();
    return direct.enrich('oot', wrapperState);
}

describe("filling a wrapper's state from its own game", () => {
    it('reads the game descended from the connected wrapper', async () => {
        const { direct, lines } = setup({ bridge: true, wrappers: [wrapper], pids: ['50', '40'] });
        expect(await enriched(direct)).toEqual(fresh);
        expect(opened).toEqual([40]);
        expect(lines).toEqual(["Attached directly to oot (PID 40) to fill its wrapper's stats"]);
    });

    it("never opens Mabel's own launch wrapper, which carries the ROM and RAM copies", async () => {
        await enriched(setup({ bridge: true, wrappers: [wrapper], pids: ['103', '40'] }).direct);
        expect(opened).toEqual([40]);
    });

    it('tries the next descendant when one fails to open', async () => {
        failsToOpen = new Set([40]);
        tree[41] = [20, 410];
        const { direct } = setup({ bridge: true, wrappers: [wrapper], pids: ['40', '41'] });
        expect(await enriched(direct)).toEqual(fresh);
        expect(opened).toEqual([40, 41]);
    });

    it('REPORTS-66: within the rest after a read it fills from that read, and reads again once it is over', async () => {
        const { direct } = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        const rest = vi.spyOn(direct.pace, 'restMs');
        expect(await enriched(direct)).toEqual(fresh);
        expect(reads).toBe(1);
        rest.mockReturnValue(900);
        expect(direct.enrich('oot', wrapperState)).toEqual(fresh);
        expect(reads).toBe(1);
        rest.mockReturnValue(0);
        expect(direct.enrich('oot', wrapperState)).toEqual(fresh);
        expect(reads).toBe(2);
    });

    it.each<[string, (s: ReturnType<typeof setup>) => void]>([
        ['its wrapper disconnects', s => (s.daemon.wrappers = [])],
        ['its wrapper exits and the game is reparented', () => (tree[40] = [10, 400])],
        ['its pid is reused by another process', () => (tree[40] = [20, 401])],
    ])('stops reading when %s', async (_, change) => {
        const s = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        expect(await enriched(s.direct)).toEqual(fresh);
        change(s);
        expect(s.direct.enrich('oot', wrapperState)).toBe(wrapperState);
    });

    it("keeps the wrapper's state, reading nothing, when descent can't be proved", async () => {
        tree = { 1: [0, 1], 40: [41, 400], 41: [40, 410] };
        const s = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        expect(await enriched(s.direct)).toBe(wrapperState);
        expect(opened).toEqual([]);
    });

    it('drops its session when descent stops being provable, and keeps the state', async () => {
        const s = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        expect(await enriched(s.direct)).toEqual(fresh);
        tree[40] = [41, 400];
        tree[41] = [40, 410];
        expect(s.direct.enrich('oot', wrapperState)).toBe(wrapperState);
        expect(closed).toEqual([40]);
    });

    it('drops a session once no wrapper is connected', async () => {
        const s = setup({ bridge: true, wrappers: [wrapper], pids: ['40'] });
        await enriched(s.direct);
        s.daemon.bridge = false;
        s.daemon.wrappers = [];
        s.direct.pollTick();
        /* closed at once, not left open until a wrapper next sends state */
        expect(closed).toEqual([40]);
        s.daemon.bridge = true;
        expect(s.direct.enrich('oot', wrapperState)).toBe(wrapperState);
    });
});

describe('PLUGINLOAD-04: the direct attach opens the plugin before the game’s memory', () => {
    /* the gate it asks twice is the plugin's own switch (`waitsToRestart`) */
    const gated = (off: () => boolean = () => false): PinnedSource => ({
        ...plugin,
        switchedOff: () => {
            calls.push('gate');
            return off() ? { retryInMs: 60_000 } : null;
        },
    });
    const wrapped = { bridge: true, wrappers: [wrapper], pids: ['40'] };

    it('PLUGINLOAD-04: the calls come in the order gate, open, gate, openMemory, createSession', async () => {
        const opener = new FakeOpener(() => calls.push('open'));
        const source = gated();
        match = { plugin: source };
        const { direct } = setup({ ...wrapped, plugin: source, opener });
        await enriched(direct);
        expect(opener.asked).toEqual(['p']);
        expect(calls).toEqual(['gate', 'open', 'gate', 'openMemory', 'createSession']);
    });

    it('PLUGINLOAD-04: a plugin switched off during the open is never opened for reading', async () => {
        let off = false;
        const source = gated(() => off);
        const opener = new FakeOpener(() => (off = true));
        match = { plugin: source };
        const { direct } = setup({ ...wrapped, plugin: source, opener });
        expect(await enriched(direct)).toBe(wrapperState);
        expect(opener.asked).toEqual(['p']);
        expect(opened).toEqual([]);
    });

    it('PLUGINLOAD-04: a plugin the cog switches off during the open is never opened for reading', async () => {
        const source = gated();
        match = { plugin: source };
        const opener = new FakeOpener();
        const { direct } = setup({ ...wrapped, plugin: source, opener });
        direct.enrich('oot', wrapperState);
        direct.setPlugins([]);
        await settle();
        expect(opener.asked).toEqual(['p']);
        expect(opened).toEqual([]);
    });

    it('PLUGINLOAD-04: a pid that is another process by the time the open ends is never opened for reading', async () => {
        const opener = new FakeOpener(() => (tree[40] = [20, 401]));
        match = { plugin };
        const { direct } = setup({ ...wrapped, opener });
        expect(await enriched(direct)).toBe(wrapperState);
        expect(opener.asked).toEqual(['p']);
        expect(opened).toEqual([]);
    });

    it('REPORTS-28: what follows the open, the memory and the session, runs under the name of the scan', async () => {
        const { direct } = setup({ ...wrapped });
        const run = vi.spyOn(daemonLoop, 'run').mockImplementation((name, task) => {
            calls.push(`in:${name}`);
            try {
                return task();
            } finally {
                calls.push(`out:${name}`);
            }
        });
        try {
            await enriched(direct);
        } finally {
            run.mockRestore();
        }
        expect(calls).toEqual([
            'in:process scan',
            'openMemory',
            'createSession',
            'out:process scan',
        ]);
    });

    it('PLUGINLOAD-04: a wrapper that disconnects during the open leaves its game unopened', async () => {
        const wrappers = [wrapper];
        const opener = new FakeOpener(() => wrappers.splice(0));
        match = { plugin };
        const { direct } = setup({ bridge: true, wrappers, pids: ['40'], opener });
        expect(await enriched(direct)).toBe(wrapperState);
        expect(opener.asked).toEqual(['p']);
        expect(opened).toEqual([]);
    });

    it('PLUGINLOAD-04, PLUGINLOAD-05: a program that matches no game, or another game, opens no plugin', async () => {
        const opener = new FakeOpener();
        match = {};
        await enriched(setup({ ...wrapped, opener }).direct);
        match = { plugin: { ...plugin, gameId: 'other' } };
        await enriched(setup({ ...wrapped, opener }).direct);
        expect(opener.asked).toEqual([]);
    });
});

describe('launchThroughMabel', () => {
    const steam = 'in Steam, set its launch options to ~/.local/bin/mabel run -- %command%';
    it('shows the Steam launch option', () => {
        expect(launchThroughMabel('Perfect Dark')).toBe(
            `Launch Perfect Dark through Mabel to read it: ${steam}`,
        );
    });

    it("names the console's own launcher wrapper for an emulated game", () => {
        expect(launchThroughMabel('Mario Tennis', n64Platform.launcherHint)).toBe(
            `Launch Mario Tennis through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command% (for ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel)`,
        );
        expect(launchThroughMabel('Chrono Cross', psxPlatform.launcherHint)).toBe(
            `Launch Chrono Cross through Mabel to read it: ${steam} (for ChimeraOS's PS1 launcher, use ~/.local/bin/ps1-mabel)`,
        );
    });
});

describe('isMabelProcess', () => {
    const FLAG = '--max-semi-space-size=4';
    it.each([
        ['a launch wrapper', ['node', '/x/mabel.mjs', 'run', '--', 'emu', 'g.z64'], true],
        ['the emulator', ['emu', 'g.z64'], false],
        ['another node script', ['node', '/y/other.mjs', 'g.z64'], false],
        ['one started with its memory flag', ['node', FLAG, '/x/mabel.mjs', 'run'], true],
        ['one started with another value of it', ['node', `${FLAG}0`, '/x/mabel.mjs'], true],
        ['another script with that flag', ['node', FLAG, '/y/other.mjs', '/x/mabel.mjs'], false],
        ['one with another flag', ['node', '--inspect', '/x/mabel.mjs'], false],
        ['one with an unknown flag and its value', ['node', '--x', 'y', '/x/mabel.mjs'], false],
        ['our script only loaded first', ['node', '-r', '/x/mabel.mjs', '/y/other.mjs'], false],
        ['our script as the last value', ['node', '--import', '/x/mabel.mjs'], false],
        ['another program with -C', ['tar', '-C', '/y', '/x/mabel.mjs'], false],
        ['another program with our flag', ['emu', FLAG, '/x/mabel.mjs'], false],
        ['a program given the script as a later argument', ['emu', 'g', '/x/mabel.mjs'], false],
        ['the flag alone', ['node', FLAG], false],
        ['no arguments', [], false],
    ])('tells %s apart', (_, args, expected) => {
        expect(isMabelProcess(args, '/x/mabel.mjs')).toBe(expected);
    });

    it.each([
        ...['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file'],
        ...['--env-file-if-exists', '-C', '--conditions', '--disable-warning', '--inspect-port'],
    ])('SETTINGS-104: knows a wrapper past %s and its value, beside the memory flag', option => {
        for (const options of [
            [option, 'value'],
            [FLAG, option, 'value'],
            [option, 'value', FLAG],
        ]) {
            const args = ['/x/node/bin/node', ...options];
            const game = ['run', '--', 'emu', 'g.z64'];
            expect(isMabelProcess([...args, '/x/mabel.mjs', ...game], '/x/mabel.mjs')).toBe(true);
            expect(isMabelProcess([...args, '/y/other.mjs', '/x/mabel.mjs'], '/x/mabel.mjs')).toBe(
                false,
            );
        }
    });
    it('knows nothing is Mabel when its own script is unknown', () => {
        expect(isMabelProcess(['node', '/x/mabel.mjs'], undefined)).toBe(false);
    });
});
