import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RunningFolders } from '../game-folders/running-folders.js';
import { snapshotFiles } from './file-snapshot.js';
import { LegacyFiles } from './legacy-mirror.js';
import { PERMISSIONS_UNWRITABLE } from './game-permissions.js';
import {
    NOT_KEPT,
    NOT_OFFERED,
    NOT_THIS_GAMES_FOLDER,
    PermissionWriter,
    type PermissionHost,
} from './permission-writes.js';
import { mapsHeldFor, ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents, type ConsentEntry } from './reading-consents.js';

let dir: string;
let calls: string[];
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-perm-writes-'));
    calls = [];
});
afterEach(() => {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
});

const STORE_FILES = [
    'reading-consents.json',
    'game-folders.json',
    'permissions.json',
    'reading-blocks.json',
    'plugins.json',
];
const file = (name: string) => path.join(dir, name);
const put = (name: string, value: unknown) => fs.writeFileSync(file(name), JSON.stringify(value));
const consentEntry = (gameId: string, answer: 'allow' | 'never'): ConsentEntry => ({
    pluginId: 'demo',
    gameId,
    builds: ['b1'],
    listed: ['b1'],
    answer,
});
const answered = (entries: ConsentEntry[]) => put('reading-consents.json', { entries });
const answersOf = (): string[] => {
    const text = fs.existsSync(file('reading-consents.json'))
        ? fs.readFileSync(file('reading-consents.json'), 'utf8')
        : '{"entries":[]}';
    return (JSON.parse(text).entries as ConsentEntry[]).map(e => `${e.gameId}:${e.answer}`);
};

/* games g and h belong to plugin demo; g has maps from ~/Games/g, h has none; plugin other has k */
function rig(
    opts: {
        blocks?: ReadingBlocks;
        foldersKnown?: boolean;
        offeredFolders?: string[];
        forgetFoldersThrows?: boolean;
        otherOffersNothing?: boolean;
        /* the folders each game offers, where they differ from `offeredFolders` */
        foldersByGame?: Map<string, string[]>;
        /* a name that is a link to another folder (its real path) */
        links?: Record<string, string>;
        /* the games plugin demo offers now (it may add one later) */
        demoGames?: string[];
        /* the writer to the old files, where a test replaces it */
        legacy?: PermissionHost['legacy'];
        /* the answers store says it forgot a game and keeps what it held */
        forgetLies?: boolean;
    } = {},
) {
    const blocks = opts.blocks ?? new ReadingBlocks(dir, () => {});
    const consents = new ReadingConsents(dir, () => {});
    const running = new RunningFolders(
        dir,
        () => {},
        () => ({ exePath: () => '/nowhere/none', environment: () => '' }),
    );
    const offeredFolders = opts.offeredFolders ?? ['~/Games/g'];
    const games: Record<string, { pluginId: string; hasMaps: boolean }> = {
        g: { pluginId: 'demo', hasMaps: true },
        h: { pluginId: 'demo', hasMaps: false },
        k: { pluginId: 'other', hasMaps: true },
        c: { pluginId: 'constructor', hasMaps: false },
    };
    const host: PermissionHost = {
        blocks,
        desk: {
            forgetGame: (id, which) => {
                calls.push(`desk.forgetGame ${id} ${which}`);
                /* a store that says it forgot and kept the entry */
                return opts.forgetLies ? 'forgot' : consents.forgetGame(id, which);
            },
            forgotten: (id, which) => calls.push(`desk.forgotten ${id} ${which}`),
            answers: () => {
                const now = consents.now();
                const rows = new Map<string, 'allow' | 'never' | 'some'>();
                for (const e of now.entries) {
                    const before = rows.get(e.gameId);
                    rows.set(
                        e.gameId,
                        before === undefined || before === e.answer ? e.answer : 'some',
                    );
                }
                return {
                    problem: now.kind === 'problem' ? 'damaged answers' : null,
                    answers: [...rows].map(([gameId, answer]) => ({
                        plugin: { id: 'demo', name: 'Demo' },
                        game: { id: gameId, name: gameId },
                        answer,
                        offered: true,
                    })),
                };
            },
        },
        offered: id => games[id] ?? null,
        foldersOf: id =>
            opts.foldersByGame?.get(id) ??
            (id === 'g' || (id === 'k' && !opts.otherOffersNothing) ? offeredFolders : []),
        loadedGames: () => [
            { pluginId: 'demo', gameIds: opts.demoGames ?? ['g', 'h'] },
            { pluginId: 'other', gameIds: ['k'] },
        ],
        resolveFolder: f => opts.links?.[f] ?? f,
        nameOnScreen: d => d,
        linkTarget: f => opts.links?.[f] ?? null,
        foldersKnown: () => opts.foldersKnown ?? true,
        forgetFolders: id => {
            if (opts.forgetFoldersThrows) throw new Error('the folders record broke');
            running.forgetGame(id);
        },
        foldersProblem: () => running.problem(),
        snapshot: () => snapshotFiles(dir, STORE_FILES),
        legacy: opts.legacy ?? new LegacyFiles(dir, () => {}),
        changed: () => calls.push('changed'),
        log: line => calls.push(`log ${line}`),
    };
    return { writer: new PermissionWriter(host), blocks, running };
}
const storeWith = (gameId: string, change: { read?: boolean; live?: boolean }) => ({
    version: 1,
    games: { [gameId]: { read: true, live: true, filesAgain: false, ...change } },
    held: {},
});
const sentCalls = () => calls.filter(c => !c.startsWith('log ') && !c.startsWith('desk'));
const recordOf = (gameId: string) =>
    (
        JSON.parse(fs.readFileSync(file('permissions.json'), 'utf8')).games as Record<
            string,
            unknown
        >
    )[gameId];

