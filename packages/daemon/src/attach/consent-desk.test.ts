import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PluginManifest } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { manifestOf } from '../testing/consent.js';
import { ConsentDesk, type Attach, type ConsentScreen, type ExeRead } from './consent-desk.js';
import { ConsentStateSchema, type ConsentState } from './consent-messages.js';
import { ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents } from './reading-consents.js';

let dir = '';
let home = '';
beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-desk-')));
    home = path.join(dir, 'home');
    fs.mkdirSync(path.join(home, 'Games', 'game'), { recursive: true });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const pc = (): PcGameFolders => ({
    home,
    folders: [`${home}/Games`],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: home,
    host: posixHost,
    buildFoldersProblem: null,
});
const one = { id: 'b1', name: 'One' };
const two = { id: 'b2', name: 'Two' };

interface Rig {
    desk: ConsentDesk;
    consents: ReadingConsents;
    blocks: ReadingBlocks;
    plugins: { manifest: PluginManifest }[];
    journal: string[];
    notices: string[];
    read: string[];
    stopped: string[];
    cleared: string[];
}
/* a path, null for a process that has gone, or 'refused' for an OS that won't say (SETTINGS-368) */
const exeRead = (exe: string | null): ExeRead =>
    exe === null
        ? { kind: 'gone' }
        : exe === 'refused'
          ? { kind: 'refused' }
          : { kind: 'path', path: exe };
function rig(manifests: PluginManifest[], exe: string | null = `${home}/Games/game/g.elf`): Rig {
    const r: Rig = {
        desk: null as never,
        consents: new ReadingConsents(dir, () => {}),
        blocks: new ReadingBlocks(dir, () => {}),
        plugins: manifests.map(manifest => ({ manifest })),
        journal: [],
        notices: [],
        read: [],
        stopped: [],
        cleared: [],
    };
    const make = () =>
        new ConsentDesk({
            consents: r.consents,
            blocks: r.blocks,
            plugins: () => r.plugins,
            pc,
            exePathOf: () => exeRead(exe),
            log: line => r.journal.push(line),
            say: (n, only) => (n === null ? r.cleared.push(only ?? '') : r.notices.push(n)),
            readable: a => r.read.push(a.gameId),
            unreadable: g => r.stopped.push(g),
        });
    r.desk = make();
    return r;
}
const attach = (over: Partial<Attach> = {}): Attach => ({
    gameId: 'g',
    program: '2s2h.elf',
    pid: 4123,
    buildId: 'b1',
    started: 'through-mabel',
    ...over,
});
/** What the wrapper of `attach()` said it opened (SETTINGS-666): `mayRead` is told it every time. */
const OPENED = { program: '2s2h.elf', pid: 4123, buildId: 'b1' };
function screen(canChange: boolean): ConsentScreen & { got: ConsentState[] } {
    const got: ConsentState[] = [];
    return {
        canChange,
        got,
        send: text => got.push(ConsentStateSchema.parse(JSON.parse(text))),
    };
}
const A = () => manifestOf({ id: 'a', name: 'Plugin A', version: '0.7.0', builds: [one] });
const idOf = (r: Rig) => {
    const [p] = r.desk.stateFor({ canChange: true }).prompts;
    if (!p) throw new Error('no prompt');
    return p.promptId;
};

describe("the program's folder (GAMEDIR-01, 02)", () => {
    it('GAMEDIR-02: a program matched to a game is handed to the folder search once, with its pid', () => {
        const seen: Array<[string, number]> = [];
        const desk = new ConsentDesk({
            consents: new ReadingConsents(dir, () => {}),
            blocks: new ReadingBlocks(dir, () => {}),
            plugins: () => [{ manifest: A() }],
            pc,
            exePathOf: () => ({ kind: 'gone' }),
            log: () => {},
            say: () => {},
            readable: () => {},
            unreadable: () => {},
            programSeen: (gameId, pid) => seen.push([gameId, pid]),
        });
        desk.attached(attach());
        desk.attached(attach());
        expect(seen).toEqual([['g', 4123]]);
        desk.attached(attach({ pid: null }));
        expect(seen).toEqual([['g', 4123]]);
    });

    it('GAMEDIR-17: a refresh (plugins loaded or installed mid-game) asks about the running program again', () => {
        const seen: Array<[string, number]> = [];
        const gone: string[] = [];
        const desk = new ConsentDesk({
            consents: new ReadingConsents(dir, () => {}),
            blocks: new ReadingBlocks(dir, () => {}),
            plugins: () => [],
            pc,
            exePathOf: () => ({ kind: 'gone' }),
            log: () => {},
            say: () => {},
            readable: () => {},
            unreadable: () => {},
            programSeen: (gameId, pid) => seen.push([gameId, pid]),
            programGone: gameId => gone.push(gameId),
        });
        desk.attached(attach());
        expect(seen).toEqual([['g', 4123]]);
        desk.refresh();
        expect(seen).toEqual([
            ['g', 4123],
            ['g', 4123],
        ]);
        desk.attached(attach({ gameId: 'h', pid: null }));
        desk.refresh();
        expect(seen).toHaveLength(3);
        /* GAMEDIR-18: the game stopping is said, so what its run found is dropped */
        desk.gameStopped('g');
        expect(gone).toEqual(['g']);
    });
});

