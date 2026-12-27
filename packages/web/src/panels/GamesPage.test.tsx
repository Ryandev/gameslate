import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobStatus, PluginView } from '@gameslate/sdk';
import { gamesOf } from '../settings/games-list.js';
import { hashOfGame } from '../settings/settings-route.js';
import { render } from '../testing/render.js';
import { GamesPage, type GamesPageProps } from './GamesPage.js';

type Game = PluginView['games'][number];

const game = (id: string, title: string, over: Partial<Game> = {}): Game => ({
    id,
    title,
    sources: [{ label: 'Game folder', folder: `/games/${id}`, blocked: false }],
    blocked: false,
    unoffered: [],
    maps: { state: 'none' },
    build: { folder: `/games/${id}`, missing: false, declined: false, ended: null },
    ...over,
});

const plugin = (id: string, name: string, games: Game[]): PluginView =>
    ({ id, name, version: '0.159.33', files: { accepted: true, lines: [] }, games }) as never;

const PLUGINS = [
    plugin('n64', 'Nintendo 64', [game('ys', 'Yoshi’s Story'), game('mk', 'Mario Kart 64')]),
    plugin('pc', 'PC', [game('doom', 'Doom')]),
];

const api = () => ({
    startJob: vi.fn(async () => {}),
    cancelJob: vi.fn(async () => {}),
});

function page(over: Partial<GamesPageProps> = {}) {
    const props: GamesPageProps = {
        plugins: PLUGINS,
        loaded: true,
        error: null,
        job: null,
        playingId: null,
        gameId: null,
        mayChange: true,
        api: api(),
        onOpen: vi.fn(),
        onCorrect: vi.fn(),
        onPlugins: vi.fn(),
        ...over,
    };
    return { props, r: render(<GamesPage {...props} />) };
}

const typeInto = (input: HTMLInputElement, text: string) => {
    const field = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
        /* React reads the value through the prototype's setter, so the field is set through it */
        field?.set?.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
};

beforeEach(() => {
    window.location.hash = '';
});
afterEach(() => {
    window.location.hash = '';
});

describe('the Games page (SETTINGS-222 to 225)', () => {
    it('SETTINGS-222: says how many games GameSlate can follow', () => {
        const { r } = page();
        expect(r.text()).toContain('3 games GameSlate can follow.');
    });

    it('SETTINGS-222: before the PC answers it says so, and a refusal shows its reason', () => {
        const waiting = page({ loaded: false, plugins: [] });
        expect(waiting.r.text()).not.toContain('games GameSlate can follow');
        expect(waiting.r.text()).toContain('Looking for games');
        const failed = page({ loaded: false, plugins: [], error: 'HTTP 500' });
        expect(failed.r.container.querySelector('[role="alert"]')?.textContent).toContain(
            'HTTP 500',
        );
    });

    it('SETTINGS-223: groups start closed, say so in words, and open on a tap', () => {
        const { r } = page();
        const heads = [...r.container.querySelectorAll<HTMLButtonElement>('.games-group-head')];
        expect(heads).toHaveLength(2);
        expect(heads[0]?.textContent).toContain('Nintendo 64');
        expect(heads[0]?.textContent).toContain('2 games');
        expect(heads[0]?.textContent).toContain('Closed');
        expect(heads[0]?.getAttribute('aria-expanded')).toBe('false');
        expect(r.text()).not.toContain('Mario Kart 64');
        r.click(heads[0]);
        expect(heads[0]?.getAttribute('aria-expanded')).toBe('true');
        expect(heads[0]?.textContent).toContain('Open');
        expect(r.text()).toContain('Mario Kart 64');
        expect(r.text()).not.toContain('Doom');
    });

    it('SETTINGS-223: a game row is a link to its own address', () => {
        const { r, props } = page();
        r.click(r.container.querySelector<HTMLButtonElement>('.games-group-head') ?? undefined);
        const link = [...r.container.querySelectorAll('a')].find(a =>
            a.textContent?.includes('Yoshi’s Story'),
        );
        expect(link?.getAttribute('href')).toBe(hashOfGame('ys'));
        r.click(link);
        expect(props.onOpen).toHaveBeenCalledWith('ys');
    });

    it('SETTINGS-224: Find a game keeps matching games, opens their groups, and clearing closes them', () => {
        const { r } = page();
        const input = r.container.querySelector<HTMLInputElement>('input');
        expect(r.container.querySelector('label')?.textContent).toBe('Find a game');
        expect(input?.placeholder).toBe('Name or console');
        if (input === null) throw new Error('no input');
        typeInto(input, 'KART');
        expect(r.text()).toContain('Mario Kart 64');
        expect(r.text()).not.toContain('Yoshi');
        expect(r.text()).not.toContain('Doom');
        typeInto(input, '');
        expect(r.text()).not.toContain('Mario Kart 64');
    });

    it('SETTINGS-224: a console name finds its games; no match says so with the text', () => {
        const { r } = page();
        const input = r.container.querySelector<HTMLInputElement>('input');
        if (input === null) throw new Error('no input');
        typeInto(input, 'nintendo');
        expect(r.text()).toContain('Yoshi’s Story');
        typeInto(input, 'zelda');
        expect(r.text()).toContain('No game matches “zelda”');
    });

    it('SETTINGS-225: Playing now names the running game, with a mark and a word, and opens it', () => {
        const { r, props } = page({ playingId: 'doom' });
        const section = r.container.querySelector('[aria-label="Playing now"]');
        expect(section?.textContent).toContain('Doom');
        expect(section?.textContent).toContain('● Playing');
        r.click(section?.querySelector('a') ?? undefined);
        expect(props.onOpen).toHaveBeenCalledWith('doom');
    });

    it('SETTINGS-225: nothing running, or a running game the PC doesn’t list, draws no heading', () => {
        expect(page().r.text()).not.toContain('Playing now');
        expect(page({ playingId: 'unlisted' }).r.text()).not.toContain('Playing now');
    });

    it('SETTINGS-164: no element has a tooltip', () => {
        const { r } = page({ playingId: 'doom' });
        expect(r.container.querySelectorAll('[title]')).toHaveLength(0);
    });
});