describe('every change goes through one write function (SETTINGS-260)', () => {
    it('SETTINGS-260: writes, then the readers are told once, and they see the new state', () => {
        const blocks = new ReadingBlocks(dir, () => {});
        const seen: boolean[] = [];
        const told = () => {
            const now = blocks.now();
            seen.push(now.kind === 'ok' && now.games.has('g'));
        };
        const writer = new PermissionWriter(hostOf(blocks, told));
        expect(writer.setRead('g', false)).toBeNull();
        expect(seen).toEqual([true]);
    });

    it('SETTINGS-261: a write the disk refused returns why and tells nobody', () => {
        const { writer } = rig();
        fs.chmodSync(dir, 0o500);
        expect(writer.setRead('g', false)).toBe(PERMISSIONS_UNWRITABLE);
        expect(writer.setLive('g', false)).toBe(PERMISSIONS_UNWRITABLE);
        expect(sentCalls()).toEqual([]);
        expect(calls.filter(c => c.startsWith('log '))).toEqual([]);
    });

    it('SETTINGS-261: a write that reads back as not what was asked is not kept, and tells nobody', () => {
        class Lying extends ReadingBlocks {
            override setGame(): string | null {
                return null;
            }
            override setFolder(): string | null {
                return null;
            }
        }
        const { writer } = rig({ blocks: new Lying(dir, () => {}) });
        expect(writer.setRead('g', false)).toBe(NOT_KEPT);
        expect(writer.setFolder('g', '~/Games/g', false)).toBe(NOT_KEPT);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-289: every write path that reads back as not asked is not kept, and tells nobody', () => {
        /* each store claims success and writes nothing */
        const lying = () => {
            const blocks = new ReadingBlocks(dir, () => {});
            Object.assign(blocks, {
                setGame: () => null,
                setRecord: () => null,
                setFolder: () => null,
            });
            Object.assign(blocks.permissions, { write: () => null });
            return rig({ blocks });
        };
        const paths: [string, (w: PermissionWriter) => string | null][] = [
            ['setRead off', w => w.setRead('g', false)],
            ['setLive off', w => w.setLive('g', false)],
            ['setFolder off', w => w.setFolder('g', '~/Games/g', false)],
            ['setFolderNamed off', w => w.setFolderNamed('~/Games/g', true, true)],
            ['setPluginLive off', w => w.setPluginLive('demo', ['g', 'h'], false)],
            ['setPluginMaps off', w => w.setPluginMaps('demo', ['g', 'h'], false)],
            ['remove', w => w.remove('g')],
        ];
        for (const [name, go] of paths) {
            calls = [];
            const { writer } = lying();
            if (name === 'remove') put('permissions.json', storeWith('g', { read: false }));
            expect(go(writer), name).toBe(NOT_KEPT);
            expect(sentCalls(), name).toEqual([]);
        }
    });

    it('SETTINGS-262: a folder change is written, read back and told, like a game change', () => {
        const { writer, blocks } = rig();
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && now.folders.has('~/Games/g')).toBe(true);
        expect(sentCalls()).toEqual(['changed']);
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && after.folders.has('~/Games/g')).toBe(false);
        expect(sentCalls()).toEqual(['changed', 'changed']);
    });

    it('SETTINGS-262: only a folder the cog offers this game, for a game a plugin offers', () => {
        const { writer } = rig();
        expect(writer.setFolder('g', '~/Games/other', false)).toBe(NOT_THIS_GAMES_FOLDER);
        expect(writer.setFolder('h', '~/Games/g', false)).toBe(NOT_THIS_GAMES_FOLDER);
        expect(writer.setFolder('nobody', '~/Games/g', false)).toBe(NOT_OFFERED);
        expect(fs.existsSync(file('reading-blocks.json'))).toBe(false);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-263: while a file is damaged no switch changes, and Remove says why and changes nothing', () => {
        const { writer } = rig();
        fs.writeFileSync(file('reading-consents.json'), '{ nope');
        const before = fs.readFileSync(file('reading-consents.json'), 'utf8');
        expect(writer.remove('g')).toBe('damaged answers');
        expect(fs.readFileSync(file('reading-consents.json'), 'utf8')).toBe(before);
        expect(fs.existsSync(file('permissions.json'))).toBe(false);
        expect(sentCalls()).toEqual([]);
        fs.rmSync(file('reading-consents.json'));
        fs.writeFileSync(file('permissions.json'), '{ nope');
        expect(writer.setRead('g', false)).toMatch(/permissions.json is damaged/);
        expect(writer.setLive('g', false)).toMatch(/damaged/);
        expect(writer.remove('g')).toMatch(/damaged/);
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe('{ nope');
        expect(sentCalls()).toEqual([]);
    });
});

describe('every way of changing a permission asks the same question first (SETTINGS-285)', () => {
    const entryPoints: [string, (w: PermissionWriter) => string | null][] = [
        ['setRead off', w => w.setRead('g', false)],
        ['setRead on', w => w.setRead('g', true)],
        ['setLive off', w => w.setLive('g', false)],
        ['setLive on', w => w.setLive('g', true)],
        ['setFolder', w => w.setFolder('g', '~/Games/g', false)],
        ['setFolderNamed', w => w.setFolderNamed('~/Games/g', true, true)],
        ['setPluginLive', w => w.setPluginLive('demo', ['g', 'h'], false)],
        ['setPluginMaps', w => w.setPluginMaps('demo', ['g', 'h'], false)],
        ['remove', w => w.remove('g')],
    ];
    const onDisk = () =>
        ['permissions.json', 'reading-blocks.json'].map(f =>
            fs.existsSync(file(f)) ? fs.readFileSync(file(f), 'utf8') : null,
        );

    it.each(entryPoints)(
        'SETTINGS-285: %s changes nothing with the answers file damaged',
        (_n, go) => {
            const { writer } = rig();
            fs.writeFileSync(file('reading-consents.json'), '{ nope');
            const before = onDisk();
            expect(go(writer)).toBe('damaged answers');
            expect(onDisk()).toEqual(before);
            expect(sentCalls()).toEqual([]);
        },
    );

    it.each(entryPoints)(
        'SETTINGS-285: %s changes nothing with permissions.json damaged',
        (_n, go) => {
            const { writer } = rig();
            fs.writeFileSync(file('permissions.json'), '{ nope');
            const before = onDisk();
            expect(go(writer)).toMatch(/permissions.json is damaged/);
            expect(onDisk()).toEqual(before);
            expect(sentCalls()).toEqual([]);
        },
    );
});

describe('a switch never records an Allow (SETTINGS-258, 259)', () => {
    it('SETTINGS-259, SETTINGS-294: turning the main switch on forgets a Never and nothing else', () => {
        answered([
            consentEntry('g', 'never'),
            consentEntry('g', 'allow'),
            consentEntry('h', 'never'),
        ]);
        const { writer } = rig();
        writer.setRead('g', false);
        expect(writer.setRead('g', true)).toBeNull();
        /* g's Allow stays, its Never goes, h's Never is another game's */
        expect(answersOf().sort()).toEqual(['g:allow', 'h:never']);
        expect(calls).toContain('desk.forgetGame g nevers');
    });

    it('SETTINGS-258: turning it on for a game with no answer, or off, writes no answer', () => {
        const { writer } = rig();
        expect(writer.setRead('g', false)).toBeNull();
        expect(writer.setRead('g', true)).toBeNull();
        expect(writer.setLive('g', true)).toBeNull();
        expect(fs.existsSync(file('reading-consents.json'))).toBe(false);
    });

    it('SETTINGS-259: a Never that cannot be forgotten leaves the switch as it was', () => {
        const { writer } = rig();
        writer.setRead('g', false);
        fs.writeFileSync(file('reading-consents.json'), '{ nope');
        /* the shared pre-check (SETTINGS-285) answers first, with the desk's own words */
        expect(writer.setRead('g', true)).toBe('damaged answers');
        expect(recordOf('g')).toMatchObject({ read: false });
    });

    it('turning a game off needs a game a plugin offers; turning on any named game is allowed', () => {
        const { writer } = rig();
        expect(writer.setRead('nobody', false)).toBe(NOT_OFFERED);
        expect(writer.setRead('nobody', true)).toBeNull();
        expect(fs.existsSync(file('permissions.json'))).toBe(false);
    });
});