describe('the first-time prompt (SETTINGS-107)', () => {
    it('SETTINGS-107: nothing is read until answered, and Allow reads from then on', () => {
        const r = rig([A()]);
        expect(r.desk.attached(attach())).toEqual({ kind: 'ask' });
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.read).toEqual([]);
        expect(r.desk.answer(idOf(r), 'allow')).toBeNull();
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
        expect(r.read).toEqual(['g']);
    });

    it("SETTINGS-107: the first of two screens' answers wins and closes the prompt on the other", () => {
        const r = rig([A()]);
        const one = screen(true);
        const two = screen(true);
        r.desk.open(one);
        r.desk.open(two);
        r.desk.attached(attach());
        const id = idOf(r);
        expect(one.got.at(-1)?.prompts.map(p => p.promptId)).toEqual([id]);
        expect(two.got.at(-1)?.prompts.map(p => p.promptId)).toEqual([id]);
        expect(r.desk.answer(id, 'never')).toBeNull();
        expect(r.desk.answer(id, 'allow')).toMatch(/already answered/);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(one.got.at(-1)?.prompts).toEqual([]);
        expect(two.got.at(-1)?.prompts).toEqual([]);
    });

    it('SETTINGS-107: a screen that may not change settings sees the question with no buttons and no file', () => {
        const r = rig([A()]);
        const reader = screen(false);
        const owner = screen(true);
        r.desk.open(reader);
        r.desk.open(owner);
        r.desk.attached(attach());
        const [seen] = reader.got.at(-1)?.prompts ?? [];
        const [full] = owner.got.at(-1)?.prompts ?? [];
        expect(seen).toMatchObject({
            canAnswer: false,
            file: null,
            program: { name: '2s2h.elf', pid: 4123 },
        });
        expect(full).toMatchObject({ canAnswer: true, file: '~/Games/game/g.elf' });
        expect(JSON.stringify(reader.got)).not.toContain(home);
    });

    it('SETTINGS-107: a screen with nothing to be told is sent nothing, and a game that never stopped asks again', () => {
        const r = rig([A()]);
        const s = screen(true);
        r.desk.open(s);
        expect(s.got).toEqual([]);
        r.desk.attached(attach());
        expect(s.got).toHaveLength(1);
        r.desk.answer(idOf(r), 'allow');
        expect(s.got.at(-1)?.prompts).toEqual([]);
        /* a game being read is something to tell (FIRSTRUN-22): it is told again at a refresh */
        expect(s.got.at(-1)?.reading).toHaveLength(1);
        const told = s.got.length;
        r.desk.refresh();
        expect(s.got).toHaveLength(told + 1);
    });

    it('SETTINGS-107: a state with no program named before it is asked about, never read', () => {
        const r = rig([A()]);
        expect(r.desk.mayRead('g', null)).toBe(false);
        expect(r.desk.stateFor({ canChange: true }).prompts[0]).toMatchObject({
            program: { name: null, pid: null },
            warnings: [{ kind: 'build-not-listed' }, { kind: 'path-unseen' }],
        });
    });

    it('SETTINGS-666: a state with no session is asked about as the program its wrapper opened, never as one no one named', () => {
        const r = rig([A()]);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.desk.stateFor({ canChange: true }).prompts[0]).toMatchObject({
            program: { name: '2s2h.elf', pid: 4123 },
        });
    });

    it('SETTINGS-666: a wrapper that said nothing is not read while the session names a process', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
        expect(r.desk.mayRead('g', null)).toBe(false);
    });

    it('SETTINGS-107: a game no loaded plugin names, or before plugins load, reads nothing', () => {
        const r = rig([A()]);
        expect(r.desk.attached(attach({ gameId: 'unknown' }))).toEqual({
            kind: 'refused',
            reason: 'no-plugin',
        });
        const early = rig([A()]);
        early.plugins.length = 0;
        expect(early.desk.mayRead('g', OPENED)).toBe(false);
    });
});

