import { describe, expect, it } from 'vitest';
import type { JobStatus, PluginView } from '@gameslate/sdk';
import { mapsCardOf, type MapsCardInput } from './game-maps.js';

type Game = PluginView['games'][number];

const BUILT = {
    state: 'built',
    at: '2026-12-01T10:00:00Z',
    code: { state: 'current' },
} as const;

const game = (over: Partial<Game> = {}): Game => ({
    id: 'ys',
    title: "Yoshi's Story",
    sources: [{ label: 'Game folder', folder: '/games/ys', blocked: false }],
    blocked: false,
    unoffered: [],
    maps: { state: 'none' },
    build: { folder: '/games/ys', missing: false, declined: false, ended: null },
    ...over,
});

const job = (over: Partial<JobStatus> = {}): JobStatus => ({
    id: 1,
    gameId: 'ys',
    folder: '/games/ys',
    state: 'running',
    total: 20,
    done: 5,
    built: 5,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
    ...over,
});

const card = (over: Partial<MapsCardInput> = {}) =>
    mapsCardOf({ game: game(), job: null, filesAccepted: true, ...over });

const labels = (c: ReturnType<typeof card>) => c.buttons.map(b => b.label);

describe('a game’s Maps card (SETTINGS-227 to 230)', () => {
    it('SETTINGS-227: nothing built: built as you play, with Build', () => {
        const c = card();
        expect(c.headline).toBe('Maps are built as you play');
        expect(labels(c)).toEqual(['Build']);
        expect(c.showDelete).toBe(false);
    });

    it('SETTINGS-227: this game’s build running: Stop only', () => {
        const c = card({ job: job() });
        expect(c.headline).toBe('Building every map…');
        expect(labels(c)).toEqual(['Stop']);
        expect(c.buttons[0]?.kind).toBe('stop');
        expect(c.now).toContain('5 of 20');
    });

    it('SETTINGS-227: every map built: Rebuild', () => {
        const c = card({ game: game({ maps: BUILT }) });
        expect(c.headline).toBe('Every map is built');
        expect(labels(c)).toEqual(['Rebuild']);
    });

    it('SETTINGS-227: the game’s files are off: paused, no build button', () => {
        const c = card({ game: game({ blocked: true }) });
        expect(c.headline).toBe('Maps are paused (the game’s files are off)');
        expect(c.buttons).toEqual([]);
    });

    it('SETTINGS-227: a PC that couldn’t say says exactly that, and never claims none built', () => {
        const c = card({
            game: game({ maps: { state: 'unknown', reason: 'no record', code: null } }),
        });
        expect(c.headline).toBe('The PC couldn’t say whether maps are built');
        expect(labels(c)).toEqual(['Build']);
        expect(c.showDelete).toBe(false);
    });

    it('SETTINGS-227: a game whose plugin builds no maps has no buttons', () => {
        const c = card({ game: game({ build: undefined }) });
        expect(c.headline).toBe('This game’s plugin builds no maps');
        expect(c.buttons).toEqual([]);
    });

    it('SETTINGS-227: a failed or finished job of another game changes nothing here', () => {
        expect(card({ job: job({ gameId: 'other', state: 'done' }) }).headline).toBe(
            'Maps are built as you play',
        );
        expect(card({ job: job({ state: 'failed' }) }).headline).toBe('Maps are built as you play');
    });

    it('SETTINGS-228: under the headline: what is happening now, and what the button does', () => {
        const c = card();
        expect(c.now).toBe('Each area is built the first time you reach it, with a short wait.');
        expect(c.buttons[0]?.help).toContain('uses more disk space');
        expect(card({ game: game({ maps: BUILT }) }).buttons[0]?.help).toContain('again');
        expect(card({ job: job() }).buttons[0]?.help).toContain('What’s built stays');
    });

    it('SETTINGS-228: no disk space is made up where the PC sends none', () => {
        expect(JSON.stringify(card({ game: game({ maps: BUILT }) }))).not.toMatch(
            /MB|GB|disk space used/,
        );
    });

    it('SETTINGS-229: Build starts from the first folder not blocked', () => {
        const sources = [
            { label: 'A', folder: '/a', blocked: true },
            { label: 'B', folder: '/b', blocked: false },
        ];
        const c = card({ game: game({ sources }) });
        expect(c.buttons[0]).toMatchObject({ kind: 'build', folder: '/b' });
        expect(c.buttons[0]?.off).toBeUndefined();
    });

    it('SETTINGS-229: Build is off, with the reason, with no folder, no accepted files, or a build elsewhere', () => {
        expect(card({ game: game({ sources: [] }) }).buttons[0]?.off).toBe(
            'No folder with the game’s files was found.',
        );
        expect(card({ filesAccepted: false }).buttons[0]?.off).toBe(
            'Accept the plugin’s files first, in Settings → Plugins.',
        );
        expect(card({ job: job({ gameId: 'other' }) }).buttons[0]?.off).toBe(
            'Another game’s maps are being built.',
        );
    });

    it('SETTINGS-229: Stop is never off', () => {
        expect(card({ job: job(), filesAccepted: false }).buttons[0]?.off).toBeUndefined();
    });

    it('SETTINGS-230: Delete is shown only where maps are built, and says it isn’t available yet', () => {
        const c = card({ game: game({ maps: BUILT }) });
        expect(c.showDelete).toBe(true);
        expect(c.deleteNote).toBe('Deleting maps from this page isn’t available yet.');
        expect(card({ game: game({ maps: BUILT, blocked: true }) }).showDelete).toBe(true);
        /* the ticket's table: while building every map the one button is Stop */
        expect(card({ game: game({ maps: BUILT }), job: job() }).showDelete).toBe(false);
        expect(card().showDelete).toBe(false);
    });
});