describe('Remove permissions (SETTINGS-272 to 276)', () => {
    const setUp = () => {
        put('permissions.json', {
            version: 1,
            games: {
                g: { read: false, live: false, filesAgain: false },
                h: { read: false, live: false, filesAgain: false },
            },
            held: {},
        });
        put('reading-blocks.json', { games: [], folders: ['~/Games/g'] });
        answered([
            consentEntry('g', 'allow'),
            consentEntry('g', 'never'),
            consentEntry('h', 'allow'),
        ]);
        put('game-folders.json', {
            agreed: { 'demo/g': ['/x/g'], 'demo/h': ['/x/h'], 'other/g': ['/y/g'] },
            declined: { 'demo/g': ['/x/no'] },
        });
    };

    it('SETTINGS-272: it forgets the Allow, the Never, the block, the live switch and the agreed folders', () => {
        setUp();
        const { writer, blocks } = rig();
        expect(writer.remove('g')).toBeNull();
        expect(answersOf()).toEqual(['h:allow']);
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(now.games.has('g')).toBe(false);
        expect(now.liveOff.has('g')).toBe(false);
        const agreed: { agreed: Record<string, string[]>; declined: object } = JSON.parse(
            fs.readFileSync(file('game-folders.json'), 'utf8'),
        );
        expect(Object.keys(agreed.agreed)).toEqual(['demo/h']);
        expect(agreed.declined).toEqual({});
        expect(sentCalls()).toEqual(['changed']);
    });

    it('SETTINGS-273: folder blocks stay, and a sibling game and its answers are untouched', () => {
        setUp();
        const { writer, blocks } = rig();
        writer.remove('g');
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect([...now.folders]).toEqual(['~/Games/g']);
        expect([...now.games]).toEqual(['h']);
        expect([...now.liveOff]).toEqual(['h']);
        expect(answersOf()).toContain('h:allow');
    });

    it('SETTINGS-276: a game with maps must have its files agreed again, one without need not', () => {
        setUp();
        const { writer, blocks } = rig();
        writer.remove('g');
        writer.remove('h');
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect([...now.filesAgain]).toEqual(['g']);
        /* the plugin's grant is its own file, never touched here */
        expect(fs.existsSync(file('plugin-files.json'))).toBe(false);
        expect(writer.filesAgreed(['g', 'h'])).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && after.filesAgain.size).toBe(0);
    });

    it('SETTINGS-353: agreeing the files of two games is all or nothing, told once, one line', () => {
        setUp();
        const { writer, blocks } = rig();
        writer.remove('g');
        writer.remove('k');
        calls = [];
        const real = blocks.setRecord.bind(blocks);
        let n = 0;
        blocks.setRecord = (...args) => (++n === 2 ? 'the disk broke' : real(...args));
        expect(writer.filesAgreed(['g', 'k'])).toBe('the disk broke');
        const failed = blocks.now();
        expect(failed.kind === 'ok' && [...failed.filesAgain].sort()).toEqual(['g', 'k']);
        expect(sentCalls()).toEqual([]);
        blocks.setRecord = real;
        expect(writer.filesAgreed(['g', 'k'])).toBeNull();
        const done = blocks.now();
        expect(done.kind === 'ok' && done.filesAgain.size).toBe(0);
        expect(sentCalls()).toEqual(['changed']);
        expect(calls.filter(c => c.startsWith('log '))).toEqual([
            'log [permissions] g, k: files agreed',
        ]);
    });

    it('SETTINGS-274: pressing it twice, or on a game with nothing to forget, is not an error', () => {
        setUp();
        const { writer } = rig();
        expect(writer.remove('g')).toBeNull();
        expect(writer.remove('g')).toBeNull();
        expect(rig().writer.remove('k')).toBeNull();
        expect(answersOf()).toEqual(['h:allow']);
    });

    it('SETTINGS-275: a damaged record of agreed folders refuses it before anything changes', () => {
        setUp();
        fs.writeFileSync(file('game-folders.json'), '{ nope');
        const { writer } = rig();
        expect(writer.remove('g')).toMatch(/agreed to build maps from/);
        expect(answersOf().sort()).toEqual(['g:allow', 'g:never', 'h:allow']);
        expect(recordOf('g')).toMatchObject({ read: false, live: false });
        expect(sentCalls()).toEqual([]);
    });

    const stored = () =>
        STORE_FILES.map(f => (fs.existsSync(file(f)) ? fs.readFileSync(file(f), 'utf8') : null));

    it('SETTINGS-284: a step that fails after the answers went puts them back, and tells nobody', () => {
        setUp();
        const before = stored();
        const { writer } = rig({ forgetFoldersThrows: true });
        expect(writer.remove('g')).toBe('the folders record broke');
        expect(stored()).toEqual(before);
        expect(calls.filter(c => c === 'desk.forgetGame g all')).toHaveLength(1);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-261, 284: a Remove that did not hold tells the desk nothing: the Never notice and the Not now stay, and only a change that held says forgotten', () => {
        setUp();
        const failing = rig({ forgetFoldersThrows: true });
        expect(failing.writer.remove('g')).toBe('the folders record broke');
        expect(calls.filter(c => c.startsWith('desk.forgotten'))).toEqual([]);
        calls = [];
        const { writer } = rig();
        expect(writer.remove('g')).toBeNull();
        expect(calls.filter(c => c.startsWith('desk.forgotten'))).toEqual(['desk.forgotten g all']);
        /* and it is said before the readers are told, so the screens never see the old state */
        expect(calls.indexOf('desk.forgotten g all')).toBeLessThan(calls.indexOf('changed'));
        /* turning the main switch on forgets Nevers, once that held */
        calls = [];
        expect(writer.setRead('g', false)).toBeNull();
        expect(writer.setRead('g', true)).toBeNull();
        expect(calls.filter(c => c.startsWith('desk.forgotten'))).toEqual([
            'desk.forgotten g nevers',
        ]);
    });

    it('SETTINGS-260, 289: a Remove whose answers are still there when read back is not kept, and puts everything back', () => {
        setUp();
        const before = stored();
        const { writer } = rig({ forgetLies: true });
        expect(writer.remove('g')).toBe(NOT_KEPT);
        expect(stored()).toEqual(before);
        expect(sentCalls()).toEqual([]);
        expect(calls.filter(c => c.startsWith('desk.forgotten'))).toEqual([]);
    });

    it('SETTINGS-260, 289: turning the main switch on with a Never still there when read back is not kept', () => {
        answered([consentEntry('g', 'never')]);
        const { writer } = rig({ forgetLies: true });
        writer.setRead('g', false);
        calls = [];
        expect(writer.setRead('g', true)).toBe(NOT_KEPT);
        expect(recordOf('g')).toMatchObject({ read: false });
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-284: a store the disk refused, or that reads back wrong, puts everything back', () => {
        setUp();
        const before = stored();
        for (const result of [PERMISSIONS_UNWRITABLE, null]) {
            class Fails extends ReadingBlocks {
                override setRecord(): string | null {
                    return result;
                }
            }
            const { writer } = rig({ blocks: new Fails(dir, () => {}) });
            expect(writer.remove('g')).toBe(result ?? NOT_KEPT);
            expect(stored()).toEqual(before);
            expect(sentCalls()).toEqual([]);
        }
    });

    it('SETTINGS-284: a removal that holds leaves the files as one whole change', () => {
        setUp();
        const { writer } = rig();
        expect(writer.remove('g')).toBeNull();
        expect(answersOf()).toEqual(['h:allow']);
        expect(sentCalls()).toEqual(['changed']);
    });

    it('SETTINGS-275: a game nothing knows is refused, and nothing is written', () => {
        const { writer } = rig();
        expect(writer.remove('nobody')).toMatch(/knows nothing/);
        expect(fs.existsSync(file('permissions.json'))).toBe(false);
    });

    it('a game no plugin offers any more can still be removed, by what the store holds of it', () => {
        setUp();
        put('permissions.json', {
            version: 1,
            games: { gone: { read: false, live: true, filesAgain: false } },
            held: {},
        });
        const { writer } = rig();
        expect(writer.remove('gone')).toBeNull();
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).not.toContain('gone');
    });
});