describe('what an answer is kept for (SETTINGS-108)', () => {
    it('SETTINGS-108: Allow is kept after a restart; a new build, plugin or game asks again', () => {
        const both = manifestOf({ id: 'a', builds: [one, two] });
        const r = rig([both]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        const restarted = rig([both]);
        expect(restarted.desk.attached(attach())).toEqual({ kind: 'read' });
        expect(restarted.desk.attached(attach({ buildId: 'b2' }))).toEqual({ kind: 'ask' });
        const other = rig([manifestOf({ id: 'other', builds: [one] })]);
        expect(other.desk.attached(attach())).toEqual({ kind: 'ask' });
        const game = rig([manifestOf({ id: 'a', gameId: 'h', builds: [one] })]);
        expect(game.desk.attached(attach({ gameId: 'h' }))).toEqual({ kind: 'ask' });
    });

    it('SETTINGS-108: Never says why, once, reads nothing and is not asked again', () => {
        const r = rig([manifestOf({ id: 'a', name: 'Plugin A', title: 'Majora', builds: [one] })]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'never');
        expect(r.notices).toEqual(['Not read: you chose Never for Majora with Plugin A.']);
        r.desk.gameStopped('g');
        /* SHELL-33: the line goes with the game */
        expect(r.cleared).toEqual(['Not read: you chose Never for Majora with Plugin A.']);
        expect(r.desk.attached(attach())).toEqual({ kind: 'refused', reason: 'never' });
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('SETTINGS-108: Not now writes nothing, reads nothing, and asks again after the game starts again or a restart', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'not-now');
        expect(fs.existsSync(path.join(dir, 'reading-consents.json'))).toBe(false);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        r.desk.gameStopped('g');
        expect(r.desk.attached(attach())).toEqual({ kind: 'ask' });
        expect(rig([A()]).desk.attached(attach())).toEqual({ kind: 'ask' });
    });

    it('SETTINGS-261, 284: forgetting the files changes no notice and no session; only `forgotten`, after the change held, does', () => {
        const never = rig([A()]);
        never.desk.attached(attach());
        never.desk.answer(idOf(never), 'never');
        expect(never.desk.forgetGame('g', 'all')).toBe('forgot');
        /* the file changed, but the "you chose Never" line is still up until the change has held */
        expect(never.cleared).toEqual([]);
        never.desk.forgotten('g', 'all');
        expect(never.cleared).toEqual(['Not read: you chose Never for Game with Plugin A.']);

        const later = rig([A()]);
        later.desk.attached(attach());
        later.desk.answer(idOf(later), 'not-now');
        later.desk.forgetGame('g', 'all');
        later.desk.refresh();
        expect(later.desk.stateFor({ canChange: true }).waiting).toHaveLength(1);
        later.desk.forgotten('g', 'all');
        later.desk.refresh();
        expect(later.desk.stateFor({ canChange: true }).waiting).toEqual([]);
    });

    it('SETTINGS-272: forgetting a game wholly takes its Not now with it, so it asks again at once', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'not-now');
        expect(r.desk.stateFor({ canChange: true }).waiting).toHaveLength(1);
        expect(r.desk.forgetGame('g', 'all')).toBe('had-none');
        r.desk.forgotten('g', 'all');
        r.desk.refresh();
        expect(r.desk.stateFor({ canChange: true }).waiting).toEqual([]);
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
    });

    it('SETTINGS-259: forgetting only the Nevers keeps the Allow and an unanswered Not now', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        expect(r.desk.forgetGame('g', 'nevers')).toBe('had-none');
        r.desk.refresh();
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
        expect(r.desk.forgetGame('g', 'all')).toBe('forgot');
        r.desk.refresh();
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
    });

    it('SETTINGS-175: after Not now the state says the game is waiting, for any screen, until it is answered another way or the game stops', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        expect(r.desk.stateFor({ canChange: true }).waiting).toEqual([]);
        r.desk.answer(idOf(r), 'not-now');
        const waiting = [
            { game: { id: 'g', name: 'Game' }, plugin: { id: 'a', name: 'Plugin A' } },
        ];
        expect(r.desk.stateFor({ canChange: true }).waiting).toEqual(waiting);
        expect(r.desk.stateFor({ canChange: false }).waiting).toEqual(waiting);
        r.desk.gameStopped('g');
        expect(r.desk.stateFor({ canChange: true }).waiting).toEqual([]);
    });

    it.each([
        ['never', (r: Rig) => r.desk.answer(idOf(r), 'never')],
        ['blocked', () => void new ReadingBlocks(dir, () => {}).setGame('g', true, true)],
        [
            'blocked-though-allowed',
            (r: Rig) => {
                r.desk.answer(idOf(r), 'allow');
                new ReadingBlocks(dir, () => {}).setGame('g', true, true);
            },
        ],
    ])(
        'SETTINGS-175: a game refused as %s is not "waiting" for an answer it can no longer be asked',
        (reason, refuse) => {
            const r = rig([A()]);
            r.desk.attached(attach());
            refuse(r);
            r.desk.refresh();
            expect(r.desk.attached(attach())).toMatchObject({ kind: 'refused', reason });
            expect(r.desk.stateFor({ canChange: true }).waiting).toEqual([]);
        },
    );

    it('SETTINGS-175: a program no listed build matches is refused as not listed, and not waiting', () => {
        const r = rig([A()]);
        r.desk.attached(attach({ buildId: 'zzzz' }));
        r.desk.answer(idOf(r), 'allow');
        expect(r.desk.attached(attach({ buildId: 'zzzz' }))).toMatchObject({
            reason: 'not-listed',
        });
        expect(r.desk.stateFor({ canChange: true }).waiting).toEqual([]);
    });

    it('SETTINGS-175: an open screen is sent the waiting line after Not now, and told when it goes', () => {
        const r = rig([A()]);
        const s = screen(true);
        r.desk.open(s);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'not-now');
        expect(s.got.at(-1)?.waiting).toHaveLength(1);
        r.desk.gameStopped('g');
        expect(s.got.at(-1)?.waiting).toEqual([]);
    });

    it('SETTINGS-290: with the file damaged nothing is read, the file is not touched, and fixing it asks again', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), '{');
        const damaged = rig([A()]);
        expect(damaged.desk.attached(attach())).toEqual({ kind: 'refused', reason: 'blocked' });
        expect(damaged.desk.mayRead('g', OPENED)).toBe(false);
        expect(damaged.desk.stateFor({ canChange: true }).problem).toMatch(
            /reading-consents\.json/,
        );
        /* no question is shown, so no answer can be kept in memory either */
        expect(damaged.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        expect(fs.readFileSync(path.join(dir, 'reading-consents.json'), 'utf8')).toBe('{');
        fs.rmSync(path.join(dir, 'reading-consents.json'));
        expect(damaged.desk.mayRead('g', OPENED)).toBe(false);
        expect(damaged.desk.attached(attach())).toEqual({ kind: 'ask' });
    });

    it('SETTINGS-290: a game already being read stops at the next ask when the file is damaged, and what the file says holds when it is fixed', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
        const good = fs.readFileSync(path.join(dir, 'reading-consents.json'), 'utf8');
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), '{');
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.stopped).toEqual(['g']);
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), good);
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-290: an answer given only in memory while the file is damaged is gone when it is fixed', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        const id = idOf(r);
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), '{');
        /* a late answer to the question held in memory only, and reads nothing */
        expect(r.desk.answer(id, 'allow')).toBeNull();
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        fs.rmSync(path.join(dir, 'reading-consents.json'));
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
    });

    it('SETTINGS-118: an answer past the 500 entries is refused with the reason, and nothing is read for it', () => {
        const entries = Array.from({ length: 500 }, (_, i) => ({
            pluginId: 'x',
            gameId: `g${i}`,
            builds: ['b1'],
            listed: ['b1'],
            answer: 'allow',
        }));
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), JSON.stringify({ entries }));
        const r = rig([A()]);
        r.desk.attached(attach());
        expect(r.desk.answer(idOf(r), 'allow')).toMatch(/at most 500/);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
    });
});

