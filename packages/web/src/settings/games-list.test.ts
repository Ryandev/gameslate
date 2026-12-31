import { describe, expect, it } from 'vitest';
import type { JobStatus } from '@mabelguide/sdk';
import { pluginView } from '../testing/plugins.js';
import {
    filterGames,
    gamesOf,
    groupGames,
    mapsHeadline,
    systemLineOf,
    systemsOf,
} from './games-list.js';

type Game = ReturnType<typeof pluginView>['games'][number];

const base = pluginView().games[0];
if (base === undefined) throw new Error('the fixture has a game');
const game = (id: string, title: string, over: Partial<Game> = {}): Game => ({
    ...base,
    id,
    title,
    ...over,
});
const plugins = [
    pluginView({
        id: 'n64',
        name: 'Nintendo 64',
        games: [game('mk', 'Mario Kart'), game('ys', 'Yoshi’s Story')],
    }),
    pluginView({ id: 'idtech1', name: 'idTech 1', games: [game('doom', 'Doom')] }),
];

describe('SETTINGS-371, 373: the games list', () => {
    it('SETTINGS-371: every game, with its plugin, grouped by plugin name and sorted by title', () => {
        const groups = groupGames(gamesOf(plugins));
        expect(groups.map(g => [g.plugin.name, g.games.map(e => e.game.title)])).toEqual([
            ['idTech 1', ['Doom']],
            ['Nintendo 64', ['Mario Kart', 'Yoshi’s Story']],
        ]);
    });

    it('SETTINGS-373: a game stays when its title or plugin holds every word, in any case', () => {
        const all = gamesOf(plugins);
        const ids = (q: string) => filterGames(all, q).map(e => e.game.id);
        expect(ids('')).toEqual(['doom', 'mk', 'ys']);
        expect(ids('YOSHI')).toEqual(['ys']);
        expect(ids('nintendo kart')).toEqual(['mk']);
        expect(ids('  ')).toEqual(['doom', 'mk', 'ys']);
        expect(ids('zelda')).toEqual([]);
    });
});