describe('the old plugin-wide switches, once their plugin loads (SETTINGS-267, 268, 270)', () => {
    const oldOff = (features: string[]) => put('plugins.json', { off: { demo: features } });

    it('SETTINGS-267: live off gives each of the plugin games live off, and only them', () => {
        oldOff(['live']);
        const { writer, blocks } = rig();
        expect(writer.reconcile(true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect([...now.liveOff].sort()).toEqual(['g', 'h']);
        /* the hold stays (SETTINGS-298) */
        expect([...now.heldLive]).toEqual(['demo']);
        expect(sentCalls()).toEqual(['changed']);
    });

    it('SETTINGS-298: a game a later version of the plugin adds is off too, and the player switching one game on ends the hold and leaves the rest off', () => {
        oldOff(['live']);
        const demoGames = ['g', 'h'];
        const { writer, blocks } = rig({ demoGames });
        writer.reconcile(false);
        demoGames.push('h2');
        expect(writer.reconcile(true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.liveOff].sort()).toEqual(['g', 'h', 'h2']);
        /* a pass with nothing new changes nothing and tells nobody */
        calls = [];
        expect(writer.reconcile(true)).toBeNull();
        expect(calls).toEqual([]);
        /* the old page's plugin-wide switch sees them all off, so it may turn them on... */
        expect(writer.setLive('g', true)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && [...after.liveOff].sort()).toEqual(['h', 'h2']);
        expect(after.kind === 'ok' && after.heldLive.size).toBe(0);
        /* ...and now it is a mixed state it refuses, as the old page showed */
        expect(writer.setPluginLive('demo', ['g', 'h', 'h2'], true)).toMatch(/each game/);
    });

    for (const [game, maps] of [
        ['g', 'with maps'],
        ['h', 'without maps'],
    ] as const) {
        it(`SETTINGS-272, 298: Remove on a game ${maps} under the plugin's old live hold ends the hold, now and after a restart, and the plugin's other game stays off`, () => {
            oldOff(['live']);
            const other = game === 'g' ? 'h' : 'g';
            const first = rig();
            expect(first.writer.reconcile(true)).toBeNull();
            expect(first.writer.remove(game)).toBeNull();
            const readNow = () => {
                const now = first.blocks.now();
                if (now.kind !== 'ok') throw new Error('expected ok');
                return now;
            };
            expect(readNow().liveOff.has(game)).toBe(false);
            expect(readNow().heldLive.has('demo')).toBe(false);
            expect(readNow().liveOff.has(other)).toBe(true);
            /* a restart: new stores over the same files, and the old switches reconciled again */
            const again = rig();
            expect(again.writer.reconcile(true)).toBeNull();
            const later = again.blocks.now();
            if (later.kind !== 'ok') throw new Error('expected ok');
            expect(later.liveOff.has(game)).toBe(false);
            expect(later.heldLive.has('demo')).toBe(false);
            expect(later.liveOff.has(other)).toBe(true);
        });
    }

    it('SETTINGS-298: the old plugin-wide live off holds too, and on with a game added since is not "mixed"', () => {
        const demoGames = ['g', 'h'];
        const { writer, blocks } = rig({ demoGames });
        expect(writer.setPluginLive('demo', ['g', 'h'], false)).toBeNull();
        demoGames.push('h2');
        writer.reconcile(false);
        const off = blocks.now();
        expect(off.kind === 'ok' && [...off.liveOff].sort()).toEqual(['g', 'h', 'h2']);
        expect(writer.setPluginLive('demo', ['g', 'h', 'h2'], true)).toBeNull();
        const on = blocks.now();
        expect(on.kind === 'ok' && on.liveOff.size).toBe(0);
        expect(on.kind === 'ok' && on.heldLive.size).toBe(0);
    });

    it('SETTINGS-268: maps off blocks each folder its games build from, and keeps the hold', () => {
        oldOff(['assets']);
        const { writer, blocks } = rig();
        expect(writer.reconcile(false)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect([...now.folders]).toEqual(['~/Games/g']);
        expect([...now.heldAssets]).toEqual(['demo']);
    });

    it('SETTINGS-286: a folder offered later is blocked too, while the hold stands', () => {
        oldOff(['assets']);
        const offeredFolders = ['~/Games/g'];
        const { writer, blocks } = rig({ offeredFolders });
        writer.reconcile(false);
        offeredFolders.push('~/Games/later');
        expect(writer.reconcile(true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect([...now.folders].sort()).toEqual(['~/Games/g', '~/Games/later']);
        expect([...now.heldAssets]).toEqual(['demo']);
        /* a pass with nothing new to block changes nothing and tells nobody */
        calls = [];
        expect(writer.reconcile(true)).toBeNull();
        expect(calls).toEqual([]);
    });

    it('SETTINGS-286: the player switching one folder on ends the hold, and the others stay blocked', () => {
        oldOff(['assets']);
        const offeredFolders = ['~/Games/g', '~/Games/later'];
        const { writer, blocks } = rig({ offeredFolders });
        writer.reconcile(false);
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect([...now.folders]).toEqual(['~/Games/later']);
        expect(now.heldAssets.size).toBe(0);
        expect(writer.reconcile(false)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && [...after.folders]).toEqual(['~/Games/later']);
    });

    it('SETTINGS-599: switching the last folder off stands as the hold, so a folder offered later starts off; switching one on ends it', () => {
        const offeredFolders = ['~/Games/g', '~/Games/other'];
        const { writer, blocks } = rig({ offeredFolders });
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        /* one folder is still on: no hold */
        const mid = blocks.now();
        expect(mid.kind === 'ok' && mid.heldAssets.size).toBe(0);
        expect(writer.setFolder('g', '~/Games/other', false)).toBeNull();
        const held = blocks.now();
        /* each game whose every folder is now off holds (g, and k, which offers the same folders);
         * the plugins' own old switch is not set (SETTINGS-670) */
        expect(held.kind === 'ok' && [...held.noMaps].sort()).toEqual(['g', 'k']);
        expect(held.kind === 'ok' && held.heldAssets.size).toBe(0);
        /* a folder that turns up later is blocked at the next pass */
        offeredFolders.push('~/Games/new');
        expect(writer.reconcile(true)).toBeNull();
        const later = blocks.now();
        expect(later.kind === 'ok' && [...later.folders].sort()).toEqual([
            '~/Games/g',
            '~/Games/new',
            '~/Games/other',
        ]);
        /* the player switching one on ends the hold; the others stay off */
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && after.noMaps.size).toBe(0);
        expect(after.kind === 'ok' && [...after.folders].sort()).toEqual([
            '~/Games/new',
            '~/Games/other',
        ]);
    });

    /* a plugin of two games, each with a folder of its own (the two Zeldas, #921) */
    const twoGames = () => {
        const foldersByGame = new Map([
            ['g', ['~/Games/g']],
            ['h', ['~/Games/h']],
            ['k', []],
        ]);
        return { ...rig({ foldersByGame, otherOffersNothing: true }), foldersByGame };
    };

    it('SETTINGS-670: the hold is the game’s: its only folder off holds it, the plugin’s other game builds on, and a folder offered later starts off', () => {
        const { writer, blocks, foldersByGame } = twoGames();
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        const held = blocks.now();
        if (held.kind !== 'ok') throw new Error('expected ok');
        expect([...held.noMaps]).toEqual(['g']);
        expect(held.heldAssets.size).toBe(0);
        /* a folder the manifest names for g turns up later; h's folder was never touched */
        foldersByGame.get('g')?.push('~/Games/g-later');
        expect(writer.reconcile(true)).toBeNull();
        const later = blocks.now();
        expect(later.kind === 'ok' && [...later.folders].sort()).toEqual([
            '~/Games/g',
            '~/Games/g-later',
        ]);
        expect(mapsHeldFor(held, 'demo', 'h')).toBe(false);
    });

    it('SETTINGS-670: only one of the game’s own folders ends its hold, and its other folders stay off; another game’s folder does not', () => {
        const { writer, blocks, foldersByGame } = twoGames();
        foldersByGame.get('g')?.push('~/Games/g2');
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(writer.setFolder('g', '~/Games/g2', false)).toBeNull();
        /* h's own folder switched off, then on: g's hold is not h's to end */
        expect(writer.setFolder('h', '~/Games/h', false)).toBeNull();
        expect(writer.setFolder('h', '~/Games/h', true)).toBeNull();
        const held = blocks.now();
        expect(held.kind === 'ok' && [...held.noMaps]).toEqual(['g']);
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && after.noMaps.size).toBe(0);
        expect(after.kind === 'ok' && [...after.folders]).toEqual(['~/Games/g2']);
    });

    it('SETTINGS-670: the hold is kept in permissions.json and survives a restart', () => {
        const { writer } = twoGames();
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(JSON.parse(fs.readFileSync(file('permissions.json'), 'utf8'))).toMatchObject({
            noMaps: ['g'],
        });
        const restarted = new ReadingBlocks(dir, () => {}).now();
        expect(restarted.kind === 'ok' && [...restarted.noMaps]).toEqual(['g']);
    });

    it('SETTINGS-671: agreeing to a folder ends the game’s hold for it; the game’s other folders stay off', () => {
        const { writer, blocks, foldersByGame } = twoGames();
        foldersByGame.get('g')?.push('~/Games/g2');
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(writer.setFolder('g', '~/Games/g2', false)).toBeNull();
        /* the PC agreed a folder for g: it is offered now, and the yes is its choice */
        foldersByGame.get('g')?.push('@agreed');
        expect(writer.folderAgreed('g', ['@agreed'])).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(now.noMaps.size).toBe(0);
        expect([...now.folders].sort()).toEqual(['~/Games/g', '~/Games/g2']);
        expect(writer.reconcile(false)).toBeNull();
        const next = blocks.now();
        expect(next.kind === 'ok' && next.folders.has('@agreed')).toBe(false);
        /* a game with no hold: nothing is written */
        calls = [];
        expect(writer.folderAgreed('h', ['~/Games/h'])).toBeNull();
        expect(calls).toEqual([]);
    });

    it('SETTINGS-671: agreeing to a folder ends its plugin’s old maps hold too', () => {
        oldOff(['assets']);
        const { writer, blocks, foldersByGame } = twoGames();
        writer.reconcile(false);
        foldersByGame.get('g')?.push('@agreed');
        expect(writer.folderAgreed('g', ['@agreed'])).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && now.heldAssets.size).toBe(0);
    });

    /* every other write the store takes, run after a hold was set: none may lose it (SETTINGS-670) */
    const OTHER_WRITES: [string, (w: PermissionWriter, b: ReadingBlocks) => string | null][] = [
        ['a game switched off', w => w.setRead('h', false)],
        ['a game’s live off', w => w.setLive('h', false)],
        ['a game’s live off, the plugin’s', w => w.setPluginLive('demo', ['g', 'h'], false)],
        ['a game’s live on, the plugin’s', w => w.setPluginLive('demo', ['g', 'h'], true)],
        [
            'another game’s folder off and on',
            w => w.setFolder('h', '~/Games/h', false) ?? w.setFolder('h', '~/Games/h', true),
        ],
        [
            'a files agreement',
            /* h is marked to be asked again first, so agreeing has something to write */
            (w, b) => b.setRecord('h', r => ({ ...r, filesAgain: true })) ?? w.filesAgreed(['h']),
        ],
        ['a game removed', w => w.remove('h')],
        ['a reconcile', w => w.reconcile(true)],
    ];

    it.each(OTHER_WRITES)('SETTINGS-670: %s keeps every game’s hold', (_what, write) => {
        const { writer, blocks } = twoGames();
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(write(writer, blocks)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.noMaps]).toContain('g');
    });

    it('SETTINGS-286, 670: a sister game with no folder found yet is held too, and its folder starts off when it turns up', () => {
        oldOff(['assets']);
        const foldersByGame = new Map([
            ['g', [] as string[]],
            ['h', ['~/Games/h']],
            ['k', []],
        ]);
        const { writer, blocks } = rig({ foldersByGame, otherOffersNothing: true });
        writer.reconcile(false);
        expect(writer.setFolder('h', '~/Games/h', true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.noMaps]).toEqual(['g']);
        foldersByGame.get('g')?.push('~/Games/g');
        expect(writer.reconcile(true)).toBeNull();
        const later = blocks.now();
        if (later.kind !== 'ok') throw new Error('expected ok');
        expect(later.folders.has('~/Games/g')).toBe(true);
        expect(mapsHeldFor(later, 'demo', 'g')).toBe(true);
    });

    it('SETTINGS-298, 670: a game switched live on, ending the plugin’s old live hold, keeps every game’s maps hold', () => {
        oldOff(['live']);
        const { writer, blocks } = twoGames();
        writer.reconcile(false);
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(writer.setLive('g', true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.noMaps]).toContain('g');
    });

    it('SETTINGS-286, 670: after an upgrade with the plugin’s maps off, one game’s folder switched on leaves the plugin’s other game held', () => {
        oldOff(['assets']);
        const { writer, blocks } = twoGames();
        writer.reconcile(false);
        expect(writer.setFolder('h', '~/Games/h', true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(now.heldAssets.size).toBe(0);
        expect([...now.noMaps]).toEqual(['g']);
        expect(mapsHeldFor(now, 'demo', 'g')).toBe(true);
        expect(mapsHeldFor(now, 'demo', 'h')).toBe(false);
        expect([...now.folders]).toEqual(['~/Games/g']);
    });

    it('SETTINGS-286, 670: the old plugin-wide maps on clears each of its games’ holds too, and says so only when they are gone', () => {
        const { writer, blocks } = twoGames();
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(writer.setFolder('h', '~/Games/h', false)).toBeNull();
        expect(writer.setPluginMaps('demo', ['g', 'h'], true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(now.noMaps.size).toBe(0);
        expect(now.folders.size).toBe(0);
        expect(mapsHeldFor(now, 'demo', 'g')).toBe(false);
    });

    it('SETTINGS-673: a game’s hold also puts its plugin’s maps switch off for an older Mabel, which no change turns on', () => {
        const { writer } = twoGames();
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        const off = JSON.parse(fs.readFileSync(file('plugins.json'), 'utf8')).off;
        expect(off).toEqual({ demo: ['assets'] });
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        expect(JSON.parse(fs.readFileSync(file('plugins.json'), 'utf8')).off).toEqual(off);
    });

    it('SETTINGS-286: a folder switched on ends every hold that covers it, and stays on at the next pass', () => {
        /* demo's g and other's k offer the same folder, and other's old maps switch is off */
        put('plugins.json', { off: { other: ['assets'] } });
        const offeredFolders = ['~/Games/g'];
        const { writer, blocks } = rig({ offeredFolders });
        writer.reconcile(false);
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.folders]).toEqual([]);
        expect(now.kind === 'ok' && now.heldAssets.size).toBe(0);
        /* the next start does not block it again */
        expect(writer.reconcile(false)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && after.folders.size).toBe(0);
    });

    it('SETTINGS-286: ending another plugin’s hold blocks that plugin’s other folders, as the hold had them', () => {
        put('plugins.json', { off: { other: ['assets'] } });
        const folders = new Map([
            ['g', ['~/Games/g']],
            ['k', ['~/Games/g', '~/Games/k-only']],
        ]);
        const { writer, blocks } = rig({ offeredFolders: ['~/Games/g'], foldersByGame: folders });
        writer.reconcile(false);
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.folders]).toEqual(['~/Games/k-only']);
        expect(now.kind === 'ok' && now.heldAssets.size).toBe(0);
    });

    it('SETTINGS-297: a folder is one switch under every name it is blocked by, as a build sees it', () => {
        const links = { '~/Games/link': '~/Games/g', '~/Games/link2': '~/Games/g' };
        put('reading-blocks.json', { games: [], folders: ['~/Games/link', '~/Games/link2'] });
        const { writer, blocks } = rig({ links });
        expect(writer.setFolder('g', '~/Games/g', true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && now.folders.size).toBe(0);
        /* off by one name, the read-back asks the build's question and holds */
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        expect(writer.setFolderNamed('~/Games/link', false, true)).toBeNull();
        const again = blocks.now();
        expect(again.kind === 'ok' && again.folders.size).toBe(0);
    });

    it('SETTINGS-286, SETTINGS-281: the old folder route allowing a folder ends the holds too', () => {
        put('plugins.json', { off: { demo: ['assets'] } });
        const { writer, blocks } = rig();
        writer.reconcile(false);
        expect(writer.setFolderNamed('~/Games/g', false, true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && now.folders.size).toBe(0);
        expect(now.kind === 'ok' && now.heldAssets.size).toBe(0);
        expect(writer.reconcile(false)).toBeNull();
        const after = blocks.now();
        expect(after.kind === 'ok' && after.folders.size).toBe(0);
    });

    it('SETTINGS-268: maps off waits for the PC to know its folders, and for a folder to block', () => {
        oldOff(['assets']);
        const waiting = rig({ foldersKnown: false });
        expect(waiting.writer.reconcile(false)).toBeNull();
        const noFolder = rig({ offeredFolders: [] });
        expect(noFolder.writer.reconcile(false)).toBeNull();
        const now = noFolder.blocks.now();
        expect(now.kind === 'ok' && [...now.heldAssets]).toEqual(['demo']);
        expect(now.kind === 'ok' && now.folders.size).toBe(0);
    });

    it('SETTINGS-270: a second pass changes nothing and tells nobody', () => {
        oldOff(['live', 'assets']);
        const { writer } = rig();
        writer.reconcile(true);
        const text = fs.readFileSync(file('permissions.json'), 'utf8');
        const folders = fs.readFileSync(file('reading-blocks.json'), 'utf8');
        calls = [];
        expect(writer.reconcile(true)).toBeNull();
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe(text);
        expect(fs.readFileSync(file('reading-blocks.json'), 'utf8')).toBe(folders);
        expect(calls).toEqual([]);
    });

    it('SETTINGS-270: turning the plugin live on from the old route drops its hold', () => {
        oldOff(['live']);
        const { writer, blocks } = rig();
        expect(writer.setPluginLive('demo', ['g', 'h'], true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(now.heldLive.size).toBe(0);
        expect(now.liveOff.size).toBe(0);
    });

    it('SETTINGS-287: the old maps switch on unblocks only folders no other plugin offers', () => {
        /* demo's g and other's k offer the same folder; demo's h offers its own */
        const { writer, blocks } = rig({ offeredFolders: ['~/Games/shared'] });
        put('reading-blocks.json', { games: [], folders: ['~/Games/shared'] });
        expect(writer.setPluginMaps('demo', ['g', 'h'], true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.folders]).toEqual(['~/Games/shared']);
        /* the other plugin's own old switch can still clear it (its games are the only ones left) */
        const solo = rig({ offeredFolders: ['~/Games/shared'], otherOffersNothing: true });
        expect(solo.writer.setPluginMaps('demo', ['g', 'h'], true)).toBeNull();
        const after = solo.blocks.now();
        expect(after.kind === 'ok' && after.folders.size).toBe(0);
    });

    it('SETTINGS-287: the old live switch on changes nothing a player set game by game', () => {
        const { writer, blocks } = rig();
        expect(writer.setLive('g', false)).toBeNull();
        const before = fs.readFileSync(file('permissions.json'), 'utf8');
        expect(writer.setPluginLive('demo', ['g', 'h'], true)).toMatch(/each game/);
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe(before);
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.liveOff]).toEqual(['g']);
        /* with every game of the plugin off, which is what the old switch's off leaves, on turns them on */
        expect(writer.setLive('h', false)).toBeNull();
        expect(writer.setPluginLive('demo', ['g', 'h'], true)).toBeNull();
        const all = blocks.now();
        expect(all.kind === 'ok' && all.liveOff.size).toBe(0);
    });

    it('the old maps switch with no folder to block is held off, and on drops it', () => {
        const { writer, blocks } = rig({ offeredFolders: [] });
        expect(writer.setPluginMaps('demo', ['g', 'h'], false)).toBeNull();
        const off = blocks.now();
        expect(off.kind === 'ok' && [...off.heldAssets]).toEqual(['demo']);
        expect(writer.setPluginMaps('demo', ['g', 'h'], true)).toBeNull();
        const on = blocks.now();
        expect(on.kind === 'ok' && on.heldAssets.size).toBe(0);
    });
});

describe('an exception in the middle of a change (SETTINGS-284, #546 finding 9)', () => {
    it('SETTINGS-284: the files are put back as they were, then the exception goes on', () => {
        put('plugins.json', { off: { other: ['assets'] } });
        const before = STORE_FILES.map(f =>
            fs.existsSync(file(f)) ? fs.readFileSync(file(f), 'utf8') : null,
        );
        const legacy = {
            blockGame: () => {
                throw new Error('boom');
            },
            switchOff: () => null,
        };
        const { writer } = rig({ legacy });
        expect(() => writer.setRead('g', false)).toThrow('boom');
        expect(
            STORE_FILES.map(f =>
                fs.existsSync(file(f)) ? fs.readFileSync(file(f), 'utf8') : null,
            ),
        ).toEqual(before);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-295: a plugin whose id is a name every object has is mirrored like any other', () => {
        const { writer } = rig();
        expect(writer.setLive('c', false)).toBeNull();
        const old: { off: Record<string, string[]> } = JSON.parse(
            fs.readFileSync(file('plugins.json'), 'utf8'),
        );
        expect(Object.hasOwn(old.off, 'constructor')).toBe(true);
        expect(old.off.constructor).toEqual(['live']);
        expect(sentCalls()).toEqual(['changed']);
    });
});

describe('a file that cannot even be copied first (SETTINGS-284)', () => {
    it('SETTINGS-284: the change is refused with a reason, and nothing is written', () => {
        put('permissions.json', storeWith('h', { read: false }));
        const before = fs.readFileSync(file('permissions.json'), 'utf8');
        fs.mkdirSync(file('plugins.json'));
        const { writer } = rig();
        expect(writer.setLive('g', false)).toBe(NOT_KEPT);
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe(before);
        expect(sentCalls()).toEqual([]);
    });
});

describe('going back to an older Mabel (SETTINGS-295)', () => {
    /* what an older build reads: its block list, and the features it has off for each plugin */
    const olderReads = () => {
        const blocks = fs.existsSync(file('reading-blocks.json'))
            ? (JSON.parse(fs.readFileSync(file('reading-blocks.json'), 'utf8')) as {
                  games: string[];
                  folders: string[];
              })
            : { games: [], folders: [] };
        const off = fs.existsSync(file('plugins.json'))
            ? (
                  JSON.parse(fs.readFileSync(file('plugins.json'), 'utf8')) as {
                      off: Record<string, string[]>;
                  }
              ).off
            : {};
        return { games: blocks.games, folders: blocks.folders, off };
    };

    it('SETTINGS-295: a game blocked now is still blocked for an older build, and unblocking removes nothing', () => {
        put('reading-blocks.json', { games: ['x'], folders: ['~/Games/keep'] });
        const { writer } = rig();
        expect(writer.setRead('g', false)).toBeNull();
        expect(olderReads()).toMatchObject({ games: ['x', 'g'], folders: ['~/Games/keep'] });
        expect(writer.setRead('g', true)).toBeNull();
        expect(olderReads().games).toEqual(['x', 'g']);
    });

    it('SETTINGS-295: a live switch off, plugin-wide or per game, is off for the older build, never turned on', () => {
        put('plugins.json', { off: { other: ['assets'] } });
        const { writer, blocks } = rig();
        expect(writer.setLive('g', false)).toBeNull();
        expect(olderReads().off).toEqual({ other: ['assets'], demo: ['live'] });
        expect(writer.setLive('g', true)).toBeNull();
        expect(olderReads().off.demo).toEqual(['live']);
        expect(writer.setPluginMaps('demo', ['g', 'h'], false)).toBeNull();
        expect(olderReads().off.demo).toEqual(['live', 'assets']);
        /* the mirror is not read back as the plugin's old switch: nothing is held by it */
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.heldLive]).toEqual([]);
    });

    it('SETTINGS-295: an older build is given only what the old files held, and the migration never reads the mirror', () => {
        const { writer, blocks } = rig();
        expect(writer.setPluginLive('demo', ['g', 'h'], false)).toBeNull();
        expect(olderReads().off).toEqual({ demo: ['live'] });
        expect(writer.setLive('h', true)).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.liveOff]).toEqual(['g']);
        expect(now.kind === 'ok' && now.heldLive.size).toBe(0);
    });

    it('SETTINGS-295: what the player reduces in the older build comes back with them, and what was unblocked since is not blocked again', () => {
        put('reading-blocks.json', { games: ['x'], folders: [] });
        const { writer, blocks } = rig();
        expect(writer.setRead('g', false)).toBeNull();
        expect(writer.setRead('g', true)).toBeNull();
        /* the older build: the player blocks h there, and its list still holds g from the mirror */
        put('reading-blocks.json', { games: ['g', 'h'], folders: [] });
        put('plugins.json', { off: { demo: ['live'] } });
        expect(writer.reconcile(true)).toBeNull();
        const now = blocks.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        /* h is blocked as the older build left it, x stays as it was, g is not undone */
        expect([...now.games].sort()).toEqual(['h', 'x']);
        expect([...now.liveOff].sort()).toEqual(['g', 'h']);
        /* a second start changes nothing, and what was seen is what the old files hold now */
        const text = fs.readFileSync(file('permissions.json'), 'utf8');
        expect(writer.reconcile(true)).toBeNull();
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe(text);
    });

    it('SETTINGS-295: a start with nothing changed in the old files writes nothing and tells nobody', () => {
        const { writer } = rig();
        expect(writer.setRead('g', false)).toBeNull();
        calls = [];
        const text = fs.readFileSync(file('permissions.json'), 'utf8');
        expect(writer.reconcile(true)).toBeNull();
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe(text);
        expect(calls).toEqual([]);
    });

    it('SETTINGS-295: a damaged plugins.json is left as it is: an older build reads it as everything off, and no change repairs it into less', () => {
        put('permissions.json', storeWith('h', { read: false }));
        fs.writeFileSync(file('plugins.json'), '{ nope');
        const { writer } = rig();
        expect(writer.setLive('g', false)).toBeNull();
        expect(writer.setPluginMaps('demo', ['g', 'h'], false)).toBeNull();
        expect(fs.readFileSync(file('plugins.json'), 'utf8')).toBe('{ nope');
        /* a file that is only absent is still written, with the one entry */
        fs.rmSync(file('plugins.json'));
        expect(writer.setLive('h', false)).toBeNull();
        expect(olderReads().off).toEqual({ demo: ['live'] });
    });

    it('SETTINGS-295: a mirror that cannot be written refuses the change and puts the store back', () => {
        put('permissions.json', storeWith('h', { read: false }));
        const before = fs.readFileSync(file('permissions.json'), 'utf8');
        /* the old file can be read but not replaced: its temporary copy is in the way */
        fs.mkdirSync(file('plugins.json.tmp'));
        const { writer } = rig();
        expect(writer.setLive('g', false)).toMatch(/older Mabel/);
        expect(fs.readFileSync(file('permissions.json'), 'utf8')).toBe(before);
        expect(sentCalls()).toEqual([]);
    });
});

