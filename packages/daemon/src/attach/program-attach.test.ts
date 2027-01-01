import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PluginManifest } from '@mabelguide/sdk';
import type { GameState } from '@mabelguide/sdk';
import type { GameMemory, PluginSession } from '@mabelguide/sdk/plugin';
import { switchedOffSource } from '../testing/switched-off-source.js';
import { gameOpener, programOpener } from '@mabelguide/sources';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import type { PinnedSource } from '../config/build-pins.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import { manifestOf } from '../testing/consent.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { fakePe } from '../../../sources/src/testing/fake-pe.js';
import {
    gameRig,
    GAME_BUILD,
    GAME_FILE,
    GAME_PATH,
    HEAP,
    START,
} from '../testing/windows-game-rig.js';
import { ConsentDesk } from './consent-desk.js';
import { readingHooks } from './consent-wiring.js';
import { ReadingNow } from './reading-now.js';
import { ProgramAttach, type ProgramAccess } from './program-attach.js';
import { PROCESS_LOOK_MS } from './process-attach.js';
import { ReadingConsents } from './reading-consents.js';
import { openIdentified } from './windows-game-open.js';
import { identifyProgram } from './windows-program-identity.js';
import type { WindowsProgram } from './windows-programs.js';

/* The reader of a PC game on Windows (WINGAME-05 to 08, 10, 19): identified once per run, asked
 * about, read only after Allow, and nothing is read once the answer is taken away. */

const HOME = 'C:\\Users\\Bob';
let dir = '';
beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-prog-attach-')));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const entry = {
    pluginId: 'a',
    gameId: 'g',
    exeName: 'soh.exe',
    buildId: GAME_BUILD,
    sha256: createHash('sha256').update(GAME_FILE).digest('hex'),
} as WindowsProgram;

const pc = gameFolderRoots(
    HOME,
    () => {},
    windowsHost({}, fakeDisk({ folders: [`${HOME}\\Games\\SoH`] })),
);
const manifest = (builds = [GAME_BUILD]): PluginManifest =>
    manifestOf({ id: 'a', builds: builds.map(id => ({ id, name: `Build ${id}` })) });

interface RigOptions {
    file?: Buffer;
    /** what reading the program's file gives, in place of `file` (a scanner holding it) */
    read?: () => Buffer | { success: false; kind: 'unreadable' };
    /** the plugin declines to start this many times first (a game still loading) */
    declines?: number;
    /** the plugin read with, made from the rig's own */
    source?: (own: PinnedSource) => PinnedSource;
    /** the opener the reader asks (a test counts or interferes there) */
    opener?: FakeOpener;
}