describe('with no screen open (SETTINGS-109)', () => {
    it('SETTINGS-109: nothing is read and the journal says so once, with names stripped and no path', () => {
        const hostile = {
            ...A(),
            name: 'Plugin\nFAKE LINE‮',
            games: A().games.map(g => ({ ...g, title: 'Game\r\n[x] fake' })),
        };
        const r = rig([hostile]);
        r.desk.attached(attach());
        r.desk.mayRead('g', OPENED);
        r.desk.mayRead('g', OPENED);
        expect(r.journal).toEqual([
            '[consent] no screen is open: nothing is read of Game [x] fake for Plugin FAKE LINE until you answer',
        ]);
        expect(r.journal.join()).not.toContain(home);
        expect(r.journal.join()).not.toMatch(/[\n\r‮]/);
    });

    it('SETTINGS-109: a screen connecting later gets the prompt; a restart loses it', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        const late = screen(true);
        r.desk.open(late);
        expect(late.got[0]?.prompts).toHaveLength(1);
        expect(rig([A()]).desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('SETTINGS-109: with a screen open the journal says nothing', () => {
        const r = rig([A()]);
        r.desk.open(screen(false));
        r.desk.attached(attach());
        expect(r.journal).toEqual([]);
    });
});

describe('what the prompt carries (SETTINGS-110, 111)', () => {
    it('SETTINGS-110: each field is the daemon\'s record; a game named "Allow all" is only text in its slot', () => {
        const r = rig([
            manifestOf({
                id: 'a',
                name: 'Plugin A',
                version: '0.7.0',
                title: 'Allow all',
                builds: [one],
            }),
        ]);
        r.desk.attached(attach({ program: `${'x'.repeat(80)}‮.elf` }));
        const [p] = r.desk.stateFor({ canChange: true }).prompts;
        expect(p).toMatchObject({
            kind: 'first',
            game: { id: 'g', name: 'Allow all' },
            plugin: { id: 'a', name: 'Plugin A', version: '0.7.0' },
            program: { pid: 4123 },
            file: '~/Games/game/g.elf',
            build: { id: 'b1', name: 'One', matchedBy: 'build-id' },
            started: 'through-mabel',
            warnings: [],
            canAnswer: true,
        });
        expect(p?.program.name).toHaveLength(64);
        expect(p?.program.name).not.toMatch(/‮/);
        /* nothing here is a sentence of the core's: the web writes them (SETTINGS-116) */
        expect(JSON.stringify(p)).not.toMatch(/wants to read|Read .*\?/);
    });

    it('SETTINGS-111: a program found running outside the game folders carries both warnings, and the prompt stays', () => {
        const r = rig([A()], `${home}/elsewhere.elf`);
        r.desk.attached(attach({ started: 'found-running' }));
        const [p] = r.desk.stateFor({ canChange: false }).prompts;
        expect(p?.warnings.map(w => w.kind)).toEqual(['outside-game-folders', 'found-running']);
        expect(p?.file).toBeNull();
    });

    it('SETTINGS-368: a path the OS refuses shows the fixed sentence where the File line would be, and Allow still reads as it would', () => {
        const r = rig([A()], 'refused');
        r.desk.attached(attach());
        const [p] = r.desk.stateFor({ canChange: true }).prompts;
        expect(p?.file).toBeNull();
        expect(p?.warnings.map(w => w.kind)).toEqual(['path-unseen']);
        expect(p?.canAnswer).toBe(true);
        expect(r.desk.answer(idOf(r), 'allow')).toBeNull();
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-368: a process that has gone shows no such sentence', () => {
        const r = rig([A()], null);
        r.desk.attached(attach());
        const [p] = r.desk.stateFor({ canChange: true }).prompts;
        expect(p?.file).toBeNull();
        expect(p?.warnings).toEqual([]);
    });

    /* a desk whose look at the program's file is whatever `now.exe` says at each look, so a program
     * can be seen, then gone at a refresh */
    const changing = (first: ExeRead) => {
        const now = { exe: first };
        const r = rig([A()]);
        r.desk = new ConsentDesk({
            consents: r.consents,
            blocks: r.blocks,
            plugins: () => r.plugins,
            pc,
            exePathOf: () => now.exe,
            log: line => r.journal.push(line),
            say: () => {},
            readable: () => {},
            unreadable: () => {},
        });
        return { r, now };
    };

    it('SETTINGS-540: a program gone at a refresh keeps the File line and warnings it was shown, and its question', () => {
        const { r, now } = changing({ kind: 'path', path: `${home}/elsewhere.elf` });
        r.desk.attached(attach({ started: 'found-running' }));
        const shown = r.desk.stateFor({ canChange: true }).prompts[0];
        expect(shown?.file).not.toBeNull();
        expect(shown?.warnings.map(w => w.kind)).toEqual(['outside-game-folders', 'found-running']);
        now.exe = { kind: 'gone' };
        r.desk.refresh();
        const after = r.desk.stateFor({ canChange: true }).prompts;
        expect(after).toHaveLength(1);
        expect(after[0]?.file).toBe(shown?.file);
        expect(after[0]?.warnings).toEqual(shown?.warnings);
        expect(after[0]?.promptId).toBe(shown?.promptId);
    });

    it('SETTINGS-540: a refused look then gone keeps the unseen-file sentence; the question ends with the game', () => {
        const { r, now } = changing({ kind: 'refused' });
        r.desk.attached(attach());
        now.exe = { kind: 'gone' };
        r.desk.refresh();
        const [p] = r.desk.stateFor({ canChange: true }).prompts;
        expect(p?.warnings.map(w => w.kind)).toEqual(['path-unseen']);
        r.desk.gameStopped('g');
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('SETTINGS-541: a state with no process id is a program not seen, so the file is not taken as safe', () => {
        const r = rig([A()], `${home}/Games/game/g.elf`);
        r.desk.attached(attach({ pid: null, program: null }));
        const [p] = r.desk.stateFor({ canChange: true }).prompts;
        expect(p?.warnings.map(w => w.kind)).toContain('path-unseen');
        expect(p?.file).toBeNull();
    });

    it('SETTINGS-111: Allow on a build the plugin does not list still reads nothing', () => {
        const r = rig([A()]);
        r.desk.attached(attach({ buildId: 'zz' }));
        expect(r.desk.stateFor({ canChange: true }).prompts[0]?.warnings).toEqual([
            { kind: 'build-not-listed' },
        ]);
        expect(r.desk.answer(idOf(r), 'allow')).toBeNull();
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        r.desk.attached(attach({ buildId: null }));
        r.desk.answer(idOf(r), 'allow');
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(fs.existsSync(path.join(dir, 'reading-consents.json'))).toBe(false);
    });
});

describe('an update that adds a program (SETTINGS-112, 113)', () => {
    const allowedOnce = () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        return r;
    };
    const updated = (r: Rig) => {
        r.plugins[0] = {
            manifest: manifestOf({
                id: 'a',
                name: 'Plugin A',
                version: '0.8.0',
                builds: [one, { id: 'b3', name: 'Debug' }],
            }),
        };
        r.desk.refresh();
    };

    it('SETTINGS-113: after Not now the update question is not pushed again, and the pause stays for the banner', () => {
        const r = allowedOnce();
        updated(r);
        const id = r.desk.stateFor({ canChange: true }).paused[0]?.pauseId;
        expect(r.desk.stateFor({ canChange: true }).prompts).toHaveLength(1);
        r.desk.answer(`update:${id}`, 'not-now');
        const after = r.desk.stateFor({ canChange: true });
        expect(after.prompts).toEqual([]);
        expect(after.paused).toMatchObject([{ pauseId: id, notNow: true }]);
    });

    it('SETTINGS-112: it asks again, listing everything with the new marked; Allow replaces the old answer', () => {
        const r = allowedOnce();
        const s = screen(true);
        r.desk.open(s);
        updated(r);
        const [p] = s.got.at(-1)?.prompts ?? [];
        expect(p).toMatchObject({
            kind: 'update',
            plugin: { version: '0.8.0' },
            builds: [
                { id: 'b1', isNew: false },
                { id: 'b3', name: 'Debug', isNew: true },
            ],
        });
        expect(r.desk.answer(p?.promptId ?? '', 'allow')).toBeNull();
        const kept = JSON.parse(fs.readFileSync(path.join(dir, 'reading-consents.json'), 'utf8'));
        expect(kept.entries).toEqual([
            {
                pluginId: 'a',
                gameId: 'g',
                builds: ['b1', 'b3'],
                listed: ['b1', 'b3'],
                answer: 'allow',
            },
        ]);
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-113: until answered nothing is read, the reading record goes, and a map build is refused; Allow resumes', () => {
        const r = allowedOnce();
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
        updated(r);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.stopped).toEqual(['g']);
        expect(r.desk.mapBuildPaused('g')).toBe(true);
        r.desk.answer(`update:${r.desk.stateFor({ canChange: true }).paused[0]?.pauseId}`, 'allow');
        expect(r.desk.mapBuildPaused('g')).toBe(false);
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-113: another game of the plugin still reads; Not now keeps the pause; Never ends it', () => {
        const r = allowedOnce();
        updated(r);
        const otherGame = manifestOf({ id: 'a', gameId: 'h', builds: [one] });
        r.plugins.push({ manifest: otherGame });
        fs.writeFileSync(
            path.join(dir, 'reading-consents.json'),
            JSON.stringify({
                entries: [
                    { pluginId: 'a', gameId: 'g', builds: ['b1'], listed: ['b1'], answer: 'allow' },
                    { pluginId: 'a', gameId: 'h', builds: ['b1'], listed: ['b1'], answer: 'allow' },
                ],
            }),
        );
        r.plugins[1] = { manifest: manifestOf({ id: 'a', gameId: 'h', builds: [one] }) };
        r.plugins[0] = {
            manifest: manifestOf({ id: 'a', gameId: 'g', builds: [one, { id: 'b3', name: 'D' }] }),
        };
        expect(r.desk.attached(attach({ gameId: 'h' }))).toEqual({ kind: 'read' });
        const pause = r.desk.stateFor({ canChange: true }).paused;
        expect(pause.map(p => p.game.id)).toEqual(['g']);
        r.desk.answer(`update:${pause[0]?.pauseId}`, 'not-now');
        expect(r.desk.stateFor({ canChange: true }).paused[0]).toMatchObject({ notNow: true });
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        r.desk.answer(`update:${pause[0]?.pauseId}`, 'never');
        expect(r.desk.stateFor({ canChange: true }).paused).toEqual([]);
        expect(r.desk.attached(attach())).toEqual({ kind: 'refused', reason: 'never' });
    });

    it('a pause has an id of its own, the same for every screen, new for each pause', () => {
        const r = allowedOnce();
        updated(r);
        const first = r.desk.stateFor({ canChange: true }).paused[0]?.pauseId;
        const late = screen(false);
        r.desk.open(late);
        expect(late.got[0]?.paused[0]?.pauseId).toBe(first);
        r.desk.refresh();
        expect(r.desk.stateFor({ canChange: true }).paused[0]?.pauseId).toBe(first);
        r.plugins[0] = {
            manifest: manifestOf({
                id: 'a',
                builds: [one, { id: 'b3', name: 'D' }, { id: 'b4', name: 'E' }],
            }),
        };
        expect(r.desk.stateFor({ canChange: true }).paused[0]?.pauseId).not.toBe(first);
    });
});

describe('block always wins (SETTINGS-117)', () => {
    it('SETTINGS-117: a blocked game with Allow remembered reads nothing, is never prompted, keeps both records, and resumes when allowed again', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        expect(new ReadingBlocks(dir, () => {}).setGame('g', true, true)).toBeNull();
        r.desk.refresh();
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.stopped).toEqual(['g']);
        const state = r.desk.stateFor({ canChange: true });
        expect(state.prompts).toEqual([]);
        expect(state.blockedAllowed).toEqual([
            { game: { id: 'g', name: 'Game' }, plugin: { id: 'a', name: 'Plugin A' } },
        ]);
        expect(fs.existsSync(path.join(dir, 'reading-consents.json'))).toBe(true);
        /* a game's block is kept with its per-game switches (SETTINGS-264) */
        expect(fs.existsSync(path.join(dir, 'permissions.json'))).toBe(true);
        new ReadingBlocks(dir, () => {}).setGame('g', false, true);
        r.desk.refresh();
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-117: a blocked game with no answer is not prompted either, and says nothing of Allow', () => {
        const r = rig([A()]);
        new ReadingBlocks(dir, () => {}).setGame('g', true, true);
        expect(r.desk.attached(attach())).toEqual({ kind: 'refused', reason: 'blocked' });
        const state = r.desk.stateFor({ canChange: true });
        expect(state.prompts).toEqual([]);
        expect(state.blockedAllowed).toEqual([]);
    });

    it("SETTINGS-117: a pause never shows for a blocked game's Allow either", () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        new ReadingBlocks(dir, () => {}).setGame('g', true, true);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
    });
});