/* a host over `blocks` that records the state it finds when it is told */
function hostOf(blocks: ReadingBlocks, changed: () => void): PermissionHost {
    return {
        blocks,
        desk: undefined,
        offered: () => ({ pluginId: 'demo', hasMaps: false }),
        foldersOf: () => [],
        resolveFolder: f => f,
        nameOnScreen: d => d,
        linkTarget: () => null,
        loadedGames: () => [],
        foldersKnown: () => true,
        forgetFolders: undefined,
        foldersProblem: () => null,
        snapshot: () => snapshotFiles(dir, STORE_FILES),
        legacy: new LegacyFiles(dir, () => {}),
        changed,
        log: () => {},
    };
}

describe('switching on is read back too, and a damaged folders record stops every change (#546 finding 10)', () => {
    it('SETTINGS-289: a main switch or a live switch turned on that the store did not keep is not kept', () => {
        /* both games start switched off; every store claims success and writes nothing */
        put('permissions.json', storeWith('g', { read: false, live: false }));
        const blocks = new ReadingBlocks(dir, () => {});
        Object.assign(blocks, { setGame: () => null, setRecord: () => null });
        Object.assign(blocks.permissions, { write: () => null });
        const { writer } = rig({ blocks });
        expect(writer.setRead('g', true)).toBe(NOT_KEPT);
        expect(writer.setLive('g', true)).toBe(NOT_KEPT);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-289: a live switch turned on over a plugin-wide hold that stays is not kept', () => {
        put('permissions.json', { ...storeWith('g', { live: false }), held: { demo: ['live'] } });
        const blocks = new ReadingBlocks(dir, () => {});
        /* the game's own record is written, but the hold is never dropped */
        Object.assign(blocks.permissions, {
            write: (next: { games: Map<string, unknown> }) => {
                fs.writeFileSync(
                    file('permissions.json'),
                    JSON.stringify({
                        version: 1,
                        games: Object.fromEntries(next.games),
                        held: { demo: ['live'] },
                    }),
                );
                return null;
            },
        });
        const { writer } = rig({ blocks });
        expect(writer.setLive('g', true)).toBe(NOT_KEPT);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-263: with the folders record damaged every change says why and writes nothing', () => {
        fs.writeFileSync(file('game-folders.json'), '{ nope');
        const { writer } = rig();
        for (const result of [
            writer.setRead('g', false),
            writer.setLive('g', false),
            writer.setFolder('g', '~/Games/g', false),
            writer.setPluginLive('demo', ['g', 'h'], false),
            writer.remove('g'),
        ])
            expect(result).toMatch(/folders you agreed to/);
        expect(fs.existsSync(file('permissions.json'))).toBe(false);
        expect(fs.existsSync(file('reading-blocks.json'))).toBe(false);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-286: the maps hold blocks no folder while the PC cannot say where its folders are', () => {
        put('permissions.json', { ...storeWith('g', {}), held: { demo: ['assets'] } });
        const waiting = rig({ foldersKnown: false });
        expect(waiting.writer.reconcile(false)).toBeNull();
        const none = waiting.blocks.now();
        expect(none.kind === 'ok' && none.folders.size).toBe(0);
        const ready = rig();
        expect(ready.writer.reconcile(false)).toBeNull();
        const blocked = ready.blocks.now();
        expect(blocked.kind === 'ok' && [...blocked.folders]).toEqual(['~/Games/g']);
    });
});