function rig(opts: RigOptions = {}) {
    const file = opts.file ?? GAME_FILE;
    let declines = opts.declines ?? 0;
    const reading = new ReadingNow(() => 0);
    const game = gameRig();
    const loaded = { manifest: manifest(), blocked: new Set<string>() };
    const consents = new ReadingConsents(dir, () => {});
    const unread: string[] = [];
    const ingested: string[] = [];
    const notices: Array<string | null> = [];
    const found: unknown[] = [];
    const onlyIf: Array<string | undefined> = [];
    const sessions = { opened: 0, closed: 0, commandLines: [] as Array<readonly string[]> };
    let attach: ProgramAttach | null = null;
    const desk = new ConsentDesk({
        consents,
        blocks: {
            now: () => ({
                kind: 'ok',
                games: loaded.blocked,
                folders: new Set<string>(),
                liveOff: new Set<string>(),
                filesAgain: new Set<string>(),
                heldLive: new Set<string>(),
                heldAssets: new Set<string>(),
                noMaps: new Set<string>(),
            }),
        },
        plugins: () => [loaded],
        pc: () => pc,
        exePathOf: () => ({ kind: 'gone' }),
        log: () => {},
        say: () => {},
        ...readingHooks(reading, gameId => {
            unread.push(gameId);
            attach?.unread(gameId);
        }),
    });
    const identifying = programOpener(game.k32);
    const opening = gameOpener(game.k32);
    let identifications = 0;
    const access: ProgramAccess = {
        list: () => game.processes,
        identify: candidate => {
            identifications++;
            return identifyProgram(
                identifying,
                candidate,
                { pc, ownNode: 'c:\\gs\\node.exe' },
                () => (opts.read ? opts.read() : file),
            );
        },
        open: found => openIdentified(opening, found),
        refusalText: (exeName, refusal) => `${exeName} refused: ${refusal.refused}`,
    };
    const own: PinnedSource = {
        gameId: 'g',
        pluginId: 'a',
        releasePinned: true,
        stateSchemaVersion: 1,
        capabilities: ['location'],
        supportedBuildIds: new Map(),
        executableHints: [],
        pins: new Map(),
        createSession: (memory: GameMemory) => {
            if (declines-- > 0) return null;
            sessions.opened++;
            sessions.commandLines.push(memory.commandLine);
            return {
                poll: () =>
                    memory.read(HEAP, 4)
                        ? ({ area: 'x' } as unknown as NonNullable<
                              ReturnType<PluginSession['poll']>
                          >)
                        : null,
                close: () => void sessions.closed++,
            };
        },
    };
    const plugin = opts.source?.(own) ?? own;
    let clock = 0;
    attach = new ProgramAttach(
        {
            reportUnsupported: (notice, only, version) => {
                notices.push(notice);
                onlyIf.push(only);
                found.push(version);
            },
            ingestGameState: gameId => void ingested.push(`state ${gameId}`),
            ingestGameStopped: gameId => void ingested.push(`stopped ${gameId}`),
            readingNow: {
                begin: (gameId, info) => reading.begin(gameId, info),
                end: gameId => {
                    reading.end(gameId);
                    ingested.push(`end ${gameId}`);
                },
            },
        },
        desk,
        [plugin],
        {
            opener: opts.opener ?? new FakeOpener(),
            access,
            programs: [entry],
            ownPid: 1,
            log: () => {},
            now: () => clock,
        },
    );
    const live = attach;
    const step = async () => {
        clock += PROCESS_LOOK_MS;
        await live.tick();
    };
    const allow = () => {
        const [prompt] = desk.stateFor({ canChange: true }).prompts;
        if (!prompt) throw new Error('no prompt');
        desk.answer(prompt.promptId, 'allow');
    };
    return {
        game,
        reading,
        desk,
        consents,
        loaded,
        attach: live,
        step,
        allow,
        unread,
        ingested,
        found,
        onlyIf,
        notices,
        sessions,
        identifications: () => identifications,
        plugin,
    };
}
const rightsOf = (r: ReturnType<typeof rig>) => r.game.log.opened.map(o => o.access);
const LIMITED = 0x1000;
const READING = 0x0410;

