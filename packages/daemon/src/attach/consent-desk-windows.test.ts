import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PluginManifest } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { manifestOf } from '../testing/consent.js';
import { ConsentDesk, type Attach } from './consent-desk.js';
import { ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents } from './reading-consents.js';

/* A PC game on Windows, as the desk is asked about it (WINGAME-10, 11, 12): the program's own
 * identity travels with the attach, and an answer covers that one run. */

let dir = '';
beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-desk-win-')));
    fs.mkdirSync(path.join(dir, 'home', 'Games'), { recursive: true });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const pc = (): PcGameFolders => ({
    home: `${dir}/home`,
    folders: [`${dir}/home/Games`],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: `${dir}/home`,
    host: posixHost,
    buildFoldersProblem: null,
});

const PC_BUILD = { id: 'pcbuild', name: 'soh.exe' };
const EMU_BUILD = { id: 'n64rom', name: 'The N64 image' };
const manifest = (): PluginManifest =>
    manifestOf({ id: 'a', name: 'Plugin A', version: '1.0.0', builds: [PC_BUILD, EMU_BUILD] });

function rig() {
    const seen: Array<[string, number]> = [];
    const read: Attach[] = [];
    const stopped: string[] = [];
    const exeLooked: number[] = [];
    const folders: string[] = [];
    const said: Array<[string | null, string | undefined]> = [];
    const plugins = [{ manifest: manifest() }];
    const consents = new ReadingConsents(dir, () => {});
    const desk = new ConsentDesk({
        consents,
        blocks: new ReadingBlocks(dir, () => {}),
        plugins: () => plugins,
        pc,
        exePathOf: pid => {
            exeLooked.push(pid);
            return { kind: 'gone' as const };
        },
        log: () => {},
        say: (notice, only) => void said.push([notice, only]),
        readable: a => read.push(a),
        unreadable: g => stopped.push(g),
        programSeen: (gameId, pid) => seen.push([gameId, pid]),
        runFolder: (gameId, exe) => folders.push(`seen ${gameId} ${exe}`),
        programGone: gameId => folders.push(`gone ${gameId}`),
    });
    return { desk, consents, plugins, seen, read, stopped, exeLooked, folders, said };
}
const RUN = { startTime: '133000000000000000', path: '/home/user/Games/soh/soh.exe' };
const program = (over: Partial<Parameters<ConsentDesk['fromProgram']>[0]> = {}) => ({
    gameId: 'g',
    program: 'soh.exe',
    pid: 700,
    buildId: 'pcbuild',
    run: RUN,
    ...over,
});
const firstPrompt = (desk: ConsentDesk) => {
    const [p] = desk.stateFor({ canChange: true }).prompts;
    if (!p) throw new Error('no prompt');
    return p;
};

/* a player who allowed the game's N64 image before the plugin listed its Windows program */
const allowedForImage = () => {
    const r = rig();
    r.consents.record(
        { pluginId: 'a', gameId: 'g', builds: ['n64rom'], listed: ['n64rom'], answer: 'allow' },
        false,
    );
    return r;
};
const IMAGE: Attach = {
    gameId: 'g',
    program: 'zelda.z64',
    pid: 50,
    buildId: 'n64rom',
    started: 'through-gameslate',
};
const withLinux = (): PluginManifest =>
    manifestOf({
        id: 'a',
        name: 'Plugin A',
        version: '1.1.0',
        builds: [PC_BUILD, EMU_BUILD, { id: 'elf', name: 'soh.elf' }],
    });

