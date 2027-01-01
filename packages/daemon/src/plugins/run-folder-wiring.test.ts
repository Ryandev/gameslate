import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { daemonConsent } from '../attach/consent-wiring.js';
import { ReadingNow } from '../attach/reading-now.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { UNDER_A_WRAPPER } from '../testing/consent.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import type { ReadPlace } from '@mabelguide/sdk';
import { PluginControl } from './control.js';
import { reconcilePermissions } from './permission-host.js';
import { foundFolderPosts } from './found-folders.js';

/* GAMEDIR-40..43 over the real parts: the consent desk the daemon makes (`daemonConsent`), the
 * plugin control and the record of folders. A hook that does nothing fails here. */

let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-run-wiring-')));
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const MOVE = "Move the game's folder to ~/Games and start it again.";
const main = { label: 'port', folders: ['~/Games/g'], files: ['*.o2r', 'mods/*.o2r'] };
const rom = { label: 'rom', folders: ['~/ROMs/n64'], partial: true, extensions: ['.z64'] };

function rig(inputs: unknown[] = [main, rom]) {
    const cfg = path.join(home, 'cfg');
    fs.mkdirSync(cfg);
    const lines: string[] = [];
    const starts: Array<{ inputs: string[] }> = [];
    const world = loaded();
    const game = world.plugins[0]!.manifest.games[0]!;
    Object.assign(game, {
        inputs,
        builds: [
            { id: 'b1', name: 'One', kind: 'program' },
            { id: 'b2', name: 'Two', kind: 'program' },
        ],
    });
    const running = new RunningFolders(
        cfg,
        l => lines.push(l),
        () => {
            throw new Error('the process is never asked');
        },
    );
    let control: PluginControl | null = null;
    const desk = daemonConsent(cfg, {
        control: () => control,
        say: () => {},
        reading: new ReadingNow(() => 0),
        unread: () => {},
        changed: () => {},
        exePathOf: () => ({ kind: 'gone' }),
        ...UNDER_A_WRAPPER,
    });
    const blocks = new ReadingBlocks(cfg, () => {});
    const job = {
        done: Promise.resolve({
            built: 1,
            upToDate: 0,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        }),
        cancel() {},
        enterPlace() {},
        hurry() {},
    };
    control = new PluginControl({
        loaded: world,
        fileGrants: grantsFor(cfg, world),
        consent: desk,
        startAssetJob: ((_e: unknown, started: { inputs: string[] }) => {
            starts.push(started);
            return job;
        }) as never,
        downloads: { fileFor: () => Promise.reject(new Error('no')) },
        blocks,
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/x',
        localAssetsDir: path.join(home, 'la'),
        currentLocation: () => null,
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: (l: string) => lines.push(l),
        gameFolders: () => gameFolderRoots(home, () => {}, undefined, running),
        refreshFolders: () => Promise.resolve(),
    });
    const c = control;
    const put = (...p: string[]) => {
        const f = path.join(home, ...p);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'x');
    };
    const see = (dir: string, over: Record<string, unknown> = {}) =>
        desk.fromProgram({
            gameId: game.id,
            program: 'soh.exe',
            pid: 1,
            buildId: 'b1',
            run: { startTime: '1', path: path.join(home, dir, 'soh.exe') },
            ...over,
        });
    const allow = () =>
        desk.answer(desk.stateFor({ canChange: true }).prompts[0]!.promptId, 'allow');
    const view = () => {
        const g = c.list(undefined, true)[0]!.games[0]!;
        return { sources: g.sources, unoffered: g.unoffered, found: g.found };
    };
    const yes = () =>
        foundFolderPosts(c)['/api/plugins/game-folder']!({
            gameId: game.id,
            id: view().found!.id,
            use: true,
        });
    /* a second game of the plugin, that builds maps too */
    const addGame = (id: string, folders: string[]) => {
        world.plugins[0]!.manifest.games.push({
            ...game,
            id,
            title: id,
            inputs: [{ label: id, folders, files: ['*.o2r'] }],
        });
        world.assets.set(id, world.assets.get(game.id)!);
    };
    return {
        ...{ desk, control: c, put, see, allow, view, yes, lines, starts, addGame },
        job,
        game,
        gameId: game.id,
    };
}