describe('a change that held only in part is not kept (SETTINGS-289)', () => {
    type Now = Extract<ReturnType<ReadingBlocks['now']>, { kind: 'ok' }>;
    const without = (ids: ReadonlySet<string>, gone: string) =>
        new Set([...ids].filter(id => id !== gone));

    /* the stores write what they are asked, and read back with `change` made to it */
    function partly(change: (now: Now) => Partial<Now>, opts: Parameters<typeof rig>[0] = {}) {
        const blocks = new ReadingBlocks(dir, () => {});
        const real = blocks.now.bind(blocks);
        Object.assign(blocks, {
            now: () => {
                const now = real();
                return now.kind === 'ok' ? { ...now, ...change(now) } : now;
            },
        });
        return rig({ ...opts, blocks }).writer;
    }
    const twoFolders = { offeredFolders: ['~/Games/g', '~/Games/g2'] };
    const both = ['g', 'h'];
    /* two at the first read, so that one kept and one not is told from both kept */
    const stillToAgree = (first: string[], after: string[]) => {
        const reads = [first];
        return () => ({ filesAgain: new Set(reads.shift() ?? after) });
    };

    it.each<[string, (now: Now) => Partial<Now>, (w: PermissionWriter) => string | null]>([
        [
            'the plugin’s live switch off, one of its games still on',
            now => ({ liveOff: without(now.liveOff, 'h') }),
            writer => writer.setPluginLive('demo', both, false),
        ],
        [
            'the plugin’s live switch off, not held for a game added later',
            now => ({ heldLive: without(now.heldLive, 'demo') }),
            writer => writer.setPluginLive('demo', both, false),
        ],
        [
            'the plugin’s maps off, one folder still on',
            now => ({ folders: without(now.folders, '~/Games/g2') }),
            writer => writer.setPluginMaps('demo', both, false),
        ],
        [
            'the plugin’s maps off, not held for a folder offered later',
            now => ({ heldAssets: without(now.heldAssets, 'demo') }),
            writer => writer.setPluginMaps('demo', both, false),
        ],
        [
            'the plugin’s maps on, one game still held',
            () => ({ noMaps: new Set(['h']) }),
            writer => writer.setPluginMaps('demo', both, true),
        ],
        [
            'a folder on, its game still held',
            () => ({ noMaps: new Set(['g']) }),
            writer => writer.setFolder('g', '~/Games/g', true),
        ],
        [
            'the files of two games agreed, one still to agree',
            stillToAgree(['g', 'h'], ['g']),
            writer => writer.filesAgreed(both),
        ],
        [
            'Remove, the plugin’s old live hold still standing',
            () => ({ heldLive: new Set(['demo']) }),
            writer => writer.remove('g'),
        ],
    ])('SETTINGS-289: %s: says so, and tells nobody', (_what, change, go) => {
        const writer = partly(change, twoFolders);
        expect(go(writer)).toBe(NOT_KEPT);
        expect(sentCalls()).toEqual([]);
    });

    it('SETTINGS-289: each of those, read back whole, is kept', () => {
        const writer = partly(() => ({}), twoFolders);
        expect(writer.setPluginLive('demo', both, false)).toBeNull();
        expect(writer.setPluginMaps('demo', both, false)).toBeNull();
        expect(writer.setPluginMaps('demo', both, true)).toBeNull();
        expect(writer.remove('g')).toBeNull();
        expect(writer.filesAgreed(both)).toBeNull();
    });
});