describe('SETTINGS-610 to SETTINGS-614: a Windows program an update adds', () => {
    it('SETTINGS-610, SETTINGS-611: an update that only adds the .exe pauses nothing and asks nothing, and the game goes on being read', () => {
        const r = allowedForImage();
        expect(r.desk.attached(IMAGE)).toEqual({ kind: 'read' });
        expect(r.desk.stateFor({ canChange: true }).paused).toEqual([]);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        expect(r.stopped).toEqual([]);
    });

    it('SETTINGS-612: the .exe asks at its own first start, and nothing of it is read before the answer', () => {
        const r = allowedForImage();
        r.desk.fromProgram(program());
        expect(firstPrompt(r.desk).kind).toBe('first');
        const run = { gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN };
        expect(r.desk.mayReadRun(run)).toBe(false);
        expect(r.read).toEqual([]);
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        expect(r.desk.mayReadRun(run)).toBe(true);
    });

    it('SETTINGS-610: the name decides: a Linux build called x.exe skips the pause but still asks at its own first start', () => {
        const r = allowedForImage();
        r.plugins[0] = {
            manifest: manifestOf({
                id: 'a',
                name: 'Plugin A',
                version: '1.1.0',
                builds: [EMU_BUILD, { id: 'lin', name: 'x.exe' }],
            }),
        };
        expect(r.desk.attached(IMAGE)).toEqual({ kind: 'read' });
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        r.desk.fromWrapper({ gameId: 'g', program: 'x', pid: 31, buildId: 'lin' });
        expect(firstPrompt(r.desk).kind).toBe('first');
        expect(r.desk.mayRead('g', null)).toBe(false);
    });

    it('SETTINGS-612: a .exe started through the Linux launch wrapper asks at its own start even with the image allowed, and nothing is kept or shown before the answer', () => {
        /* the wrapper may have opened the game's memory already: what it sends is dropped until the answer */
        const r = allowedForImage();
        const opened = { program: 'soh.exe', pid: 900, buildId: 'pcbuild' };
        const decision = r.desk.fromWrapper({ gameId: 'g', ...opened });
        expect(decision).toMatchObject({ kind: 'ask' });
        expect(firstPrompt(r.desk).kind).toBe('first');
        expect(r.desk.mayRead('g', opened)).toBe(false);
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        expect(r.desk.mayRead('g', opened)).toBe(true);
    });

    it('SETTINGS-663: each build the update question lists carries the version its plugin gives, and none when it gives none', () => {
        const r = allowedForImage();
        r.plugins[0] = {
            manifest: manifestOf({
                id: 'a',
                name: 'Plugin A',
                version: '1.1.0',
                builds: [
                    { ...PC_BUILD, version: '9.3.3' },
                    EMU_BUILD,
                    { id: 'elf', name: 'soh.elf' },
                ],
            }),
        };
        r.desk.attached(IMAGE);
        const [update] = r.desk.stateFor({ canChange: true }).prompts;
        expect(update?.builds.map(b => b.version)).toEqual(['9.3.3', undefined, undefined]);
    });

    it('SETTINGS-613: an update that adds a Linux build as well still pauses, and the question lists everything', () => {
        const r = allowedForImage();
        r.plugins[0] = { manifest: withLinux() };
        expect(r.desk.attached(IMAGE)).toMatchObject({ kind: 'paused' });
        expect(r.desk.mayRead('g', null)).toBe(false);
        const [update] = r.desk.stateFor({ canChange: true }).prompts;
        expect(update?.kind).toBe('update');
        expect(update?.builds.map(b => b.id)).toEqual(['pcbuild', 'n64rom', 'elf']);
        expect(update?.builds.filter(b => b.isNew).map(b => b.id)).toEqual(['elf']);
    });

    it('SETTINGS-613: in that question the .exe is marked as asking when it is started, and a .exe an Allow already covered is not', () => {
        const r = allowedForImage();
        r.plugins[0] = { manifest: withLinux() };
        r.desk.attached(IMAGE);
        const [update] = r.desk.stateFor({ canChange: true }).prompts;
        expect(update?.builds.filter(b => b.asksAtStart).map(b => b.id)).toEqual(['pcbuild']);
        const covered = rig();
        covered.consents.record(
            {
                pluginId: 'a',
                gameId: 'g',
                builds: ['n64rom', 'pcbuild'],
                listed: ['n64rom', 'pcbuild'],
                answer: 'allow',
            },
            false,
        );
        covered.plugins[0] = { manifest: withLinux() };
        covered.desk.attached(IMAGE);
        const [again] = covered.desk.stateFor({ canChange: true }).prompts;
        expect(again?.builds.filter(b => b.asksAtStart)).toEqual([]);
    });

    it('SETTINGS-613, 665: in the update question a .exe the player answered Never for is not said to ask when it is started', () => {
        const r = rig();
        r.consents.record(
            { pluginId: 'a', gameId: 'g', builds: ['n64rom'], listed: ['n64rom'], answer: 'allow' },
            false,
        );
        r.consents.record(
            {
                pluginId: 'a',
                gameId: 'g',
                builds: ['pcbuild'],
                listed: ['pcbuild'],
                answer: 'never',
            },
            false,
        );
        r.plugins[0] = { manifest: withLinux() };
        expect(r.desk.attached(IMAGE)).toMatchObject({ kind: 'paused' });
        const [update] = r.desk.stateFor({ canChange: true }).prompts;
        expect(update?.builds.map(b => b.id)).toContain('pcbuild');
        expect(update?.builds.filter(b => b.asksAtStart)).toEqual([]);
    });

    it('SETTINGS-614: a player who answered Never stays refused, with no question for an update that adds the .exe', () => {
        const r = rig();
        r.consents.record(
            { pluginId: 'a', gameId: 'g', builds: ['n64rom'], listed: ['n64rom'], answer: 'never' },
            false,
        );
        expect(r.desk.attached(IMAGE)).toEqual({ kind: 'refused', reason: 'never' });
        expect(r.desk.stateFor({ canChange: true }).paused).toEqual([]);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('SETTINGS-614: a Never is for the builds it was given for: the added .exe asks at its own first start, and nothing is read before the answer', () => {
        const r = rig();
        r.consents.record(
            { pluginId: 'a', gameId: 'g', builds: ['n64rom'], listed: ['n64rom'], answer: 'never' },
            false,
        );
        r.desk.fromProgram(program());
        expect(firstPrompt(r.desk).kind).toBe('first');
        const run = { gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN };
        expect(r.desk.mayReadRun(run)).toBe(false);
        expect(r.read).toEqual([]);
        /* the image's Never still refuses the image */
        expect(r.desk.attached(IMAGE)).toEqual({ kind: 'refused', reason: 'never' });
    });
});

describe('WINGAME-10, WINGAME-11: the question for a program that was found running', () => {
    it('SETTINGS-622: the run decides, not the build name: a Windows run of a build not named .exe says nothing, a program found by name alone keeps the warning', () => {
        const run = rig();
        run.desk.fromProgram(program({ buildId: 'n64rom' }));
        expect(firstPrompt(run.desk).warnings.map(w => w.kind)).not.toContain('found-running');
        const named = rig();
        named.desk.attached({
            gameId: 'g',
            program: 'soh.exe',
            pid: 5,
            buildId: 'pcbuild',
            started: 'found-running',
        });
        expect(firstPrompt(named.desk).warnings.map(w => w.kind)).toContain('found-running');
    });

    it('WINGAME-11: it says it was found running, shows the checked path, and never looks the process up', () => {
        const r = rig();
        r.desk.fromProgram(program());
        const p = firstPrompt(r.desk);
        expect(p.started).toBe('found-running');
        /* SETTINGS-622: always so for a Windows program, so not said */
        expect(p.warnings.map(w => w.kind)).not.toContain('found-running');
        expect(p.file).toContain('soh.exe');
        expect(r.exeLooked).toEqual([]);
    });

    it('WINGAME-11: a path that is not known means no question and no read', () => {
        const r = rig();
        r.desk.fromProgram(program({ run: { ...RUN, path: '' } }));
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        expect(
            r.desk.mayReadRun({ gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN, path: '' }),
        ).toBe(false);
    });

    it('WINGAME-11: the path goes only to a screen that may change settings', () => {
        const r = rig();
        r.desk.fromProgram(program());
        expect(r.desk.stateFor({ canChange: false }).prompts[0]?.file).toBeNull();
    });

    it('WINGAME-10: nothing is read until Allow, and then only that run', () => {
        const r = rig();
        const run = { gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN };
        r.desk.fromProgram(program());
        expect(r.desk.mayReadRun(run)).toBe(false);
        expect(r.desk.answer(firstPrompt(r.desk).promptId, 'allow')).toBeNull();
        expect(r.desk.mayReadRun(run)).toBe(true);
        expect(r.read.map(a => a.run)).toEqual([RUN]);
    });

    it.each([
        ['another process id', { pid: 701 }],
        ['another start time (the id used again)', { startTime: '133000000000000001' }],
        ['another build', { buildId: 'n64rom' }],
        ['another path', { path: '/home/user/Games/other/soh.exe' }],
        ['another game', { gameId: 'h' }],
    ])('WINGAME-10: an Allow does not cover %s', (_name, change) => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        expect(
            r.desk.mayReadRun({ gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN, ...change }),
        ).toBe(false);
    });

    it('WINGAME-10: asked about a run no one has reported, nothing is read and nothing is created', () => {
        const r = rig();
        expect(r.desk.mayReadRun({ gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN })).toBe(
            false,
        );
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('WINGAME-10: Allow for soh.exe leaves a launch wrapper (an emulator’s image) with the same game id unread', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        expect(r.desk.mayRead('g', null)).toBe(false);
    });

    it('WINGAME-10: an Allow for a PC game gives mayRead(gameId) no yes, even after the run is gone', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        r.desk.gameStopped('g');
        expect(r.desk.mayRead('g', null)).toBe(false);
    });
});

describe('WINGAME-12: a question belongs to one run', () => {
    it('WINGAME-12: a new run (the same pid, another start time) is asked afresh, and Not now does not carry over', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'not-now');
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        r.desk.fromProgram(program({ run: { ...RUN, startTime: '133000000000000009' } }));
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
    });

    it('WINGAME-12: the same run said again keeps its question and its Not now', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'not-now');
        r.desk.fromProgram(program());
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('WINGAME-12: a new run of an allowed build under the same game ends what the old one was read as', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        r.desk.fromProgram(program({ pid: 800, run: { ...RUN, startTime: '133000000000000009' } }));
        expect(r.desk.mayReadRun({ gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN })).toBe(
            false,
        );
    });

    it('WINGAME-12: an update’s Allow does not cover a Windows program the player was never shown, though the core lists no entry for it yet', () => {
        const r = allowedForImage();
        /* an update that also lists a Linux build: it asks, and the Allow to it leaves the .exe out */
        r.plugins[0] = { manifest: withLinux() };
        r.desk.refresh();
        const [update] = r.desk.stateFor({ canChange: true }).prompts;
        expect(update?.kind).toBe('update');
        expect(r.desk.answer(update?.promptId ?? '', 'allow')).toBeNull();
        const entry = r.consents.now().entries.find(e => e.gameId === 'g');
        expect(entry?.builds).toEqual(['n64rom', 'elf']);
        expect(entry?.listed).toEqual(['pcbuild', 'n64rom', 'elf']);
        /* soh.exe asks at its first start */
        r.desk.fromProgram(program());
        expect(firstPrompt(r.desk).kind).toBe('first');
        expect(r.desk.mayReadRun({ gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN })).toBe(
            false,
        );
    });

    it('WINGAME-12: an update’s Allow keeps a Windows build the player had already allowed', () => {
        const r = rig();
        r.consents.record(
            {
                pluginId: 'a',
                gameId: 'g',
                builds: ['pcbuild'],
                listed: ['pcbuild'],
                answer: 'allow',
            },
            false,
        );
        const update = r.desk.stateFor({ canChange: true }).prompts[0];
        r.desk.answer(update?.promptId ?? '', 'allow');
        const entry = r.consents.now().entries.find(e => e.gameId === 'g');
        expect(entry?.builds).toContain('pcbuild');
    });
});