describe('GAMEDIR-40..43: from the Allow to a started build, through the real parts', () => {
    it('nothing before the Allow, the folder after it, the yes, then a build from exactly that folder', async () => {
        const r = rig();
        r.put('Apps', 'soh', 'oot.o2r');
        r.see('Apps/soh');
        expect(r.view().found).toBeNull();
        expect(r.allow()).toBeNull();
        expect(r.view().found).toMatchObject({ folder: '~/Apps/soh' });
        expect(r.yes()).toBeNull();
        const { sources } = r.view();
        r.desk.gameStopped(r.gameId);
        expect(r.control.startJob(r.gameId, sources[0]!.folder)).toBeNull();
        await new Promise(x => setTimeout(x, 5));
        expect(r.starts[0]!.inputs).toEqual([path.join(home, 'Apps/soh/oot.o2r')]);
    });

    it('GAMEDIR-43: Forget takes the Allow away and the folder with it', () => {
        const r = rig();
        r.put('Apps', 'soh', 'oot.o2r');
        r.see('Apps/soh');
        r.allow();
        expect(r.view().found).not.toBeNull();
        r.desk.forget('demo', r.gameId);
        expect(r.view().found).toBeNull();
    });

    it('GAMEDIR-43: the game stopping forgets the folder that was only offered', () => {
        const r = rig();
        r.put('Apps', 'soh', 'oot.o2r');
        r.see('Apps/soh');
        r.allow();
        r.desk.gameStopped(r.gameId);
        expect(r.view().found).toBeNull();
    });

    it('GAMEDIR-43: another run taking the place frees the first run’s folder before its own Allow', () => {
        const r = rig();
        r.put('Apps', 'one', 'oot.o2r');
        r.see('Apps/one');
        r.allow();
        r.see('Apps/two', {
            pid: 2,
            buildId: 'b2',
            run: { startTime: '2', path: path.join(home, 'Apps/two/soh.exe') },
        });
        expect(r.view().found).toBeNull();
    });
});

describe('SETTINGS-671: "Use this folder" ends the hold on the game’s maps, through the real parts', () => {
    it('the game’s only folder was off: the yes makes the agreed folder on, the build starts from it and the page offers it', async () => {
        const r = rig();
        r.put('Games', 'g', 'oot.o2r');
        expect(r.control.setFolderBlocked('~/Games/g', true)).toBeNull();
        r.put('Apps', 'soh', 'oot.o2r');
        r.see('Apps/soh');
        r.allow();
        expect(r.yes()).toBeNull();
        const agreed = r.view().sources.find(s => s.folder !== '~/Games/g');
        expect(agreed).toBeDefined();
        expect(agreed?.blocked).toBe(false);
        r.desk.gameStopped(r.gameId);
        expect(r.control.startJob(r.gameId, agreed!.folder)).toBeNull();
        await new Promise(x => setTimeout(x, 5));
        expect(r.starts[0]!.inputs).toEqual([path.join(home, 'Apps/soh/oot.o2r')]);
        /* the folder switched off before stays off */
        expect(r.view().sources.find(s => s.folder === '~/Games/g')?.blocked).toBe(true);
    });
});