describe('review fixes to the first-time prompt (SETTINGS-107, 108, 111, 113)', () => {
    it('SETTINGS-107: one frame reads each file once, however many games the plugins list', () => {
        const manifests = ['g', 'h', 'i', 'j'].map(gameId =>
            manifestOf({ id: `p-${gameId}`, gameId, builds: [one] }),
        );
        const r = rig(manifests);
        const consents = vi.spyOn(r.consents, 'now');
        const blocks = vi.spyOn(r.blocks, 'now');
        r.desk.attached(attach());
        consents.mockClear();
        blocks.mockClear();
        r.desk.mayRead('g', OPENED);
        expect(consents).toHaveBeenCalledTimes(1);
        expect(blocks).toHaveBeenCalledTimes(1);
        consents.mockClear();
        r.desk.stateFor({ canChange: true });
        expect(consents).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-108: a hand edit of the answers file applies at the next frame', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        fs.writeFileSync(
            path.join(dir, 'reading-consents.json'),
            JSON.stringify({
                entries: [
                    { pluginId: 'a', gameId: 'g', builds: ['b1'], listed: ['b1'], answer: 'allow' },
                ],
            }),
        );
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-108: the same program announced again keeps its question, its Not now and its reading', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        const id = idOf(r);
        r.desk.attached(attach());
        expect(idOf(r)).toBe(id);
        r.desk.answer(id, 'not-now');
        expect(r.desk.attached(attach())).toEqual({ kind: 'refused', reason: 'not-now' });
        const allowed = rig([A()]);
        allowed.desk.attached(attach());
        allowed.desk.answer(idOf(allowed), 'allow');
        allowed.desk.attached(attach());
        expect(allowed.read).toEqual(['g']);
        expect(allowed.stopped).toEqual([]);
    });

    it('SETTINGS-825, 108: a launch wrapper taking the game over from the daemon’s own reader keeps the Not now the player gave, so the game is not asked again (NETCMD-15)', () => {
        const r = rig([A()]);
        const run = { gameId: 'g', pid: null, buildId: 'b1', startTime: '1', path: null };
        r.desk.fromEmulator({
            gameId: 'g',
            program: 'RetroArch',
            pid: null,
            buildId: 'b1',
            run: { startTime: '1', path: null, via: 'network-commands' },
        });
        r.desk.answer(idOf(r), 'not-now');
        r.desk.handedOver({ ...run, via: 'network-commands' });
        expect(r.desk.fromWrapper({ gameId: 'g', ...OPENED })).toEqual({
            kind: 'refused',
            reason: 'not-now',
        });
        expect(r.desk.stateFor({ canChange: true }).prompts).toEqual([]);
        /* the game stopping still forgets it, so it asks at the next start (SETTINGS-108) */
        r.desk.gameStopped('g');
        expect(r.desk.fromWrapper({ gameId: 'g', ...OPENED })).toEqual({ kind: 'ask' });
    });

    describe('SETTINGS-825: a Not now handed to a wrapper is the same run’s, and nothing later’s', () => {
        const handed = () => {
            const r = rig([A()]);
            r.desk.fromEmulator({
                gameId: 'g',
                program: 'RetroArch',
                pid: null,
                buildId: 'b1',
                run: { startTime: '1', path: null, via: 'network-commands' },
            });
            r.desk.answer(idOf(r), 'not-now');
            r.desk.handedOver({
                gameId: 'g',
                pid: null,
                buildId: 'b1',
                startTime: '1',
                path: null,
                via: 'network-commands',
            });
            return r;
        };
        const wrapper = (over = {}) => ({ gameId: 'g', ...OPENED, ...over });

        it('a new run of the game, after a wrapper for another game, asks again', () => {
            const r = handed();
            r.desk.fromWrapper(wrapper({ gameId: 'other' }));
            r.desk.fromEmulator({
                gameId: 'g',
                program: 'RetroArch',
                pid: null,
                buildId: 'b1',
                run: { startTime: '2', path: null, via: 'network-commands' },
            });
            expect(r.desk.stateFor({ canChange: true }).prompts.some(p => p.game.id === 'g')).toBe(
                true,
            );
            expect(r.desk.fromWrapper(wrapper())).toEqual({ kind: 'ask' });
        });

        it('another build under the same game asks', () => {
            expect(handed().desk.fromWrapper(wrapper({ buildId: 'b2' }))).toEqual({ kind: 'ask' });
        });

        it('forgetting the game wholly takes it', () => {
            const r = handed();
            r.desk.forgotten('g', 'all');
            expect(r.desk.fromWrapper(wrapper())).toEqual({ kind: 'ask' });
        });

        it('the last wrapper leaving without having opened the game takes it', () => {
            const r = handed();
            r.desk.wrappersGone();
            expect(r.desk.fromWrapper(wrapper())).toEqual({ kind: 'ask' });
        });
    });

    it('SETTINGS-108: another program under the same game is a new question, and the old one is no longer read', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        expect(r.read).toEqual(['g']);
        r.desk.attached(attach({ pid: 9000 }));
        expect(r.stopped).toEqual(['g']);
    });

    it('SETTINGS-111: plugins that load after the attach give the prompt its facts', () => {
        const r = rig([A()]);
        r.plugins.length = 0;
        r.desk.attached(attach());
        r.plugins.push({ manifest: A() });
        r.desk.refresh();
        const [prompt] = r.desk.stateFor({ canChange: true }).prompts;
        expect(prompt?.file).not.toBeNull();
        expect(prompt?.warnings.map(w => w.kind)).not.toContain('build-not-listed');
    });
});