describe('WINGAME-12: a question belongs to its run', () => {
    const run = { gameId: 'g', pid: 700, buildId: 'pcbuild', ...RUN };

    it('WINGAME-12: when the program quits unanswered its question goes, and no Allow is kept for it', () => {
        const r = rig();
        r.desk.fromProgram(program());
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
        r.desk.runEnded(run);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        expect(r.desk.mayReadRun(run)).toBe(false);
    });

    it('WINGAME-26: "You chose Never" goes when the program quits, as the other notices do', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'never');
        const never = r.said.find(([n]) => n !== null)?.[0];
        expect(never).toMatch(/you chose Never/);
        r.desk.runEnded(run);
        expect(r.said.at(-1)).toEqual([null, never]);
    });

    it('WINGAME-12: another run keeps its own question when an earlier run ends', () => {
        const r = rig();
        r.desk.fromProgram(program({ pid: 701, run: { ...RUN, startTime: '133000000000000009' } }));
        r.desk.runEnded(run);
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
    });

    it('WINGAME-12: the same process id with another start time (a new run) keeps the question of the run in hand', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.runEnded({ ...run, startTime: '133000000000000009' });
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
    });

    it('WINGAME-12: a run that was being read stops being read when it ends', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        r.desk.runEnded(run);
        expect(r.stopped).toEqual(['g']);
    });
});