describe('SETTINGS-376: the maps headline and its button', () => {
    const running = (gameId: string): JobStatus => ({
        id: 1,
        gameId,
        folder: 'f',
        state: 'running',
        total: 4,
        done: 1,
        built: 0,
        upToDate: 0,
        failed: 0,
        notes: [],
        failures: [],
    });
    const head = (over: Partial<Game> = {}, job: JobStatus | null = null) =>
        mapsHeadline(game('g', 'G', over), job);

    it('none built: as you play, Build', () => {
        expect(head({ maps: { state: 'none' } })).toMatchObject({
            headline: 'Maps are built as you play',
            button: 'Build',
        });
    });
    it('SETTINGS-695, SETTINGS-716: none built after a cancel or a delete: not built, and nothing says they are built as you play', () => {
        const words = head({ maps: { state: 'none', cancelled: true } });
        expect(words).toMatchObject({ headline: 'Maps are not built', button: 'Build' });
        expect(words.headline).not.toContain('as you play');
    });
    it.each([
        ['the player said Not now', { folder: 'f', missing: false, declined: true, ended: null }],
        [
            'the last run was cancelled',
            { folder: 'f', missing: false, declined: false, ended: 'cancelled' },
        ],
        ['the last run failed', { folder: 'f', missing: false, declined: false, ended: 'failed' }],
    ] as const)(
        'SETTINGS-488, SETTINGS-720: %s: no promise that the PC builds them while you play',
        (_why, build) => {
            const h = head({ maps: { state: 'none' }, build });
            expect(h.headline).not.toBe('Maps are built as you play');
            expect(h.now ?? '').not.toMatch(/builds them slowly/);
            expect(h.now).toMatch(/won’t build them by itself/);
            expect(h.button).toBe('Build');
        },
    );
    it('built: every map is built, Rebuild', () => {
        const maps = {
            state: 'built',
            at: '2026-12-01T00:00:00Z',
            code: { state: 'current' },
        } as const;
        expect(head({ maps })).toMatchObject({
            headline: 'Every map is built',
            button: 'Rebuild',
        });
    });
    it('SETTINGS-872: a Rebuild that changed nothing says it checked, and the button says what it does', () => {
        const maps = {
            state: 'built',
            at: '2026-12-01T00:00:00Z',
            code: { state: 'current' },
        } as const;
        const ended = (over: Partial<JobStatus>): JobStatus => ({ ...running('g'), ...over });
        const nothing = ended({ state: 'done', built: 0, failed: 0, upToDate: 27 });
        expect(head({ maps })).toMatchObject({
            now: 'Every map is already built.',
            buttonWords: 'Checks every map, and makes again any that need it.',
        });
        expect(head({ maps }, nothing).now).toBe('Checked. Nothing needed changing.');
        /* another game's job, a build that made something, a first build with nothing up to date */
        expect(head({ maps }, { ...nothing, gameId: 'other' }).now).toBe(
            'Every map is already built.',
        );
        expect(head({ maps }, { ...nothing, built: 2 }).now).toBe('Every map is already built.');
        expect(head({ maps }, { ...nothing, upToDate: 0 }).now).toBe('Every map is already built.');
    });
    it('SETTINGS-676: built maps, but the last build ended with failures: it says so, Rebuild', () => {
        const maps = {
            state: 'built',
            at: '2026-12-01T00:00:00Z',
            code: { state: 'current' },
        } as const;
        const ended = (over: Partial<JobStatus>): JobStatus => ({ ...running('g'), ...over });
        const bad = { headline: 'The last build ended with failures', button: 'Rebuild' };
        expect(head({ maps }, ended({ state: 'failed', built: 214, failed: 177 }))).toMatchObject(
            bad,
        );
        expect(head({ maps }, ended({ state: 'done', built: 3, failed: 1 }))).toMatchObject(bad);
        expect(head({ maps: { ...maps, lastBuildFailed: true } })).toMatchObject(bad);
        /* a clean or cancelled run, another game's failed run: still every map */
        const every = { headline: 'Every map is built' };
        expect(head({ maps }, ended({ state: 'done', built: 3, failed: 0 }))).toMatchObject(every);
        expect(head({ maps }, ended({ state: 'cancelled' }))).toMatchObject(every);
        expect(head({ maps }, ended({ state: 'failed', gameId: 'other' }))).toMatchObject(every);
        /* a clean run after a failed record */
        expect(
            head({ maps: { ...maps, lastBuildFailed: true } }, ended({ state: 'done', failed: 0 })),
        ).toMatchObject(every);
    });
    it('a running build of this game: Stop; another game’s job is not this one’s', () => {
        expect(head({}, running('g'))).toMatchObject({
            headline: 'Building every map…',
            button: 'Stop',
        });
        expect(head({}, running('other')).button).toBe('Build');
    });
    it('paused: the game blocked, or every folder blocked: no button', () => {
        const paused = { headline: 'Maps are paused (the game’s files are off)', button: null };
        expect(head({ blocked: true })).toMatchObject(paused);
        expect(head({ sources: [{ label: 'a', folder: 'f', blocked: true }] })).toMatchObject(
            paused,
        );
    });
    it('no folder: says so and offers no button; unknown says so and offers Build', () => {
        expect(head({ sources: [], lookedFor: [] })).toMatchObject({ button: null });
        expect(head({ sources: [], lookedFor: [] }).headline).toMatch(/No game files/);
        /* FILES-33: a game the PC can't build maps for says that, and a found folder waits */
        expect(head({ sources: [] }).headline).toBe('Mabel builds no maps for this game');
        const found = { id: 'o', folder: '~/x', lines: [], places: [], asked: [] };
        expect(head({ sources: [], lookedFor: [], found }).headline).toBe(
            'A folder was found for G: it waits for your answer',
        );
        /* GAMEDIR-50: a folder building already, and another found: the page still says it waits */
        const building = head({ sources: [{ label: 'a', folder: 'f', blocked: false }], found });
        expect(building.headline).toBe('Maps are built as you play');
        expect(building.now).toContain('A folder was found for G: it waits for your answer');
        expect(head({ sources: [{ label: 'a', folder: 'f', blocked: false }] }).now).not.toContain(
            'it waits for your answer',
        );
        const unknown = head({ maps: { state: 'unknown', reason: 'no record', code: null } });
        expect(unknown.headline).toMatch(/Can’t tell whether maps are built/);
        expect(unknown.button).toBe('Build');
    });
});

describe('SETTINGS-440, 445: systems and a game’s system line', () => {
    it('SETTINGS-440: one system per plugin, with its game count, in name order', () => {
        expect(systemsOf(gamesOf(plugins)).map(s => [s.plugin.id, s.count])).toEqual([
            ['idtech1', 1],
            ['n64', 2],
        ]);
    });

    it('SETTINGS-445: the system line is the plugin’s name, and none when it is the title', () => {
        const entries = gamesOf([
            ...plugins,
            pluginView({ id: 'bl', name: 'Blasphemous', games: [game('bl1', 'blasphemous ')] }),
        ]);
        const line = (id: string) => {
            const entry = entries.find(e => e.game.id === id);
            if (entry === undefined) throw new Error('no ' + id);
            return systemLineOf(entry);
        };
        expect(line('mk')).toBe('Nintendo 64');
        expect(line('bl1')).toBeNull();
    });
});