describe('a folder list that refuses a write says its own reason, at every way in (SETTINGS-261)', () => {
    const REFUSED = 'the disk is full';

    it.each<[string, { blocked: boolean }, (w: PermissionWriter) => string | null]>([
        ['a folder on', { blocked: false }, writer => writer.setFolder('g', '~/Games/g', true)],
        [
            'the plugin’s maps on',
            { blocked: false },
            writer => writer.setPluginMaps('demo', ['g'], true),
        ],
        [
            'the plugin’s maps off',
            { blocked: true },
            writer => writer.setPluginMaps('demo', ['g'], false),
        ],
        [
            'an old maps switch moved at the start',
            { blocked: true },
            writer => writer.reconcile(true),
        ],
    ])('SETTINGS-261: %s', (_what, { blocked }, go) => {
        if (blocked) put('permissions.json', { ...storeWith('h', {}), held: { demo: ['assets'] } });
        const blocks = new ReadingBlocks(dir, () => {});
        const setFolder = blocks.setFolder.bind(blocks);
        Object.assign(blocks, {
            setFolder: (folder: string, off: boolean, offered: boolean) =>
                off === blocked ? REFUSED : setFolder(folder, off, offered),
        });
        /* no other plugin shares the folder, so the old switch is free to clear it */
        expect(go(rig({ blocks, otherOffersNothing: true }).writer)).toBe(REFUSED);
        expect(sentCalls()).toEqual([]);
    });
});