describe('GAMEDIR-40, 43: the folder of a PC game is offered after the Allow, and lasts the run', () => {
    it('GAMEDIR-40: not at the question, not at Not now, and never through the process', () => {
        const r = rig();
        r.desk.fromProgram(program());
        expect(r.folders).toEqual([]);
        r.desk.answer(firstPrompt(r.desk).promptId, 'not-now');
        expect(r.folders).toEqual([]);
        expect(r.seen).toEqual([]);
    });

    it('GAMEDIR-40: the Allow hands on the checked path, once', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        r.desk.refresh();
        expect(r.folders).toEqual([`seen g ${RUN.path}`]);
    });

    it('GAMEDIR-40: Never hands on nothing', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'never');
        expect(r.folders).toEqual([]);
    });

    it('GAMEDIR-43: a game opened through a wrapper (Linux) keeps its folder when its Allow is taken away', () => {
        const r = rig();
        r.desk.fromWrapper({ gameId: 'g', program: 'emu', pid: 5, buildId: 'n64rom' });
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        r.desk.forget('a', 'g');
        expect(r.folders).toEqual([]);
        expect(r.seen.length).toBeGreaterThan(0);
    });

    it('GAMEDIR-43: the run ending, and the Allow taken away, forget the folder', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        r.desk.forget('a', 'g');
        expect(r.folders).toEqual([`seen g ${RUN.path}`, 'gone g']);
        const ended = rig();
        ended.desk.fromProgram(program());
        ended.desk.answer(firstPrompt(ended.desk).promptId, 'allow');
        ended.desk.runEnded({ ...RUN, gameId: 'g', pid: 700, buildId: 'pcbuild' });
        expect(ended.folders.at(-1)).toBe('gone g');
    });
});