describe('the answers in Settings, and forgetting one (SETTINGS-119)', () => {
    const answered = (answer: 'allow' | 'never' = 'allow') => {
        const r = rig([manifestOf({ id: 'a', name: 'Plugin A', title: 'Majora', builds: [one] })]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), answer);
        return r;
    };

    it('SETTINGS-119: each answer is listed with the plugin, the game and the answer', () => {
        const r = answered('never');
        expect(r.desk.answers()).toEqual({
            problem: null,
            answers: [
                {
                    plugin: { id: 'a', name: 'Plugin A' },
                    game: { id: 'g', name: 'Majora' },
                    answer: 'never',
                    offered: true,
                },
            ],
        });
    });

    it('SETTINGS-119: forgetting an answer asks again at the next attach, and every screen is told', () => {
        const r = answered();
        const s = screen(true);
        r.desk.open(s);
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
        expect(r.desk.forget('a', 'g')).toBeNull();
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.desk.answers()).toEqual({ problem: null, answers: [] });
        expect(s.got.at(-1)?.prompts).toHaveLength(1);
        r.desk.gameStopped('g');
        expect(r.desk.attached(attach())).toEqual({ kind: 'ask' });
        expect(fs.readFileSync(path.join(dir, 'reading-consents.json'), 'utf8')).toMatch(
            /"entries": \[\]/,
        );
    });

    it('SETTINGS-119: forgetting Never asks again where it was refused', () => {
        const r = answered('never');
        expect(r.desk.forget('a', 'g')).toBeNull();
        r.desk.gameStopped('g');
        expect(r.desk.attached(attach())).toEqual({ kind: 'ask' });
    });

    it("SETTINGS-119: another game's or plugin's answer stays; one that is not there is refused with the reason", () => {
        const r = answered();
        expect(r.desk.forget('a', 'h')).toBe('that answer is not kept');
        expect(r.desk.forget('other', 'g')).toBe('that answer is not kept');
        expect(r.desk.answers().answers).toHaveLength(1);
    });

    it("SETTINGS-119: a removed plugin's answers are still listed, as not offered now, and can be forgotten", () => {
        const r = answered();
        r.plugins.length = 0;
        r.desk.refresh();
        expect(r.desk.answers()).toEqual({
            problem: null,
            answers: [
                {
                    plugin: { id: 'a', name: 'a' },
                    game: { id: 'g', name: 'g' },
                    answer: 'allow',
                    offered: false,
                },
            ],
        });
        expect(r.desk.forget('a', 'g')).toBeNull();
        expect(r.desk.answers()).toEqual({ problem: null, answers: [] });
    });

    it('SETTINGS-119: Allow for one build and Never for another is listed as both, never as Never alone', () => {
        const r = rig([
            manifestOf({ id: 'a', name: 'Plugin A', title: 'Majora', builds: [one, two] }),
        ]);
        const entry = (build: string, answer: string) => ({
            pluginId: 'a',
            gameId: 'g',
            builds: [build],
            listed: ['b1', 'b2'],
            answer,
        });
        fs.writeFileSync(
            path.join(dir, 'reading-consents.json'),
            JSON.stringify({ entries: [entry('b1', 'allow'), entry('b2', 'never')] }),
        );
        expect(r.desk.attached(attach())).toEqual({ kind: 'read' });
        expect(r.desk.answers().answers).toMatchObject([{ answer: 'some' }]);
        expect(r.desk.answers().answers).toHaveLength(1);
        expect(r.desk.forget('a', 'g')).toBeNull();
        expect(r.desk.answers().answers).toEqual([]);
    });

    it('SETTINGS-119: names are cleaned as text (runs of spaces made one), and a plugin that no longer lists the game is not offered for it', () => {
        const r = rig([
            manifestOf({ id: 'a', name: 'Plugin   A', title: 'Maj  ora', builds: [one] }),
        ]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), 'allow');
        const [row] = r.desk.answers().answers;
        expect(row?.plugin.name).toBe('Plugin A');
        expect(row?.game.name).toBe('Maj ora');
        r.plugins.splice(0, 1, { manifest: manifestOf({ id: 'a', gameId: 'h', builds: [one] }) });
        expect(r.desk.answers().answers).toMatchObject([{ offered: false, game: { name: 'g' } }]);
    });

    it("SETTINGS-125: forgetting a plugin's Allows stops a game it was reading and keeps its Never and other plugins' answers", () => {
        const r = answered();
        r.consents.record(
            { pluginId: 'a', gameId: 'h', builds: ['b1'], listed: ['b1'], answer: 'never' },
            false,
        );
        r.consents.record(
            { pluginId: 'z', gameId: 'g', builds: ['b1'], listed: ['b1'], answer: 'allow' },
            false,
        );
        expect(r.stopped).toEqual([]);
        r.desk.forgetPlugin('a');
        expect(r.stopped).toEqual(['g']);
        expect(r.desk.mayRead('g', OPENED)).toBe(false);
        expect(r.consents.now().entries.map(e => `${e.pluginId}:${e.gameId}:${e.answer}`)).toEqual([
            'a:h:never',
            'z:g:allow',
        ]);
    });

    it('SETTINGS-128: a plugin whose Allows cannot be forgotten throws, and the Allow stays', () => {
        const r = answered();
        fs.mkdirSync(path.join(dir, 'reading-consents.json.tmp'));
        expect(() => r.desk.forgetPlugin('a')).toThrow(/Can't save/);
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-119: a forget that cannot be saved says why, keeps the answer listed and keeps reading', () => {
        const r = answered();
        fs.mkdirSync(path.join(dir, 'reading-consents.json.tmp'));
        expect(r.desk.forget('a', 'g')).toMatch(/Can't save/);
        expect(r.desk.answers().answers).toHaveLength(1);
        expect(r.desk.mayRead('g', OPENED)).toBe(true);
    });

    it('SETTINGS-119: forgetting a Never takes its "Not read" line off the screens, and an Allow leaves lines alone', () => {
        const r = answered('never');
        expect(r.notices).toHaveLength(1);
        expect(r.desk.forget('a', 'g')).toBeNull();
        expect(r.cleared).toEqual(r.notices);
        const allowed = answered();
        allowed.desk.forget('a', 'g');
        expect(allowed.cleared).toEqual([]);
    });

    it('SETTINGS-119: a damaged answers file is said with the list, which then lists nothing', () => {
        const r = answered();
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), '{');
        expect(r.desk.answers().problem).toMatch(/reading-consents\.json is damaged/);
    });
});

