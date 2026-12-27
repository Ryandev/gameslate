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
};
const offer = (gameId: string, title: string, folders: string[], pluginId = 'p'): OfferedGame => ({
    pluginId,
    pluginName: 'Plugin',
    gameId,
    title,
    folders,
});

const listing = (games: OfferedGame[]) =>
    permissionsListing({
        blocks: { now: () => okBlocks },
        answers: () => ({ problem: null, answers: [] }),
        paused: () => false,
        games: () => games,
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
