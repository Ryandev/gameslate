import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PluginManifest } from '@gameslate/sdk';
import type { GameMemory, PluginSession } from '@gameslate/sdk/plugin';
import { gameOpener, programOpener } from '@gameslate/sources';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import { manifestOf } from '../testing/consent.js';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { fakePe } from '../../../sources/src/testing/fake-pe.js';
import { gameRig, GAME_BUILD, GAME_FILE, HEAP } from '../testing/windows-game-rig.js';
import { ConsentDesk } from './consent-desk.js';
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

function rig(file: Buffer = GAME_FILE) {
    const game = gameRig();
    const loaded = { manifest: manifest(), blocked: new Set<string>() };
    const consents = new ReadingConsents(dir, () => {});
    const unread: string[] = [];
    const ingested: string[] = [];
    const notices: Array<string | null> = [];
    const found: unknown[] = [];
    const sessions = { opened: 0, closed: 0, commandLines: [] as Array<readonly string[]> };
    let attach: ProgramAttach | null = null;
    const desk = new ConsentDesk({
        consents,
        blocks: {
            now: () => ({ kind: 'ok', games: loaded.blocked, folders: new Set<string>() }),
        },
        plugins: () => [loaded],
        pc: () => pc,
        exePathOf: () => null,
        log: () => {},
        say: () => {},
        readable: () => {},
        unreadable: gameId => {
            unread.push(gameId);
            attach?.unread(gameId);
        },
        windowsPrograms: [entry],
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
                () => file,
            );
        },
        open: found => openIdentified(opening, found),
        refusalText: (exeName, refusal) => `${exeName} refused: ${refusal.refused}`,
    };
    const plugin: PinnedSource = {
        gameId: 'g',
        pluginId: 'a',
        releasePinned: true,
        stateSchemaVersion: 1,
        capabilities: ['location'],
        supportedBuildIds: new Map(),
        executableHints: [],
        pins: new Map(),
        createSession: (memory: GameMemory) => {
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
    let clock = 0;
    attach = new ProgramAttach(
        {
            reportUnsupported: (notice, _only, version) => {
                notices.push(notice);
                found.push(version);
            },
            ingestGameState: gameId => void ingested.push(`state ${gameId}`),
            ingestGameStopped: gameId => void ingested.push(`stopped ${gameId}`),
            readingNow: { end: gameId => void ingested.push(`end ${gameId}`) },
        },
        desk,
        [plugin],
        { access, programs: [entry], ownPid: 1, log: () => {}, now: () => clock },
    );
    const live = attach;
    const step = () => {
        clock += PROCESS_LOOK_MS;
        live.tick();
    };
    const allow = () => {
        const [prompt] = desk.stateFor({ canChange: true }).prompts;
        if (!prompt) throw new Error('no prompt');
        desk.answer(prompt.promptId, 'allow');
    };
    return {
        game,
        desk,
        consents,
        loaded,
        attach: live,
        step,
        allow,
        unread,
        ingested,
        found,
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
    it('WINGAME-10: before Allow the program is asked about and opened with the limited right only', () => {
        const r = rig();
        r.step();
        r.step();
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.game.log.reads).toBe(0);
        expect(r.desk.stateFor({ canChange: true }).prompts[0]?.started).toBe('found-running');
        expect(r.attach.streaming).toBe(false);
    });

    it('WINGAME-05: a run is identified once, however many looks follow', () => {
        const r = rig();
        for (let i = 0; i < 5; i++) r.step();
        expect(r.identifications()).toBe(1);
    });

    it('WINGAME-05: a program that left is let go, and the same name again is identified again', () => {
        const r = rig();
        r.step();
        const gone = r.game.processes.splice(1, 1);
        r.step();
        expect(r.game.log.closed.length).toBe(1);
        r.game.processes.push(...gone);
        r.step();
        expect(r.identifications()).toBe(2);
    });

    it('WINGAME-07, 19: after Allow the run is opened for reading, a session starts with no command line, and a state is taken', () => {
        const r = rig();
        r.step();
        r.allow();
        r.step();
        expect(rightsOf(r)).toEqual([LIMITED, READING]);
        expect(r.attach.streaming).toBe(true);
        expect(r.sessions.commandLines).toEqual([[]]);
        r.step();
        expect(r.ingested).toContain('state g');
    });

    it('WINGAME-07: a program running as administrator is said from the read open', () => {
        const r = rig();
        r.step();
        r.allow();
        r.game.game.administrator = true;
        r.step();
        expect(r.notices.at(-1)).toBe('g: soh.exe refused: access-denied');
        expect(r.attach.streaming).toBe(false);
        r.step();
        expect(rightsOf(r).filter(a => a === READING)).toHaveLength(1);
    });

    it('WINGAME-10: another run of the program (started again) is not read on the old answer', () => {
        const r = rig();
        r.step();
        r.allow();
        r.game.game.startTime += 1n;
        r.step();
        expect(r.attach.streaming).toBe(false);
        expect(r.sessions.opened).toBe(0);
    });

    it('WINGAME-02: a plugin that is not this release’s pinned one is never asked about', () => {
        const r = rig();
        r.attach.setPlugins([{ ...r.plugin, releasePinned: false }]);
        r.step();
        expect(rightsOf(r)).toEqual([LIMITED]);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });
});

describe('WINGAME-06: a build the list does not have is the unchecked-version screen', () => {
    it('WINGAME-06: the game and the build id are reported, once, and taken back when the program leaves', () => {
        const other = 'c'.repeat(32);
        const r = rig(fakePe(other));
        r.step();
        r.step();
        expect(r.found).toEqual([{ gameId: 'g', buildId: other }]);
        expect(r.notices).toEqual(["soh.exe: a version GameSlate hasn't checked"]);
        expect(rightsOf(r)).toEqual([LIMITED]);
        r.game.processes.splice(1, 1);
        r.step();
        expect(r.notices.at(-1)).toBeNull();
        expect(r.attach.streaming).toBe(false);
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
        (_name, take) => {
            const r = rig();
            r.step();
            r.allow();
            r.step();
            r.step();
            expect(r.attach.streaming).toBe(true);
            const [readHandle] = r.game.readHandles;
            const reads = r.game.log.reads;
            take(r);
            /* in the step itself: no tick has run since */
            expect(r.attach.streaming).toBe(false);
            expect(r.sessions.closed).toBe(1);
            expect(r.game.log.closed).toContain(readHandle);
            for (let i = 0; i < 4; i++) r.step();
            expect(r.game.log.reads).toBe(reads);
            expect(rightsOf(r).filter(a => a === READING)).toHaveLength(1);
        },
    );

    it('WINGAME-08: the answer is asked before every sample, even if nothing told the reader', () => {
        const r = rig();
        r.step();
        r.allow();
        r.step();
        const reads = r.game.log.reads;
        /* the answer goes without the desk calling the reader (a hook that was never wired) */
        r.consents.forget('a', 'g');
        r.step();
        expect(r.game.log.reads).toBe(reads);
        expect(r.attach.streaming).toBe(false);
        expect(r.sessions.closed).toBe(1);
    });

    it('WINGAME-08: a program that exits ends the game, once', () => {
        const r = rig();
        r.step();
        r.allow();
        r.step();
        r.game.game.exited = true;
        r.step();
        expect(r.attach.streaming).toBe(false);
        expect(r.ingested.filter(i => i === 'stopped g')).toHaveLength(1);
        expect(r.sessions.closed).toBe(1);
    });
});