describe('WINGAME-05, WINGAME-10: nothing is read before Allow, and a run is identified once', () => {
    it('WINGAME-10: before Allow the program is asked about and opened with the limited right only', async () => {
        const r = rig();
        await r.step();
        await r.step();
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.game.log.reads).toBe(0);
        expect(r.desk.stateFor({ canChange: true }).prompts[0]?.started).toBe('found-running');
        expect(r.attach.streaming).toBe(false);
    });

    it('WINGAME-05: a run is identified once, however many looks follow', async () => {
        const r = rig();
        for (let i = 0; i < 5; i++) await r.step();
        expect(r.identifications()).toBe(1);
    });

    it('WINGAME-05: a program that left is let go, and the same name again is identified again', async () => {
        const r = rig();
        await r.step();
        const gone = r.game.processes.splice(1, 1);
        await r.step();
        expect(r.game.log.closed.length).toBe(1);
        r.game.processes.push(...gone);
        await r.step();
        expect(r.identifications()).toBe(2);
    });

    it('WINGAME-07, 19: after Allow the run is opened for reading, a session starts with no command line, and a state is taken', async () => {
        const r = rig();
        await r.step();
        r.allow();
        await r.step();
        expect(rightsOf(r)).toEqual([LIMITED, READING]);
        expect(r.attach.streaming).toBe(true);
        expect(r.sessions.commandLines).toEqual([[]]);
        await r.step();
        expect(r.ingested).toContain('state g');
    });

    it('REPORTS-54: a plugin switched off as it starts is no decline, and nothing is opened until it may restart', async () => {
        let off: { retryInMs: number } | null = null;
        let stalls = 2;
        const r = rig({
            source: own => ({
                ...own,
                switchedOff: () => off,
                createSession: memory => {
                    /* the first stall may restart at once, the next has to wait (REPORTS-55) */
                    if (stalls > 0) {
                        off = { retryInMs: --stalls === 0 ? 60_000 : 0 };
                        return null;
                    }
                    off = null;
                    return own.createSession(memory);
                },
            }),
        });
        await r.step();
        r.allow();
        for (let i = 0; i < 20; i++) await r.step();
        expect(rightsOf(r)).toEqual([LIMITED, READING, READING]);
        expect(r.notices.filter(n => n !== null)).toEqual([]);
        off = { retryInMs: 0 };
        await r.step();
        expect(r.attach.streaming).toBe(true);
    });

    it('REPORTS-53, 54: a plugin switched off is read again once it may restart, on the open program, the game never said to have stopped', async () => {
        let off: ReturnType<typeof switchedOffSource> | undefined;
        const r = rig({
            source: own => (off = switchedOffSource(own, { locationId: 'x' } as GameState)).plugin,
        });
        await r.step();
        r.allow();
        await r.step();
        await r.step();
        expect(r.ingested).toEqual(['state g']);
        off?.switchOff(60_000);
        for (let i = 0; i < 5; i++) await r.step();
        expect(off?.counts).toEqual({ opened: 1, closed: 0, polled: 1 });
        off?.allow();
        await r.step();
        expect(r.ingested).toEqual(['state g', 'state g']);
        expect(off?.counts).toEqual({ opened: 2, closed: 1, polled: 2 });
        expect(rightsOf(r)).toEqual([LIMITED, READING]);
    });

    it('WINGAME-07: a program running as administrator is said from the read open', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.administrator = true;
        await r.step();
        expect(r.notices.at(-1)).toBe('g: soh.exe refused: access-denied');
        expect(r.attach.streaming).toBe(false);
        await r.step();
        expect(rightsOf(r).filter(a => a === READING)).toHaveLength(1);
    });

    it('WINGAME-10: another run of the program (started again) is not read on the old answer', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.startTime += 1n;
        await r.step();
        expect(r.attach.streaming).toBe(false);
        expect(r.sessions.opened).toBe(0);
    });

    it.each([
        ['one with no releasePinned at all', { releasePinned: undefined }],
        ['one pinned for another plugin id', { pluginId: 'other' }],
        ['one pinned for another game', { gameId: 'h' }],
    ])('WINGAME-02: %s is never asked about', async (_name, change) => {
        const r = rig();
        r.attach.setPlugins([{ ...r.plugin, ...change }]);
        await r.step();
        await r.step();
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        expect(r.attach.streaming).toBe(false);
    });

    it('WINGAME-02: a plugin that is not this release’s pinned one is never asked about', async () => {
        const r = rig();
        r.attach.setPlugins([{ ...r.plugin, releasePinned: false }]);
        await r.step();
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });
});

describe('WINGAME-06: a build the list does not have is the unchecked-version screen', () => {
    it('WINGAME-06: the game and the build id are reported, once, and taken back when the program leaves', async () => {
        const other = 'c'.repeat(32);
        const r = rig({ file: fakePe(other) });
        await r.step();
        await r.step();
        expect(r.found).toEqual([{ gameId: 'g', buildId: other }]);
        expect(r.notices).toEqual(["soh.exe: a version Mabel hasn't checked"]);
        expect(rightsOf(r)).toEqual([LIMITED]);
        r.game.processes.splice(1, 1);
        await r.step();
        expect(r.notices.at(-1)).toBeNull();
        expect(r.attach.streaming).toBe(false);
    });
});

