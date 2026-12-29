import { describe, expect, it } from 'vitest';
import { permissionsListing, type OfferedGame } from './permission-view.js';
import type { BlocksNow } from './reading-blocks.js';

const none = new Set<string>();
const okBlocks: BlocksNow = {
    kind: 'ok',
    games: none,
    folders: none,
    liveOff: none,
    filesAgain: none,
    heldLive: none,
    heldAssets: none,
    noMaps: none,
};
const offer = (gameId: string, title: string, folders: string[], pluginId = 'p'): OfferedGame => ({
    pluginId,
    pluginName: 'Plugin',
    gameId,
    title,
    folders,
});

const listing = (
    games: OfferedGame[],
    blocks: BlocksNow = okBlocks,
    resolve: (folder: string) => string = f => f,
    foldersProblem: string | null = null,
) =>
    permissionsListing({
        blocks: { now: () => blocks },
        answers: () => ({ problem: null, answers: [] }),
        paused: () => false,
        coversAllBuilds: () => true,
        games: () => games,
        resolveFolder: resolve,
        foldersProblem: () => foldersProblem,
    });

describe('a damaged folders record makes every switch unusable (#546 finding 19)', () => {
    it('SETTINGS-351: the page says why, shows Blocked, and offers no usable switch, as every write is refused', () => {
        const body = listing(
            [offer('a', 'Game A', ['~/Games/a'])],
            okBlocks,
            f => f,
            'folders damaged',
        );
        expect(body.problem).toBe('folders damaged');
        expect(body.games[0]).toMatchObject({ status: 'blocked', problem: 'folders damaged' });
        expect(body.games[0]?.switches.read.usable).toBe(false);
        expect(body.games[0]?.switches.live.usable).toBe(false);
        expect(body.games[0]?.switches.folders[0]?.usable).toBe(false);
        expect(listing([offer('a', 'Game A', ['~/Games/a'])]).problem).toBeNull();
    });
});

describe('a game whose maps are held shows its folders off (SETTINGS-672)', () => {
    it('SETTINGS-672: its own hold, or its plugin’s old maps switch, turns its folders off; another game of the plugin keeps its own', () => {
        const games = [offer('a', 'A', ['~/a']), offer('b', 'B', ['~/b'])];
        const own = listing(games, { ...okBlocks, noMaps: new Set(['a']) });
        expect(own.games.map(g => g.switches.folders[0]?.on)).toEqual([false, true]);
        const plugin = listing(games, { ...okBlocks, heldAssets: new Set(['p']) });
        expect(plugin.games.map(g => g.switches.folders[0]?.on)).toEqual([false, false]);
    });
});

describe('a folder is the same folder under any name (#546 finding 7)', () => {
    it('SETTINGS-297: a folder blocked by the name of a link to it is off on the page, as the build refuses it', () => {
        const links: Record<string, string> = { '~/Games/link': '~/Games/real' };
        const resolve = (f: string) => links[f] ?? f;
        const blocks: BlocksNow = { ...okBlocks, folders: new Set(['~/Games/link']) };
        const body = listing([offer('a', 'Game A', ['~/Games/real'])], blocks, resolve);
        expect(body.games[0]?.switches.folders[0]).toMatchObject({
            folder: '~/Games/real',
            on: false,
        });
        /* a name that is no link to it is still its own folder */
        const other = listing([offer('a', 'Game A', ['~/Games/other'])], blocks, resolve);
        expect(other.games[0]?.switches.folders[0]).toMatchObject({ on: true });
    });
});

describe('a folder switch belongs to every game that offers the folder (SETTINGS-291)', () => {
    it('SETTINGS-291: each switch names the other games that share its folder, by id and title', () => {
        const body = listing([
            offer('a', 'Game A', ['~/Games/x', '~/Games/own']),
            offer('b', 'Game B', ['~/Games/x'], 'q'),
            offer('c', 'Game C', ['~/Games/y']),
        ]);
        const folders = (id: string) => body.games.find(g => g.gameId === id)?.switches.folders;
        expect(folders('a')).toEqual([
            expect.objectContaining({
                folder: '~/Games/x',
                sharedWith: [{ gameId: 'b', title: 'Game B' }],
            }),
            expect.objectContaining({ folder: '~/Games/own', sharedWith: [] }),
        ]);
        expect(folders('b')?.[0]?.sharedWith).toEqual([{ gameId: 'a', title: 'Game A' }]);
        expect(folders('c')?.[0]?.sharedWith).toEqual([]);
    });

    it('SETTINGS-291: a sharing game’s title is shown as text, never as the plugin wrote it', () => {
        const body = listing([
            offer('a', 'Game A', ['~/Games/x']),
            offer('b', 'Game\r\n[x] fake‮', ['~/Games/x'], 'q'),
        ]);
        const named = body.games[0]?.switches.folders[0]?.sharedWith[0]?.title ?? '';
        expect(named).not.toMatch(/[\r\n‮]/);
        expect(named).toContain('Game');
    });
});