describe('WINGAME-11, GAMEDIR-12: a PC game’s folder is not looked up through its process', () => {
    it('GAMEDIR-12: a run found on Windows is never handed to the process look-up, and exePath is not asked', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.refresh();
        expect(r.seen).toEqual([]);
        expect(r.exeLooked).toEqual([]);
    });
});

describe('SETTINGS-120: an emulator the daemon found, as the desk is asked about it', () => {
    const EMU_RUN = {
        startTime: '133000000000000001',
        path: '/home/user/Emulators/retroarch.exe',
        via: 'emulator-memory' as const,
    };
    const emulator = {
        gameId: 'g',
        program: 'retroarch.exe',
        pid: 40,
        buildId: 'n64rom',
        run: EMU_RUN,
    };
    const emuRun = { ...EMU_RUN, gameId: 'g', pid: 40, buildId: 'n64rom' };

    it('SETTINGS-120: its Allow reads exactly that run, and offers no folder of the emulator for maps', () => {
        const r = rig();
        r.desk.fromEmulator(emulator);
        const prompt = firstPrompt(r.desk);
        expect(prompt.file).toContain('retroarch.exe');
        expect(prompt.warnings).toEqual([{ kind: 'outside-game-folders' }]);
        expect(r.desk.mayReadRun(emuRun)).toBe(false);
        r.desk.answer(prompt.promptId, 'allow');
        expect(r.desk.mayReadRun(emuRun)).toBe(true);
        expect(r.desk.mayReadRun({ ...emuRun, startTime: '2' })).toBe(false);
        expect(r.folders).toEqual([]);
        expect(r.exeLooked).toEqual([]);
        /* no wrapper's state rides on it */
        expect(r.desk.mayRead('g', null)).toBe(false);
    });

    it('SETTINGS-120, SETTINGS-110: a screen that may not change settings is not told the emulator’s file', () => {
        const r = rig();
        r.desk.fromEmulator(emulator);
        expect(r.desk.stateFor({ canChange: false }).prompts[0]?.file).toBeNull();
    });

    it('SETTINGS-120: a PC game already asked about under the same game id keeps its question', () => {
        const r = rig();
        r.desk.fromProgram(program());
        const { promptId } = firstPrompt(r.desk);
        r.desk.fromEmulator(emulator);
        expect(firstPrompt(r.desk).promptId).toBe(promptId);
        expect(r.desk.mayReadRun(emuRun)).toBe(false);
    });

    it('SETTINGS-120, WINGAME-10: an Allow for the PC game is not one for the emulator’s image', () => {
        const r = rig();
        r.desk.fromProgram(program());
        r.desk.answer(firstPrompt(r.desk).promptId, 'allow');
        expect(r.desk.standing('g', 'pcbuild').kind).toBe('read');
        expect(r.desk.standing('g', 'n64rom').kind).toBe('ask');
    });
});