describe('review of #726: a run, its question, and what is listed as read', () => {
    const second = (r: ReturnType<typeof rig>) => {
        r.game.game.pids.add(701);
        r.game.processes.push({ pid: 701, parentPid: 1, exeName: 'soh.exe' });
    };

    it('WINGAME-12: a question goes when its program quits unanswered, so no Allow is kept for it', async () => {
        const r = rig();
        await r.step();
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
        r.game.processes.splice(1, 1);
        await r.step();
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('WINGAME-12: two copies of one game put one question, which stays put and keeps its Not now', async () => {
        const r = rig();
        second(r);
        await r.step();
        const [first] = r.desk.stateFor({ canChange: true }).prompts;
        await r.step();
        await r.step();
        expect(r.desk.stateFor({ canChange: true }).prompts.map(p => p.promptId)).toEqual([
            first?.promptId,
        ]);
        r.desk.answer(first?.promptId ?? '', 'not-now');
        await r.step();
        await r.step();
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('WINGAME-13: it is listed as read only once the program’s memory is open, and not after it ends', async () => {
        const r = rig();
        await r.step();
        r.allow();
        expect(r.reading.list()).toEqual([]);
        await r.step();
        expect(r.reading.list().map(x => [x.gameId, x.how])).toEqual([['g', "program's memory"]]);
        r.game.game.exited = true;
        await r.step();
        expect(r.reading.list()).toEqual([]);
    });

    it('WINGAME-13: a refused open (run as administrator) is never listed', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.administrator = true;
        await r.step();
        expect(r.reading.list()).toEqual([]);
    });

    it('WINGAME-13: the notice for a refused open goes when its program leaves, and no other reader’s does', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.administrator = true;
        await r.step();
        expect(r.notices.at(-1)).toMatch(/access-denied/);
        r.game.processes.splice(1, 1);
        await r.step();
        expect(r.notices.at(-1)).toBeNull();
        expect(r.onlyIf.at(-1)).toMatch(/access-denied/);
    });

    it('WINGAME-07: a plugin that declines to start is tried again, and said only after several tries', async () => {
        const r = rig({ declines: 2 });
        await r.step();
        r.allow();
        await r.step();
        expect(r.attach.streaming).toBe(false);
        expect(r.notices).toEqual([]);
        await r.step();
        await r.step();
        expect(r.attach.streaming).toBe(true);
    });

    it('WINGAME-25: a plugin that never starts is said after five looks, and is still tried at the next', async () => {
        const stuck = rig({ declines: 6 });
        await stuck.step();
        stuck.allow();
        for (let i = 0; i < 4; i++) await stuck.step();
        expect(stuck.notices).toEqual([]);
        await stuck.step();
        expect(stuck.notices.at(-1)).toMatch(/plugin did not start/);
        expect(stuck.attach.streaming).toBe(false);
        /* the sixth look still declines, the seventh starts it, and the notice goes */
        await stuck.step();
        await stuck.step();
        expect(stuck.attach.streaming).toBe(true);
        expect(stuck.notices.at(-1)).toBeNull();
        expect(stuck.sessions.opened).toBe(1);
    });

    it('WINGAME-05: a program file that can’t be read for a moment is tried again, up to a limit', async () => {
        let calls = 0;
        const r = rig({
            read: () => (++calls < 3 ? { success: false, kind: 'unreadable' } : GAME_FILE),
        });
        await r.step();
        await r.step();
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        await r.step();
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
        const never = rig({ read: () => ({ success: false, kind: 'unreadable' }) });
        for (let i = 0; i < 6; i++) await never.step();
        expect(never.identifications()).toBe(3);
    });

    it('GAMEDIR-43: a run that changes while it is being opened takes its question, and its folder, with it', async () => {
        const r = rig();
        await r.step();
        r.allow();
        const run = {
            gameId: 'g',
            pid: 700,
            buildId: GAME_BUILD,
            startTime: String(r.game.game.startTime),
            path: GAME_PATH,
        };
        r.game.game.startTime += 1n;
        await r.step();
        expect(r.desk.mayReadRun(run)).toBe(false);
    });

    it.each([
        ['gone', (r: ReturnType<typeof rig>) => r.game.game.pids.delete(700)],
        ['changed', (r: ReturnType<typeof rig>) => void (r.game.game.startTime += 1n)],
    ])(
        'WINGAME-24: a run that ends while it is being opened (%s) takes its question with it',
        async (_why, end) => {
            const r = rig();
            await r.step();
            r.allow();
            end(r);
            await r.step();
            expect(r.attach.streaming).toBe(false);
            /* the Allow went with the question: this run is no longer one that may be read */
            const run = {
                gameId: 'g',
                pid: 700,
                buildId: GAME_BUILD,
                startTime: String(START),
                path: GAME_PATH,
            };
            expect(r.desk.mayReadRun(run)).toBe(false);
        },
    );

    it('WINGAME-24: a copy that can’t be read (run as administrator) gives up the game’s one slot, so a second copy that can is read', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.readFails.set(700, 5);
        r.game.game.pids.add(701);
        r.game.processes.push({ pid: 701, parentPid: 1, exeName: 'soh.exe' });
        await r.step();
        expect(r.attach.streaming).toBe(true);
        expect(r.reading.list().map(x => x.pid)).toEqual([701]);
    });

    it('WINGAME-25: one failed answer when the program is opened is tried again, as identifying is', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.readFails.set(700, 6);
        await r.step();
        expect(r.notices).toEqual([]);
        r.game.game.readFails.delete(700);
        await r.step();
        expect(r.attach.streaming).toBe(true);
    });

    it('WINGAME-25: three failed answers in a row are said', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.readFails.set(700, 6);
        for (let i = 0; i < 2; i++) await r.step();
        expect(r.notices).toEqual([]);
        await r.step();
        expect(r.notices.at(-1)).toMatch(/refused: failed/);
    });

    it('WINGAME-25: failed answers that are not in a row are not counted together, so a game that is loading is not given up on', async () => {
        const r = rig({ declines: 2 });
        await r.step();
        r.allow();
        for (let round = 0; round < 3; round++) {
            r.game.game.readFails.set(700, 6);
            await r.step();
            r.game.game.readFails.delete(700);
            await r.step();
        }
        expect(r.notices).toEqual([]);
        expect(r.attach.streaming).toBe(true);
    });

    it('WINGAME-25: an open that throws (a region query failing) is a failed answer: said after three looks, not logged at every one', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.k32.queryRegion = () => {
            throw new Error('koffi failed');
        };
        for (let i = 0; i < 2; i++) await r.step();
        expect(r.notices).toEqual([]);
        await r.step();
        expect(r.notices.at(-1)).toMatch(/refused: failed/);
        const said = r.notices.length;
        for (let i = 0; i < 3; i++) await r.step();
        expect(r.notices.length).toBe(said);
    });

    it('WINGAME-24: when its program is gone while it is being opened, a second copy is asked about at once', async () => {
        const r = rig();
        await r.step();
        r.allow();
        r.game.game.pids.add(701);
        r.game.processes.push({ pid: 701, parentPid: 1, exeName: 'soh.exe' });
        r.game.game.readFails.set(700, 87);
        await r.step();
        /* the yes is the build's, so the second copy is read in the same look */
        expect(r.reading.list().map(x => x.pid)).toEqual([701]);
    });

    it('WINGAME-24: a run whose start time changed is identified again at the next look', async () => {
        const r = rig();
        await r.step();
        r.allow();
        const before = r.identifications();
        r.game.game.startTime += 1n;
        await r.step();
        await r.step();
        expect(r.identifications()).toBeGreaterThan(before);
    });

    it('WINGAME-07: "the plugin did not start" goes when the yes is taken back', async () => {
        const r = rig({ declines: 99 });
        await r.step();
        r.allow();
        for (let i = 0; i < 5; i++) await r.step();
        expect(r.notices.at(-1)).toMatch(/plugin did not start/);
        r.desk.forget('a', 'g');
        await r.step();
        expect(r.notices.at(-1)).toBeNull();
    });

    it('WINGAME-06: a copy that isn’t the one checked is said in one fixed sentence, with no path or hash', async () => {
        const r = rig({ file: fakePe(GAME_BUILD, 9) });
        await r.step();
        await r.step();
        expect(r.notices).toEqual(["soh.exe: this copy isn't the one Mabel checked"]);
        expect(r.found).toEqual([undefined]);
    });
});