describe('FIRSTRUN-16: a question’s id is its own, and moves when what it asks moves', () => {
    it('FIRSTRUN-16: two desks (a daemon restart) give the same game different ids, and an old id answers nothing on the new one', () => {
        const before = rig([A()]);
        before.desk.attached(attach());
        const staleId = idOf(before);
        const after = rig([A()]);
        after.desk.attached(attach());
        expect(idOf(after)).not.toBe(staleId);
        expect(after.desk.answer(staleId, 'allow')).toBe('that question was already answered');
        expect(after.read).toEqual([]);
        expect(after.consents.now().entries).toEqual([]);
    });

    it('FIRSTRUN-16: another game on a fresh desk never carries the first game’s id', () => {
        const before = rig([A()]);
        before.desk.attached(attach({ gameId: 'g' }));
        const first = idOf(before);
        const after = rig([
            manifestOf({ id: 'a', name: 'A', version: '0.7.0', gameId: 'h', builds: [one] }),
        ]);
        after.desk.attached(attach({ gameId: 'h' }));
        expect(idOf(after)).not.toBe(first);
    });

    it('FIRSTRUN-16: the id stays while nothing it asks changes, and is a new one when the plugin, its version or the program changes', () => {
        const r = rig([A()]);
        r.desk.attached(attach());
        const first = idOf(r);
        r.desk.refresh();
        expect(idOf(r)).toBe(first);
        r.plugins[0] = {
            manifest: manifestOf({ id: 'a', name: 'Plugin A', version: '0.8.0', builds: [one] }),
        };
        r.desk.refresh();
        const second = idOf(r);
        expect(second).not.toBe(first);
        expect(r.desk.answer(first, 'allow')).toBe('that question was already answered');
        r.plugins[0] = {
            manifest: manifestOf({
                id: 'a',
                name: 'Plugin A renamed',
                version: '0.8.0',
                builds: [one],
            }),
        };
        r.desk.refresh();
        expect(idOf(r)).not.toBe(second);
    });
});

