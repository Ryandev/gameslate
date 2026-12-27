import { describe, expect, it } from 'vitest';
import type { PluginView } from '@gameslate/sdk';
import { findGame, gamesOf, groupGames, searchGames, gamesCountLine } from './games-list.js';

type Game = PluginView['games'][number];

const game = (id: string, title: string): Game => ({
    id,
    title,
    sources: [],
    blocked: false,
    unoffered: [],
    maps: { state: 'none' },
});

const plugin = (id: string, name: string, games: Game[]) =>
    ({
        id,
        name,
        version: '1.2.3',
        files: { accepted: true, lines: [] },
        games,
    }) as unknown as PluginView;

const LIST = [
    plugin('n64', 'Nintendo 64', [game('ys', "Yoshi's Story"), game('mk', 'Mario Kart 64')]),
    plugin('pc', 'PC', [game('doom', 'Doom')]),
    plugin('empty', 'Nothing', []),
];

describe('the games the PC lists (SETTINGS-222, 223)', () => {
    it('SETTINGS-222: every game of every plugin, with the plugin that provides it', () => {
        const all = gamesOf(LIST);
        expect(all.map(g => g.game.id)).toEqual(['ys', 'mk', 'doom']);
        expect(all[0]).toMatchObject({
            pluginId: 'n64',
            pluginName: 'Nintendo 64',
            version: '1.2.3',
        });
    });

    it('SETTINGS-222: the count line says one game in the singular', () => {
        expect(gamesCountLine(48)).toBe('48 games GameSlate can follow.');
        expect(gamesCountLine(1)).toBe('1 game GameSlate can follow.');
    });

    it('SETTINGS-223: groups by providing plugin, by name, each game by title', () => {
        const groups = groupGames(gamesOf(LIST));
        expect(groups.map(g => [g.name, g.games.map(x => x.game.title)])).toEqual([
            ['Nintendo 64', ['Mario Kart 64', "Yoshi's Story"]],
            ['PC', ['Doom']],
        ]);
    });

    it('SETTINGS-220: finds a game by the id the address holds, and only by an exact id', () => {
        const all = gamesOf(LIST);
        expect(findGame(all, 'doom')?.game.title).toBe('Doom');
        expect(findGame(all, 'DOOM')).toBeUndefined();
        expect(findGame(all, '<img src=x onerror=1>')).toBeUndefined();
        expect(findGame(all, 'toString')).toBeUndefined();
    });
});

describe('Find a game (SETTINGS-224)', () => {
    const all = gamesOf(LIST);

    it('SETTINGS-224: keeps games whose title or group name holds the text, ignoring case', () => {
        expect(searchGames(all, 'KART').map(g => g.game.id)).toEqual(['mk']);
        expect(searchGames(all, 'nintendo').map(g => g.game.id)).toEqual(['ys', 'mk']);
    });

    it('SETTINGS-224: blank text keeps everything; text matching nothing keeps nothing', () => {
        expect(searchGames(all, '  ')).toHaveLength(3);
        expect(searchGames(all, 'zzz')).toEqual([]);
    });
});