describe('WINGAME-08: when the answer is taken away, nothing more is read and the handle is closed', () => {
    /* what the player or the plugins do after reading started; each takes the answer away */
    const WAYS: Array<[string, (r: ReturnType<typeof rig>) => void]> = [
        ['Forget', r => void r.desk.forget('a', 'g')],
        ['Block', r => (r.loaded.blocked.add('g'), r.desk.refresh())],
        [
            'Never',
            r => {
                r.consents.record(
                    {
                        pluginId: 'a',
                        gameId: 'g',
                        builds: [GAME_BUILD],
                        listed: [GAME_BUILD],
                        answer: 'never',
                    },
                    false,
                );
                r.desk.refresh();
            },
        ],
        [
            'a pause for an update',
            r => {
                r.loaded.manifest = manifest([GAME_BUILD, 'newbuild']);
                r.desk.refresh();
            },
        ],
        ['the plugin switched off', r => r.attach.setPlugins([])],
    ];

    it.each(WAYS)(
        'WINGAME-08: after %s the session and the read handle close in that step, and nothing is read',
        async (_name, take) => {
            const r = rig();
            await r.step();
            r.allow();
            await r.step();
            await r.step();
            expect(r.attach.streaming).toBe(true);
            const [readHandle] = r.game.readHandles;
            const reads = r.game.log.reads;
            take(r);
            /* in the step itself: no tick has run since */
            expect(r.attach.streaming).toBe(false);
            expect(r.sessions.closed).toBe(1);
            expect(r.game.log.closed).toContain(readHandle);
            for (let i = 0; i < 4; i++) await r.step();
            expect(r.game.log.reads).toBe(reads);
            expect(rightsOf(r).filter(a => a === READING)).toHaveLength(1);
        },
    );

    it('WINGAME-08: the answer is asked before every sample, even if nothing told the reader', async () => {
        const r = rig();
        await r.step();
        r.allow();
        await r.step();
        const reads = r.game.log.reads;
        /* the answer goes without the desk calling the reader (a hook that was never wired) */
        r.consents.forget('a', 'g');
        await r.step();
        expect(r.game.log.reads).toBe(reads);
        expect(r.attach.streaming).toBe(false);
        expect(r.sessions.closed).toBe(1);
    });

    it('WINGAME-08: closing the reader stops the session, ends the game and lets the handles go', async () => {
        const r = rig();
        await r.step();
        r.allow();
        await r.step();
        expect(r.attach.streaming).toBe(true);
        const [readHandle] = r.game.readHandles;
        r.attach.close();
        expect(r.attach.streaming).toBe(false);
        expect(r.sessions.closed).toBe(1);
        expect(r.game.log.closed).toContain(readHandle);
        /* the identification's handle goes too */
        expect(r.game.log.closed.length).toBeGreaterThanOrEqual(2);
        expect(r.reading.list()).toEqual([]);
    });

    it('WINGAME-08: a program that exits ends the game, once', async () => {
        const r = rig();
        await r.step();
        r.allow();
        await r.step();
        r.game.game.exited = true;
        await r.step();
        expect(r.attach.streaming).toBe(false);
        expect(r.ingested.filter(i => i === 'stopped g')).toHaveLength(1);
        expect(r.sessions.closed).toBe(1);
    });
});