describe('what a change leaves alone', () => {
    const liveOff = (blocks: ReadingBlocks) => {
        const now = blocks.now();
        return now.kind === 'ok' ? [...now.liveOff].sort() : now;
    };

    it('SETTINGS-298: one game’s live on ends its own plugin’s hold: that plugin’s others go off, no other plugin’s', () => {
        put('plugins.json', { off: { demo: ['live'], other: ['live'] } });
        const { writer, blocks } = rig();
        /* before the start's pass has written any game */
        expect(writer.setLive('k', true)).toBeNull();
        expect(liveOff(blocks)).toEqual([]);
        expect(writer.setLive('g', true)).toBeNull();
        expect(liveOff(blocks)).toEqual(['h']);
    });

    it('SETTINGS-671: agreeing to folders for a held game switches on every one; for a game nothing offers, none', () => {
        const foldersByGame = new Map([['g', ['~/Games/g']]]);
        const { writer, blocks } = rig({ foldersByGame });
        expect(writer.setFolder('g', '~/Games/g', false)).toBeNull();
        foldersByGame.set('g', ['~/Games/g', '~/one', '~/two']);
        expect(writer.reconcile(false)).toBeNull();
        calls = [];
        expect(writer.folderAgreed('nobody', ['~/one'])).toBeNull();
        expect(calls).toEqual([]);
        expect(writer.folderAgreed('g', ['~/one', '~/two'])).toBeNull();
        const now = blocks.now();
        expect(now.kind === 'ok' && [...now.folders]).toEqual(['~/Games/g']);
    });

    it('SETTINGS-353: agreeing files writes only the games that were to agree them, and nothing when none was', () => {
        put('permissions.json', {
            ...storeWith('g', {}),
            games: { g: { read: true, live: true, filesAgain: true } },
        });
        const { writer } = rig();
        expect(writer.filesAgreed(['g', 'h'])).toBeNull();
        expect(calls.filter(call => call.includes('files agreed'))).toEqual([
            'log [permissions] g: files agreed',
        ]);
        calls = [];
        expect(writer.filesAgreed(['g', 'h'])).toBeNull();
        expect(calls).toEqual([]);
    });

    it('SETTINGS-272: a Mabel that keeps no agreed folders can still remove a game’s permissions', () => {
        const blocks = new ReadingBlocks(dir, () => {});
        const writer = new PermissionWriter(hostOf(blocks, () => calls.push('changed')));
        expect(writer.setRead('g', false)).toBeNull();
        expect(writer.remove('g')).toBeNull();
        expect(blocks.gameRefused('g')).toBe(false);
    });
});

describe('who is told of what an older Mabel changed (SETTINGS-295)', () => {
    it.each([
        ['while Mabel runs, the readers are told', true, ['changed']],
        ['at the start, before there are any, nobody is', false, []],
    ])('SETTINGS-295: a game blocked there: %s', (_what, announce, told) => {
        const { writer, blocks } = rig();
        expect(writer.setRead('h', false)).toBeNull();
        put('reading-blocks.json', { games: ['g', 'h'], folders: [] });
        calls = [];
        expect(writer.reconcile(announce)).toBeNull();
        expect(blocks.gameRefused('g')).toBe(true);
        expect(sentCalls()).toEqual(told);
    });

    it('SETTINGS-267: an old switch moved to each game at the start tells nobody either', () => {
        put('plugins.json', { off: { demo: ['live'] } });
        const { writer } = rig();
        expect(writer.reconcile(false)).toBeNull();
        expect(sentCalls()).toEqual([]);
    });
});