describe('FILES-43, 44: a switched-off folder inside one that is read', () => {
    const outer = { label: 'x', folders: ['~/Games/x'], files: ['*.o2r', 'mods/*.o2r'] };
    const inner = { label: 'm', folders: ['~/Games/x/mods'], files: ['*.o2r'] };
    const X = '~/Games/x';
    const MODS = '~/Games/x/mods';
    const world = (inputs: unknown[] = [outer, inner]) => {
        const r = rig(inputs);
        r.put('Games/x', 'a.o2r');
        r.put('Games/x/mods', 'm.o2r');
        const off = (folder: string) =>
            expect(r.control.permissions.setFolder(r.gameId, folder, false)).toBeNull();
        const game = () => r.control.list(undefined, true)[0]!.games[0]!;
        const places = () => r.control.list(undefined, true)[0]!.files.places ?? [];
        const reads = async (folder: string) => {
            const refused = r.control.startJob(r.gameId, folder);
            if (refused !== null) return refused;
            await new Promise(x => setTimeout(x, 5));
            return r.starts.at(-1)!.inputs.map(f => path.relative(home, f));
        };
        return { ...r, off, game, places, reads };
    };

    it('FILES-43: a build from the folder around it is not handed its files, and the list says it is off', async () => {
        const w = world();
        expect(await w.reads(X)).toEqual(['Games/x/a.o2r', 'Games/x/mods/m.o2r']);
        w.off(MODS);
        expect(await w.reads(X)).toEqual(['Games/x/a.o2r']);
        const list = w.places();
        const at = (folder: string, sub: string | null) =>
            list.find(p => p.folder === folder && p.sub === sub);
        expect(at(X, null)).toMatchObject({ here: true });
        expect(at(X, null)).not.toHaveProperty('blocked');
        expect(at(X, 'mods')).toMatchObject({ here: true, blocked: 'folder' });
        expect(w.game().build).toMatchObject({ folder: X, missing: false });
    });

    it('FILES-43: with every file in the switched-off one, the folder counts as off and no build starts from it', async () => {
        const w = world();
        fs.rmSync(path.join(home, 'Games/x/a.o2r'));
        w.off(MODS);
        expect(w.game().sources.map(s => [s.folder, s.blocked])).toEqual([
            [X, true],
            [MODS, true],
        ]);
        expect(w.game().build).toMatchObject({ missing: false });
        expect(w.game().build?.folder).toBeNull();
        expect(await w.reads(X)).toBe(
            'every file maps would be built from there is in a folder that is switched off',
        );
    });

    it('FILES-43: a * leaves out the folder that is off, and its bullet says some are', async () => {
        const w = world([{ ...outer, files: ['*/*.o2r'] }, inner]);
        w.put('Games/x/more', 'n.o2r');
        w.off(MODS);
        expect(await w.reads(X)).toEqual(['Games/x/more/n.o2r']);
        const each = w.places().find(p => p.sub === '*');
        expect(each).toMatchObject({ offInside: true });
        expect(each).not.toHaveProperty('blocked');
    });

    it('FILES-43: a named subfolder that is a link into the one that is off is off too', async () => {
        const real = { label: 'r', folders: ['~/Games/x/real'], files: ['*.o2r'] };
        const w = world([{ ...outer, files: ['*.o2r', 'linked/*.o2r'] }, real]);
        w.put('Games/x/real', 'r.o2r');
        fs.symlinkSync(path.join(home, 'Games/x/real'), path.join(home, 'Games/x/linked'));
        expect(await w.reads(X)).toEqual(['Games/x/a.o2r', 'Games/x/linked/r.o2r']);
        w.off('~/Games/x/real');
        expect(await w.reads(X)).toEqual(['Games/x/a.o2r']);
        expect(w.places().find(p => p.sub === 'linked')).toMatchObject({ blocked: 'folder' });
    });

    it('FILES-44: the folder around it off, one with its own switch on is still read, as itself only', async () => {
        const w = world();
        w.off(X);
        expect(await w.reads(X)).toBe('that folder is blocked in Settings');
        expect(await w.reads(MODS)).toEqual(['Games/x/mods/m.o2r']);
        expect(w.game().build).toMatchObject({ folder: MODS });
    });

    it('FILES-43, 44: read by its own switch, it reads nothing through a link back into the folder around it that is off', async () => {
        const w = world([outer, { ...inner, files: ['*.o2r', 'tex/*.o2r'] }]);
        w.put('Games/x/saves', 's.o2r');
        fs.symlinkSync(path.join(home, 'Games/x/saves'), path.join(home, 'Games/x/mods/tex'));
        expect(await w.reads(MODS)).toEqual(['Games/x/mods/m.o2r', 'Games/x/mods/tex/s.o2r']);
        w.off(X);
        expect(await w.reads(MODS)).toEqual(['Games/x/mods/m.o2r']);
        const tex = w.places().find(p => p.folder === MODS && p.sub === 'tex');
        expect(tex).toMatchObject({ blocked: 'folder' });
    });

    it('FILES-43: the question about a found folder marks it too', () => {
        const w = world();
        w.off(MODS);
        w.put('Apps', 'soh', 'oot.o2r');
        w.see('Apps/soh');
        w.allow();
        const asked = w.game().found!.asked;
        expect(asked.find(p => p.folder === X && p.sub === 'mods')).toMatchObject({
            blocked: 'folder',
        });
    });

    it('FILES-43: a build that failed after files were left out says so, never that they are no files of the game', async () => {
        const w = world();
        w.job.done = Promise.resolve({
            built: 0,
            upToDate: 0,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        await w.reads(X);
        expect(w.control.currentJob()?.error).toMatch(/^Nothing in that folder is a /);
        w.off(MODS);
        await w.reads(X);
        expect(w.control.currentJob()?.error).toBe(
            'Files in a folder you switched off were not read. If the maps need them, switch it on in Permissions.',
        );
    });
});

describe('SETTINGS-297: a folder switched off by a link’s name before its real path was saved beside it', () => {
    it('SETTINGS-297: gets its real path when the plugins load, so it stays off when the link goes', () => {
        const [link, real] = ['link', 'real'].map(n => path.join(home, 'Games', n)) as [
            string,
            string,
        ];
        const r = rig([{ ...main, folders: ['~/Games/link', '~/Games/real'] }]);
        r.put('Games/real', 'a.o2r');
        fs.symlinkSync(real, link);
        const file = path.join(home, 'cfg', 'reading-blocks.json');
        fs.writeFileSync(file, JSON.stringify({ games: [], folders: ['~/Games/link'] }));
        reconcilePermissions(r.control);
        fs.unlinkSync(link);
        expect(r.control.startJob(r.gameId, '~/Games/real')).toBe(
            'that folder is blocked in Settings',
        );
        /* a second pass adds nothing */
        const before = fs.readFileSync(file, 'utf8');
        reconcilePermissions(r.control);
        expect(fs.readFileSync(file, 'utf8')).toBe(before);
    });
});

describe('GAMEDIR-42: the move sentence, whole, only for a refusal of the place itself', () => {
    it.each(['Downloads', 'Desktop', 'Documents'])('%s: one sentence after the reason', place => {
        const r = rig();
        r.put(place, 'soh', 'oot.o2r');
        r.see(`${place}/soh`);
        r.allow();
        expect(r.view().unoffered).toEqual([
            {
                folder: `~/${place}/soh`,
                reason: `~/${place}/soh: in your ${place} folder. ${MOVE}`,
            },
        ]);
    });

    it('is said while other folders are listed (an empty ~/Games/g, or one holding other files)', () => {
        const r = rig();
        r.put('Downloads', 'soh', 'oot.o2r');
        fs.mkdirSync(path.join(home, 'Games/g'), { recursive: true });
        r.see('Downloads/soh');
        r.allow();
        expect(r.view().sources.length).toBeGreaterThan(0);
        expect(r.view().unoffered.map(u => u.reason)).toContain(
            `~/Downloads/soh: in your Downloads folder. ${MOVE}`,
        );
        r.put('Games', 'g', 'icons.png');
        expect(r.view().unoffered.map(u => u.reason)).toContain(
            `~/Downloads/soh: in your Downloads folder. ${MOVE}`,
        );
    });

    it('is not said while ~/Games already holds the game’s files and only a copy runs from Downloads', () => {
        const r = rig();
        r.put('Games', 'g', 'oot.o2r');
        r.put('Downloads', 'soh', 'oot.o2r');
        r.see('Downloads/soh');
        r.allow();
        expect(r.view().sources.length).toBeGreaterThan(0);
        expect(JSON.stringify(r.view().unoffered)).not.toContain('Move the game');
    });

    it('is not said for a game already in ~/Games whose mods folder is a link', () => {
        const r = rig();
        r.put('Games', 'soh', 'oot.o2r');
        r.put('elsewhere', 'a.o2r');
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(home, 'Games/soh/mods'));
        r.see('Games/soh');
        r.allow();
        const said = r.view().unoffered.map(u => u.reason);
        expect(said).toEqual(['~/Games/soh: mods leads outside it']);
    });

    it('is not said for a folder that couldn’t be checked, or for another source', () => {
        const r = rig();
        r.see('Nowhere/soh');
        r.allow();
        expect(JSON.stringify(r.view().unoffered)).not.toContain('Move the game');
    });
});

describe('GAMEDIR-40: a folder swapped for a link after the check is not offered under its target', () => {
    it('is refused, and not offered', () => {
        const r = rig();
        r.put('elsewhere', 'oot.o2r');
        fs.mkdirSync(path.join(home, 'Apps'));
        fs.symlinkSync(path.join(home, 'elsewhere'), path.join(home, 'Apps/soh'));
        r.see('Apps/soh');
        r.allow();
        expect(r.view().found).toBeNull();
        expect(r.view().unoffered.map(u => u.folder)).toEqual(['~/Apps/soh']);
    });
});

describe('FILES-41: what a question says of a folder is still so after its own yes', () => {
    type Rig = ReturnType<typeof rig>;
    const LATER = { label: 'port', folders: ['~/Games/g', '~/Games/later'], files: ['*.o2r'] };
    /* the game runs from ~/Apps/soh, and another game of the plugin has a folder and one to come */
    const running = () => {
        const r = rig([LATER]);
        r.addGame('h', ['~/Games/h', '~/Games/h-later']);
        r.put('Games', 'g', 'oot.o2r');
        r.put('Games', 'h', 'x.o2r');
        r.put('Apps', 'soh', 'oot.o2r');
        return r;
    };
    const found = (r: Rig) => {
        r.see('Apps/soh');
        r.allow();
        return r.view().found!;
    };
    const off = (places: readonly ReadPlace[]) =>
        Object.fromEntries(places.map(p => [p.shown ?? p.folder, p.blocked]));
    const listed = (r: Rig) => r.control.list(undefined, true)[0]!.files.places!;
    const gone = () => fs.rmSync(path.join(home, 'Games', 'g'), { recursive: true });
    const switchOff = (r: Rig, folder: string) =>
        expect(r.control.setFolderBlocked(folder, true)).toBeNull();

    it('FILES-41: the game’s only folder was switched off and is gone: the folder still to come is not said to be off, and isn’t when it comes', () => {
        const r = running();
        switchOff(r, '~/Games/g');
        gone();
        const { asked } = found(r);
        expect(off(asked)).toEqual({
            '~/Apps/soh': undefined,
            '~/Games/g': 'folder',
            '~/Games/later': undefined,
            '~/Games/h': undefined,
            '~/Games/h-later': undefined,
        });
        /* before the yes the game is held, and its own page says so */
        expect(off(listed(r))['~/Games/later']).toBe('folder');
        expect(r.yes()).toBeNull();
        r.put('Games', 'later', 'oot.o2r');
        r.put('Games', 'g', 'oot.o2r');
        const on = Object.fromEntries(r.view().sources.map(s => [s.folder, !s.blocked]));
        expect(on).toMatchObject({ '~/Games/later': true, '~/Games/g': false });
    });

    const CASES: [string, (r: Rig) => void][] = [
        ['nothing switched off', () => {}],
        [
            'one of the game’s two folders switched off',
            r => {
                r.put('Games', 'later', 'oot.o2r');
                switchOff(r, '~/Games/later');
            },
        ],
        ['the game’s only folder here switched off', r => switchOff(r, '~/Games/g')],
        [
            'the only one switched off, and another here since',
            r => {
                switchOff(r, '~/Games/g');
                r.put('Games', 'later', 'oot.o2r');
            },
        ],
        ['the other game’s only folder switched off', r => switchOff(r, '~/Games/h')],
        [
            'the only folder of both switched off',
            r => {
                switchOff(r, '~/Games/g');
                switchOff(r, '~/Games/h');
            },
        ],
        [
            'the old maps switch of the plugin off',
            r => expect(r.control.setFeature('demo', 'assets', false)).toBeNull(),
        ],
        ['the other game blocked', r => expect(r.control.setGameBlocked('h', true)).toBeNull()],
        [
            'the found folder itself switched off before, with no hold',
            r =>
                expect(
                    r.control.opts.blocks.setFolder(path.join(home, 'Apps', 'soh'), true, true),
                ).toBeNull(),
        ],
        [
            'the found folder itself switched off before, with the game’s maps held',
            r => {
                r.control.opts.blocks.setFolder(path.join(home, 'Apps', 'soh'), true, true);
                switchOff(r, '~/Games/g');
            },
        ],
    ];
    it.each(CASES)('FILES-41: %s: the list after the yes says the same', (_what, before) => {
        const r = running();
        before(r);
        const { asked, places } = found(r);
        expect(r.yes()).toBeNull();
        expect(off(asked)).toEqual(off(listed(r)));
        expect(off(places)['~/Apps/soh']).toBe(off(listed(r))['~/Apps/soh']);
    });

    it('FILES-41: while what was blocked can’t be read, no folder is said to be switched off', () => {
        const r = running();
        found(r);
        fs.writeFileSync(path.join(home, 'cfg', 'reading-blocks.json'), '{');
        expect(new Set(Object.values(off(r.view().found!.asked)))).toEqual(new Set(['game']));
    });

    /* agreed to for the files it had, then an update that reads more: asked about again (GAMEDIR-46) */
    const askedAgain = (r: Rig) => {
        found(r);
        expect(r.yes()).toBeNull();
        r.desk.gameStopped(r.gameId);
        r.game.inputs = [{ ...LATER, files: ['*.o2r', 'b.bin'] }];
        r.put('Apps', 'soh', 'b.bin');
    };

    it.each([
        ['with the files it was agreed for', false],
        ['with those gone', true],
    ])('FILES-40: a folder asked about again is listed once, as read, %s', (_what, emptied) => {
        const r = running();
        askedAgain(r);
        if (emptied) fs.rmSync(path.join(home, 'Apps', 'soh', 'oot.o2r'));
        r.see('Apps/soh', {
            pid: 2,
            run: { startTime: '2', path: path.join(home, 'Apps/soh/soh.exe') },
        });
        const { asked } = r.view().found!;
        const mine = asked.filter(p => p.shown === '~/Apps/soh');
        expect(mine).toHaveLength(1);
        expect(mine[0]).toMatchObject({ here: true, files: ['*.o2r', 'b.bin'] });
        expect(mine[0]).not.toHaveProperty('unused');
        expect(asked[0]).toBe(mine[0]);
        /* the PC's own list says it is not read from until the yes, once its old files are gone */
        const now = listed(r).find(p => p.shown === '~/Apps/soh');
        expect(now?.unused).toBe(emptied ? 'other' : undefined);
        expect(JSON.stringify(r.view())).not.toContain(home);
    });

    it('SETTINGS-671: a yes to a folder asked about again ends the hold too, though it was offered before', () => {
        const r = running();
        askedAgain(r);
        for (const s of r.view().sources) switchOff(r, s.folder);
        r.see('Apps/soh', {
            pid: 2,
            run: { startTime: '2', path: path.join(home, 'Apps/soh/soh.exe') },
        });
        const { asked } = r.view().found!;
        expect(off(asked)).toMatchObject({ '~/Apps/soh': undefined, '~/Games/g': 'folder' });
        expect(r.yes()).toBeNull();
        expect(off(asked)).toEqual(off(listed(r)));
        expect(r.view().sources.map(s => [s.shown ?? s.folder, s.blocked])).toEqual([
            ['~/Games/g', true],
            ['~/Apps/soh', false],
        ]);
    });
});
