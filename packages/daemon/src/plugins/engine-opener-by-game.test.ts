import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIVE_FILES_SDK, SDK_API } from '@mabelguide/sdk';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { posixHost } from '../game-folders/folder-host.js';
import { openRigOver, rigMemory } from '../testing/open-rig.js';
import { CLOSE_AFTER_MS } from './engine-opener.js';
import { RETRY_FAILED_OPEN_AFTER_MS } from './open-failures.js';
import { loadedWith, loadPlugins } from './loader.js';
import { reloadPlugin } from './reload-plugin.js';
import { PluginNotOpen, SessionDoor } from './plugin-opener.js';

/* A plugin by game opened through the daemon's opener, a game at a time (GAMECODE-19, PLUGINLOAD-04,
 * 11, 14): each game has an engine of its own that closes after its last session, and one broken
 * game stops no other. Real plugin folders, real engines, a clock the test steps. */

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const GAME_FOLDERS = {
    home: '/home/user',
    folders: [],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: '/home/user',
    host: posixHost,
    buildFoldersProblem: null,
};
const STATE = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};
const pack = (id: string) => ({
    id,
    title: id,
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
});
const source = (gameId: string) => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: [['abc', { region: 'us' }]],
    executableHints: ['abc.exe'],
});
const working = (gameId: string, poll = JSON.stringify(JSON.stringify(STATE))) =>
    `globalThis.__gs = {
    describe: () => ${JSON.stringify(JSON.stringify({ id: 'p', packs: [pack(gameId)], sources: [source(gameId)] }))},
    createSession: () => true,
    poll: () => ${poll},
    closeSession: () => undefined,
    views: () => '{"facts":[],"statusStrip":null,"timelines":[]}',
};\n`;
const BROKEN = 'throw new Error("this file fails as it runs");\n';

/* plugin `p` with a working game `a` and a broken game `b`, loaded with the opener as its route */
async function started(extra: Record<string, string> = {}, withBroken = true) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-opener-by-game-'));
    roots.push(root);
    const dir = path.join(root, 'p');
    fs.mkdirSync(dir);
    const files: Record<string, string> = {
        a: working('a'),
        ...(withBroken ? { b: BROKEN } : {}),
        ...extra,
    };
    const manifest = {
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi: SDK_API,
        minSdk: LIVE_FILES_SDK,
        testedWith: ['9.9.9'],
        games: Object.entries(files).map(([id, text]) => {
            fs.writeFileSync(path.join(dir, `${id}.js`), text);
            return {
                id,
                title: id,
                builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
                live: {
                    file: `${id}.js`,
                    sha256: sha(text),
                    sources: [source(id)],
                    pinCategories: [],
                },
            };
        }),
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    const door = new SessionDoor();
    const loaded = await loadPlugins([root], {
        coreVersion: '9.9.9',
        log: () => undefined,
        gameFolders: GAME_FOLDERS,
        sdkVersion: LIVE_FILES_SDK,
        route: door,
    });
    const rig = openRigOver(() => loaded, { sdkVersion: LIVE_FILES_SDK });
    door.bind(rig.opener);
    const sourceOf = (gameId: string) => {
        const found = loaded.sources.find(s => s.gameId === gameId);
        if (!found) throw new Error(`no source for ${gameId}`);
        return found;
    };
    return { rig, opener: rig.opener, clock: rig.clock, sourceOf, loaded, root, dir, door };
}