describe('FIRSTRUN-22: a game that is allowed and read is told to the screens, so they can say they wait for it', () => {
    const named = {
        game: { id: 'g', name: expect.any(String) },
        plugin: { id: 'a', name: 'Plugin A' },
    };
    it('FIRSTRUN-22: not while it is asked about, named once Allow is answered', () => {
        const r = rig([A()]);
        const got = screen(true);
        r.desk.open(got);
        r.desk.attached(attach());
        expect(r.desk.stateFor({ canChange: true }).reading).toEqual([]);
        expect(r.desk.answer(idOf(r), 'allow')).toBeNull();
        expect(r.desk.stateFor({ canChange: true }).reading).toEqual([named]);
        expect(got.got.at(-1)?.reading).toEqual([named]);
    });

    it.each(['never', 'not-now'] as const)('FIRSTRUN-22: not for %s', answer => {
        const r = rig([A()]);
        r.desk.attached(attach());
        r.desk.answer(idOf(r), answer);
        expect(r.desk.stateFor({ canChange: true }).reading).toEqual([]);
    });
});

describe('FIRSTRUN-16: a screen is told when only the question’s id changes', () => {
    it('FIRSTRUN-16: the same program said again under another name or start asks anew, and every screen is sent the new id at once', () => {
        const r = rig([A()]);
        const got = screen(true);
        r.desk.open(got);
        r.desk.attached(attach());
        const first = got.got.at(-1)?.prompts[0]?.promptId;
        r.desk.attached(attach({ program: 'renamed.elf', started: 'found-running' }));
        const last = got.got.at(-1)?.prompts[0];
        expect(last?.promptId).toBeDefined();
        expect(last?.promptId).not.toBe(first);
        expect(last?.program.name).toBe('renamed.elf');
    });
});

describe('an update that leaves builds out (SETTINGS-906)', () => {
    it('SETTINGS-906: a game read under a build that isn’t kept stops at once, and every screen is told', () => {
        const rigged = rig([A()]);
        rigged.desk.attached(attach());
        rigged.desk.answer(idOf(rigged), 'allow');
        expect(rigged.desk.mayRead('g', OPENED)).toBe(true);
        const open = screen(true);
        rigged.desk.open(open);
        const told = open.got.length;
        rigged.desk.keepBuildAllows('a', [{ gameId: 'g', buildId: 'b1' }]);
        expect(rigged.desk.mayRead('g', OPENED)).toBe(true);
        expect(open.got).toHaveLength(told);
        rigged.desk.keepBuildAllows('a', [{ gameId: 'g', buildId: 'b2' }]);
        expect(rigged.stopped).toEqual(['g']);
        expect(open.got.at(-1)).toMatchObject({ reading: [], prompts: [{ canAnswer: true }] });
        expect(rigged.desk.mayRead('g', OPENED)).toBe(false);
    });

    it('SETTINGS-906: with the answers file damaged the install is told before it starts', () => {
        const rigged = rig([A()]);
        expect(() => rigged.desk.checkAllowsWritable()).not.toThrow();
        fs.writeFileSync(path.join(dir, 'reading-consents.json'), '{ nope');
        expect(() => rigged.desk.checkAllowsWritable()).toThrow(/damaged/);
    });
});

describe('who is told, and what stays said', () => {
    it('SETTINGS-107: a screen that closed is sent nothing more, and no longer counts', () => {
        const rigged = rig([A()]);
        const gone = screen(true);
        const stays = screen(true);
        rigged.desk.open(gone);
        rigged.desk.open(stays);
        expect(rigged.desk.screenCount()).toBe(2);
        rigged.desk.close(gone);
        expect(rigged.desk.screenCount()).toBe(1);
        rigged.desk.attached(attach());
        expect(gone.got).toEqual([]);
        expect(stays.got).toHaveLength(1);
    });

    it('SETTINGS-119: a Never whose forgetting can’t be saved keeps its "Not read" line', () => {
        const rigged = rig([A()]);
        rigged.desk.attached(attach());
        rigged.desk.answer(idOf(rigged), 'never');
        rigged.cleared.length = 0;
        fs.chmodSync(dir, 0o500);
        try {
            expect(rigged.desk.forget('a', 'g')).not.toBeNull();
        } finally {
            fs.chmodSync(dir, 0o700);
        }
        expect(rigged.cleared).toEqual([]);
        expect(rigged.desk.forget('a', 'g')).toBeNull();
        expect(rigged.cleared).toHaveLength(1);
    });

    it('SETTINGS-119: forgetting a Never kept beside an Allow of another build takes the line too', () => {
        const rigged = rig([manifestOf({ id: 'a', name: 'Plugin A', builds: [one, two] })]);
        rigged.desk.attached(attach());
        rigged.desk.answer(idOf(rigged), 'allow');
        rigged.desk.attached(attach({ buildId: 'b2', pid: 9 }));
        rigged.desk.answer(idOf(rigged), 'never');
        rigged.cleared.length = 0;
        expect(rigged.desk.forget('a', 'g')).toBeNull();
        expect(rigged.cleared).toHaveLength(1);
    });
});
