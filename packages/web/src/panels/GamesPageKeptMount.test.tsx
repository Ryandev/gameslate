import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GamesKept } from '../hooks/useGamesKept.js';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { GamesPage } from './GamesPage.js';

/* A Games page that mounts straight on the list, with a place kept for it (SETTINGS-682, #889): Back
 * pressed twice before the page drew its game's address, or the list drawn after the page mounted.
 * jsdom's scrollTop takes any value, so these hold the order of the calls, not a real scroll. */

const base = pluginView().games[0];
if (base === undefined) throw new Error('the fixture has a game');
const plugin = pluginView({
    id: 'n64',
    name: 'Nintendo 64',
    games: ['mk', 'sf', 'ys'].map(id => ({ ...base, id, title: `Game ${id}` })),
});
const loaded = pluginsApi({ plugins: [plugin] });
const keptPlace = (): GamesKept => ({
    places: new Map([['list', { scrollTop: 300, opened: 'game:ys' }]]),
    query: 'game',
});

const page = (api: typeof loaded, kept: GamesKept) => (
    <div className="settings-page">
        <GamesPage api={api} playingId={null} mayChange={false} kept={kept} />
    </div>
);
const rowOf = (container: HTMLElement, id: string) =>
    container.querySelector<HTMLElement>(`[data-open="game:${id}"]`);

describe('SETTINGS-682: the list mounted with its place kept', () => {
    afterEach(() => {
        window.location.hash = '';
    });

    it('SETTINGS-682: scrolls to where it was left and focuses the opened row', () => {
        window.location.hash = '#settings/games';
        /* the first render is before the container is in the document, so focus is watched by call */
        const focused: unknown[] = [];
        const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
            this: HTMLElement,
        ) {
            focused.push(this);
        });
        const r = render(page(loaded, keptPlace()));
        spy.mockRestore();
        const scroller = r.container.querySelector<HTMLElement>('.settings-page');
        expect(scroller?.scrollTop).toBe(300);
        expect(focused).toEqual([rowOf(r.container, 'ys')]);
    });

    it('SETTINGS-682: waits for the list when the games arrive after the page mounted', () => {
        window.location.hash = '#settings/games';
        const kept = keptPlace();
        const r = render(page({ ...loaded, data: null }, kept));
        document.body.append(r.container);
        expect(r.container.querySelector('.settings-page')?.scrollTop).toBe(0);
        r.rerender(page(loaded, kept));
        expect(r.container.querySelector('.settings-page')?.scrollTop).toBe(300);
        expect(document.activeElement).toBe(rowOf(r.container, 'ys'));
        r.container.remove();
    });

    it('SETTINGS-682: a render while the address is on a game’s Permissions page neither uses nor spends the place', () => {
        /* the order a browser gives: Games re-renders on the new address before Settings swaps it out */
        window.location.hash = '#settings/permissions/ys';
        const kept = keptPlace();
        const r = render(page(loaded, kept));
        document.body.append(r.container);
        expect(kept.places.get('list')).toEqual({ scrollTop: 300, opened: 'game:ys' });
        expect(r.container.querySelector('.settings-page')?.scrollTop).toBe(0);
        /* and the real return, through the Games address, still finds it */
        act(() => {
            window.location.hash = '#settings/games';
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
        expect(r.container.querySelector('.settings-page')?.scrollTop).toBe(300);
        expect(document.activeElement).toBe(rowOf(r.container, 'ys'));
        expect(kept.places.has('list')).toBe(false);
        r.container.remove();
    });

    it('SETTINGS-682: a list opened from nothing is left where it is', () => {
        window.location.hash = '#settings/games';
        const kept: GamesKept = { places: new Map(), query: '' };
        const r = render(page(loaded, kept));
        document.body.append(r.container);
        const scroller = r.container.querySelector<HTMLElement>('.settings-page');
        if (scroller === null) throw new Error('no settings page');
        scroller.scrollTop = 50;
        r.rerender(page(loaded, kept));
        expect(scroller.scrollTop).toBe(50);
        expect(document.activeElement).not.toBe(rowOf(r.container, 'ys'));
        r.container.remove();
    });
});