describe('a plugin by game through the daemon opener (GAMECODE-19, PLUGINLOAD-04)', () => {
    it('GAMECODE-19: one broken game is refused, and the other still opens and is read', async () => {
        const h = await started();
        expect(h.loaded.refused).toEqual([]);
        expect(await h.opener.open('p', 'b')).toMatchObject({ success: false, kind: 'failed' });
        expect(h.opener.stateOf('p', 'b')).toBe('described');
        expect(await h.opener.open('p', 'a')).toMatchObject({ success: true });
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        const session = h.sourceOf('a').createSession(rigMemory());
        expect(session?.poll()).not.toBeNull();
        /* the broken game, asked again within its wait, is not run again; the other is unaffected */
        const made = h.rig.engines.length;
        await h.opener.open('p', 'b');
        expect(h.rig.engines.length).toBe(made);
        h.clock.advance(RETRY_FAILED_OPEN_AFTER_MS - 1);
        expect(await h.opener.open('p', 'b')).toMatchObject({ success: false, kind: 'failed' });
        expect(h.opener.stateOf('p', 'a')).toBe('open');
    });

    it('GAMECODE-19: a game nobody asked for, or that the plugin lacks, is not opened', async () => {
        const h = await started();
        expect(await h.opener.open('p', 'nope')).toMatchObject({
            success: false,
            kind: 'not-loaded',
        });
        expect(await h.opener.open('p')).toMatchObject({ success: false, kind: 'not-loaded' });
        expect(h.rig.engines).toHaveLength(0);
    });

    it('PLUGINLOAD-11, 14: the engine of a game closes 30 seconds after its last session, and only that one', async () => {
        const h = await started();
        await h.opener.open('p', 'a');
        const session = h.sourceOf('a').createSession(rigMemory());
        if (!session) throw new Error('the game declined the session');
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        session.close();
        h.clock.advance(CLOSE_AFTER_MS - 1);
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        h.clock.advance(1);
        expect(h.opener.stateOf('p', 'a')).toBe('described');
        /* nothing of it stays in the load: a later session opens a fresh engine */
        const before = h.rig.engines.length;
        await h.opener.open('p', 'a');
        expect(h.rig.engines.length).toBe(before + 1);
    });

    it('GAMECODE-19: the reader holding one game leaves the other game of the plugin to close', async () => {
        const h = await started();
        await h.opener.open('p', 'a');
        const release = h.opener.holdWhileRead('p', 'a');
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        release?.();
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.stateOf('p', 'a')).toBe('described');
    });

    it('GAMECODE-19: a loaded source of one game holds that game only, through the load', async () => {
        const h = await started();
        await h.opener.open('p', 'a');
        await h.opener.open('p', 'b');
        const release = (h.sourceOf('a') as { holdWhileRead?: () => () => void }).holdWhileRead?.();
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        expect(h.opener.stateOf('p', 'b')).toBe('described');
        release?.();
    });

    it("GAMECODE-19: with the opener as its route a plugin's sources have no file open of their own in the load", async () => {
        const h = await started();
        expect(Reflect.get(h.sourceOf('a'), 'open')).toBeUndefined();
        expect(Reflect.get(h.sourceOf('b'), 'open')).toBeUndefined();
    });

    it('GAMECODE-13: a plugin read again keeps its route, and a load keeps no chain of earlier loads', async () => {
        const h = await started();
        const manifest = JSON.parse(fs.readFileSync(path.join(h.dir, 'manifest.json'), 'utf8'));
        fs.writeFileSync(
            path.join(h.dir, 'manifest.json'),
            JSON.stringify({ ...manifest, version: '2.0.0' }),
        );
        const first = loadedWith.get(h.loaded);
        if (!first) throw new Error('the load was not recorded');
        const sources = reloadPlugin(await loadQuickJs(), h.loaded, 'p', {
            ...first,
            log: () => undefined,
        });
        const reloaded = sources?.find(s => s.gameId === 'a');
        expect(reloaded).toBeDefined();
        expect(Reflect.get(reloaded ?? {}, 'open')).toBeUndefined();
        /* a load made over an earlier one holds that one's options, not the earlier load itself */
        const second = await loadPlugins([h.root], {
            coreVersion: '9.9.9',
            log: () => undefined,
            gameFolders: GAME_FOLDERS,
            sdkVersion: LIVE_FILES_SDK,
            route: h.door,
            previous: h.loaded,
        });
        expect(loadedWith.get(second)?.previous).toBeUndefined();
    });

    const BREACH = '(() => { const a = []; for (;;) a.push(new Array(100000).fill(1)); })()';
    const WHICH = (gameId: string) => ({ pluginId: 'p', gameId });

    it('GAMECODE-18: a breach in one game switches the whole plugin off, the other game too', async () => {
        const h = await started({ b: working('b', BREACH) }, false);
        await h.opener.open('p', 'a');
        /* b breaches each time it is read: four in a row leave the plugin waiting */
        for (let i = 0; i < 4; i++) {
            expect((await h.opener.open('p', 'b')).success).toBe(true);
            const session = h.opener.createSession(WHICH('b'), rigMemory());
            session?.poll();
            session?.close();
            h.clock.advance(CLOSE_AFTER_MS);
            await h.opener.open('p', 'a');
        }
        expect(h.opener.switchedOff('p', 'b')?.retryInMs).toBeGreaterThan(0);
        expect(h.opener.switchedOff('p', 'a')?.retryInMs).toBeGreaterThan(0);
        h.clock.advance(CLOSE_AFTER_MS);
        expect(await h.opener.open('p', 'a')).toMatchObject({
            success: false,
            kind: 'switched-off',
        });
    });

    it('GAMECODE-19: two working games are opened and read at once', async () => {
        const h = await started({ b: working('b') }, false);
        await h.opener.open('p', 'a');
        await h.opener.open('p', 'b');
        const a = h.opener.createSession(WHICH('a'), rigMemory());
        const b = h.opener.createSession(WHICH('b'), rigMemory());
        expect(a?.poll()).not.toBeNull();
        expect(b?.poll()).not.toBeNull();
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        expect(h.opener.stateOf('p', 'b')).toBe('open');
    });

    it('GAMECODE-19: a third open closes the game used longest ago, and never one being read', async () => {
        const h = await started({ b: working('b'), c: working('c') }, false);
        await h.opener.open('p', 'a');
        h.clock.advance(1000);
        await h.opener.open('p', 'b');
        h.clock.advance(1000);
        expect(await h.opener.open('p', 'c')).toMatchObject({ success: true });
        expect(h.opener.stateOf('p', 'a')).toBe('described');
        expect(h.opener.stateOf('p', 'b')).toBe('open');
        expect(h.opener.stateOf('p', 'c')).toBe('open');
        /* b is being read, so c (used later than b) is the one closed for the next open */
        const release = h.opener.holdWhileRead('p', 'b');
        h.clock.advance(1000);
        await h.opener.open('p', 'a');
        expect(h.opener.stateOf('p', 'b')).toBe('open');
        expect(h.opener.stateOf('p', 'c')).toBe('described');
        release();
    });

    it('GAMECODE-19: with two games being read a third is not opened, and the log says why', async () => {
        const h = await started({ b: working('b'), c: working('c') }, false);
        await h.opener.open('p', 'a');
        await h.opener.open('p', 'b');
        const holds = [h.opener.holdWhileRead('p', 'a'), h.opener.holdWhileRead('p', 'b')];
        const made = h.rig.engines.length;
        expect(await h.opener.open('p', 'c')).toMatchObject({ success: false });
        expect(h.opener.stateOf('p', 'c')).toBe('described');
        expect(h.opener.stateOf('p', 'a')).toBe('open');
        expect(h.opener.stateOf('p', 'b')).toBe('open');
        expect(h.rig.engines.length).toBe(made);
        expect(h.rig.lines.some(l => l.includes('p c') && l.includes('two games'))).toBe(true);
        for (const release of holds) release();
    });
});