describe("PLUGINLOAD-04: the program reader opens the plugin before the program's memory", () => {
    /* a rig whose opener runs `during` in the middle of the open */
    function opening(during: (r: ReturnType<typeof rig>) => void = () => {}) {
        let current: ReturnType<typeof rig> | null = null;
        const seen: Array<{ rights: number[]; sessions: number }> = [];
        const opener = new FakeOpener(() => {
            /* the opener is only asked once a look has run, after the rig is made */
            if (!current) return;
            seen.push({ rights: rightsOf(current), sessions: current.sessions.opened });
            during(current);
        });
        current = rig({ opener });
        return { r: current, opener, seen };
    }

    it('PLUGINLOAD-04: the plugin is opened once, after the first look and before the program is opened for reading and a session made', async () => {
        const { r, opener, seen } = opening();
        await r.step();
        expect(opener.asked).toEqual([]);
        r.allow();
        await r.step();
        expect(opener.asked).toEqual(['a']);
        expect(seen).toEqual([{ rights: [LIMITED], sessions: 0 }]);
        expect(rightsOf(r)).toEqual([LIMITED, READING]);
        expect(r.sessions.opened).toBe(1);
        for (let i = 0; i < 5; i++) await r.step();
        expect(opener.asked).toEqual(['a']);
    });

    it('PLUGINLOAD-04: a program nobody has allowed opens no plugin, however many looks', async () => {
        const { r, opener } = opening();
        for (let i = 0; i < 10; i++) await r.step();
        expect(opener.asked).toEqual([]);
    });

    it('PLUGINLOAD-04: no program of the plugin running opens no plugin', async () => {
        const { r, opener } = opening();
        r.game.processes.length = 0;
        for (let i = 0; i < 5; i++) await r.step();
        expect(opener.asked).toEqual([]);
        expect(r.sessions.opened).toBe(0);
    });

    it('PLUGINLOAD-04: an opener that refuses leaves the program unread and no session made', async () => {
        const opener = new FakeOpener(() => {}, true);
        const r = rig({ opener });
        await r.step();
        r.allow();
        await r.step();
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.sessions.opened).toBe(0);
        expect(r.attach.streaming).toBe(false);
    });

    it('PLUGINLOAD-04: a game blocked while the plugin opens is not read', async () => {
        const { r, opener } = opening(now => now.loaded.blocked.add('g'));
        await r.step();
        r.allow();
        await r.step();
        expect(opener.asked).toEqual(['a']);
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.sessions.opened).toBe(0);
    });

    it('PLUGINLOAD-04: a program started again while the plugin opens is not read on the old answer', async () => {
        const { r } = opening(now => (now.game.game.startTime += 1n));
        await r.step();
        r.allow();
        await r.step();
        expect(r.attach.streaming).toBe(false);
        expect(r.sessions.opened).toBe(0);
    });

    it('PLUGINLOAD-04: a look while the open is awaited does not ask again', async () => {
        const { r, opener } = opening();
        await r.step();
        r.allow();
        await Promise.all([r.step(), r.step(), r.step()]);
        expect(opener.asked).toEqual(['a']);
        expect(r.sessions.opened).toBe(1);
    });
});