describe('a game’s address (SETTINGS-220, 234)', () => {
    it('SETTINGS-220: an id the PC doesn’t list shows the list and asks to correct the address', () => {
        const { r, props } = page({ gameId: 'nope' });
        expect(props.onCorrect).toHaveBeenCalledTimes(1);
        expect(r.text()).toContain('GameSlate can follow');
    });

    it('SETTINGS-220: nothing is corrected before the PC has answered, or for a listed game', () => {
        const waiting = page({ gameId: 'nope', loaded: false, plugins: [] });
        expect(waiting.props.onCorrect).not.toHaveBeenCalled();
        const listed = page({ gameId: 'ys' });
        expect(listed.props.onCorrect).not.toHaveBeenCalled();
    });

    it('SETTINGS-234: an id holding markup draws none of it', () => {
        const evil = '<img src=x onerror=1>';
        const { r } = page({ gameId: evil });
        expect(r.container.querySelector('img')).toBeNull();
        expect(r.text()).not.toContain(evil);
    });
});

describe('a game’s page (SETTINGS-226 to 232)', () => {
    const maps = (over: Partial<Game> = {}) =>
        page({
            gameId: 'ys',
            plugins: [plugin('n64', 'Nintendo 64', [game('ys', 'Yoshi’s Story', over)])],
        });
    const BUILT: Game['maps'] = {
        state: 'built',
        at: '2026-12-01T10:00:00Z',
        code: { state: 'current' },
    };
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

    it('SETTINGS-226: says which plugin provides the game, under the page’s title', () => {
        expect(maps().r.text()).toContain('Nintendo 64');
    });

    it('SETTINGS-227: the headline and its one button', () => {
        const { r } = maps();
        expect(r.text()).toContain('Maps are built as you play');
        expect(r.button('Build')).toBeDefined();
        expect(r.button('Stop')).toBeUndefined();
        expect(r.button('Delete')).toBeUndefined();
    });

    it('SETTINGS-228: Now, and what the button does', () => {
        const { r } = maps();
        const text = r.container.querySelector('.games-now')?.textContent ?? '';
        expect(text).toContain('Now');
        expect(text).toContain('Each area is built the first time you reach it');
        expect(text).toContain('Build');
        expect(text).toContain('uses more disk space');
    });

    it('SETTINGS-229: Build starts from the folder the page chose', () => {
        const p = maps();
        p.r.click(p.r.button('Build'));
        expect(p.props.api.startJob).toHaveBeenCalledWith('ys', '/games/ys');
    });

    it('SETTINGS-229: Stop cancels the running build', () => {
        const p = page({
            gameId: 'ys',
            job: job(),
            plugins: [plugin('n64', 'Nintendo 64', [game('ys', 'Yoshi’s Story')])],
        });
        expect(p.r.text()).toContain('Building every map…');
        expect(p.r.text()).toContain('5 of 20');
        p.r.click(p.r.button('Stop'));
        expect(p.props.api.cancelJob).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-229: Build is off with its reason while another game builds', () => {
        const p = page({
            gameId: 'ys',
            job: job({ gameId: 'other' }),
            plugins: [plugin('n64', 'Nintendo 64', [game('ys', 'Yoshi’s Story')])],
        });
        expect(p.r.button('Build')?.disabled).toBe(true);
        expect(p.r.text()).toContain('Another game’s maps are being built.');
    });

    it('SETTINGS-229: a refused start shows the PC’s reason', async () => {
        const p = maps();
        vi.mocked(p.props.api.startJob).mockRejectedValueOnce(new Error('No room on disk'));
        await act(() => Promise.resolve(p.r.button('Build')?.click()));
        expect(p.r.container.querySelector('[role="alert"]')?.textContent).toContain(
            'No room on disk',
        );
    });

    it('SETTINGS-229: only the PC or a paired device presses; anyone else is told', () => {
        const p = page({
            gameId: 'ys',
            mayChange: false,
            plugins: [plugin('n64', 'Nintendo 64', [game('ys', 'Yoshi’s Story', { maps: BUILT })])],
        });
        expect(p.r.button('Rebuild')).toBeUndefined();
        expect(p.r.button('Delete')).toBeUndefined();
        expect(p.r.text()).toContain('Only the PC or a paired device changes maps.');
        expect(p.r.text()).toContain('Every map is built');
    });

    it('SETTINGS-230: Delete shows only with built maps, is off, and says it isn’t available yet', () => {
        const { r } = maps({ maps: BUILT });
        const del = r.button('Delete');
        expect(del?.disabled).toBe(true);
        expect(del?.className).toContain('settings-btn-danger');
        expect(r.button('Rebuild')).toBeDefined();
        expect(r.text()).toContain('Deleting maps from this page isn’t available yet.');
        expect(maps().r.text()).not.toContain('Deleting maps');
    });

    it('SETTINGS-231: the Permissions row is a mark and a word, from the game’s block', () => {
        expect(maps().r.text()).toContain('● Reading allowed');
        const blocked = maps({ blocked: true }).r;
        expect(blocked.text()).toContain('● Reading blocked');
        expect(blocked.text()).toContain('Maps are paused (the game’s files are off)');
    });

    it('SETTINGS-232: Provided by names the plugin and version, and opens Plugins', () => {
        const p = maps();
        const row = [...p.r.container.querySelectorAll('a')].find(a =>
            a.textContent?.includes('Provided by'),
        );
        expect(row?.textContent).toContain('Nintendo 64 plugin');
        expect(row?.textContent).toContain('0.159.33');
        expect(row?.getAttribute('href')).toBe('#settings/plugins');
        p.r.click(row);
        expect(p.props.onPlugins).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-164: no tooltip, and no icon in a button', () => {
        const { r } = maps({ maps: BUILT });
        expect(r.container.querySelectorAll('[title]')).toHaveLength(0);
        expect(r.container.querySelectorAll('button svg')).toHaveLength(0);
    });
});

describe('returning to the list (SETTINGS-226)', () => {
    it('SETTINGS-226: the groups the player opened are still open, and the scroll place is back', () => {
        const wrap = document.createElement('div');
        wrap.className = 'settings-page';
        document.body.append(wrap);
        const first = page();
        wrap.append(first.r.container);
        first.r.click(
            first.r.container.querySelector<HTMLButtonElement>('.games-group-head') ?? undefined,
        );
        wrap.scrollTop = 140;
        first.r.rerender(<GamesPage {...first.props} gameId="ys" />);
        expect(wrap.scrollTop).toBe(0);
        first.r.rerender(<GamesPage {...first.props} gameId={null} />);
        expect(first.r.text()).toContain('Mario Kart 64');
        expect(wrap.scrollTop).toBe(140);
        wrap.remove();
    });
});

describe('what the page reads (SETTINGS-222)', () => {
    it('the games are the PC’s list, in the plugins’ own words', () => {
        expect(gamesOf(PLUGINS)).toHaveLength(3);
    });
});