describe('PLUGINLOAD-40: an update that changes whether each game has a file of its own', () => {
    it.each([
        ['one file to a file for each game', false],
        ['a file for each game to one file', true],
    ])(
        'PLUGINLOAD-40: a wrapped game keeps its views from %s, and is let go as it ends',
        async (_change, startsByGame) => {
            const { root, dir, door } = await started({}, false);
            const file = path.join(dir, 'manifest.json');
            const byGame: Record<string, unknown> = JSON.parse(fs.readFileSync(file, 'utf8'));
            const oneFile = {
                ...byGame,
                code: { file: 'a.js', sha256: sha(working('a')) },
                games: [
                    {
                        id: 'a',
                        title: 'a',
                        builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
                    },
                ],
            };
            const load = (version: string, isByGame: boolean) => {
                const manifest = { ...(isByGame ? byGame : oneFile), version };
                fs.writeFileSync(file, JSON.stringify(manifest));
                return loadPlugins([root], {
                    coreVersion: '9.9.9',
                    log: () => undefined,
                    gameFolders: GAME_FOLDERS,
                    sdkVersion: LIVE_FILES_SDK,
                    route: door,
                });
            };
            let loaded = await load('1.0.0', startsByGame);
            expect(loaded.refused).toEqual([]);
            const { opener, clock } = openRigOver(() => loaded, { sdkVersion: LIVE_FILES_SDK });
            const packId = () => opener.withPack({ pluginId: 'p', gameId: 'a' }, ({ id }) => id);
            const release = opener.holdForGame('p', 'a');
            await opener.open('p', 'a');
            expect(packId()).toBe('a');
            loaded = await load('2.0.0', !startsByGame);
            expect(loaded.refused).toEqual([]);
            opener.reloaded(loaded);
            /* a state asks for views, which opens it, and a later one has them */
            expect(packId).toThrow(PluginNotOpen);
            await vi.waitFor(() => expect(packId()).toBe('a'));
            clock.advance(10 * CLOSE_AFTER_MS);
            expect(packId()).toBe('a');
            release();
            clock.advance(CLOSE_AFTER_MS);
            expect(opener.stateOf('p', 'a')).toBe('described');
            expect(opener.stateOf('p')).toBe('described');
        },
    );
});
