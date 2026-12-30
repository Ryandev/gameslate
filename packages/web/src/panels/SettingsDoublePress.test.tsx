import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACED_QUIET_MS } from '../gamepad/firstControl.js';
import { pairingApi } from '../testing/pairing.js';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage } from './SettingsPage.js';

/*
 * STEAMENTRY-28 (#1100): a double press on a row that opens a page never presses the control the page
 * puts in focus. Through the real SettingsPage, by key, on fake timers: the clock (performance.now
 * too, no clock passed to the code) only moves when a test moves it, so the 300 ms window is stepped,
 * never waited for.
 */

const base = pluginView().games[0];
if (base === undefined) throw new Error('the fixture has a game');
const game = (id: string, title: string) => ({ ...base, id, title });
const permissionGame = {
    gameId: 'oot',
    title: 'Ocarina of Time',
    plugin: { id: 'n64', name: 'Nintendo 64' },
    status: 'allowed',
    problem: null,
    filesAgain: false,
    switches: { read: { on: true, usable: true }, live: { on: true, usable: true }, folders: [] },
};

const key = (k: string, to: Element | Window = window) =>
    act(() => {
        to.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    });
const advance = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

let fetched: { url: string; method: string }[] = [];
let api = pluginsApi();
beforeEach(() => {
    vi.useFakeTimers();
    fetched = [];
    api = pluginsApi({
        plugins: [
            pluginView({
                id: 'n64',
                name: 'Nintendo 64',
                games: [game('oot', 'Ocarina of Time'), game('mk', 'Mario Kart')],
            }),
        ],
    });
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            fetched.push({ url: String(url), method: init?.method ?? 'GET' });
            return Promise.resolve(
                String(url).startsWith('/api/permissions')
                    ? new Response(JSON.stringify({ problem: null, games: [permissionGame] }))
                    : new Response('{}', { status: 404 }),
            );
        }),
    );
    window.history.replaceState(null, '', '/');
    window.location.hash = '';
    window.dispatchEvent(new Event('pointerdown'));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.location.hash = '';
});

const open = () =>
    render(<SettingsPage {...settingsProps({ plugins: api, pairing: pairingApi() })} />, {
        attached: true,
    });
const link = (r: ReturnType<typeof open>, text: string) =>
    [...r.container.querySelectorAll<HTMLElement>('a, button')].find(a =>
        (a.textContent ?? '').includes(text),
    );
/* one press as a keyboard makes it: the keydown, then the click it makes, on what has the focus */
const press = async (el: Element | null | undefined) => {
    expect(el, 'the control to press').toBeInstanceOf(HTMLElement);
    if (!(el instanceof HTMLElement)) return;
    el.focus();
    key('Enter', el);
    act(() => el.click());
    /* the page puts its first control in focus a moment later, as a browser's second press comes later */
    await advance(20);
};
/* go to a row's list by key, the way the player would, with the clock past each page's quiet time */
async function reach(r: ReturnType<typeof open>, via: string[]) {
    key('ArrowDown');
    await advance(PLACED_QUIET_MS + 100);
    for (const text of via) {
        await press(link(r, text));
        await advance(PLACED_QUIET_MS + 100);
    }
}
/* the names of the api's actions that were called (a read of the list is not an action) */
const actionsDone = () =>
    Object.entries(api)
        .filter(([name, fn]) => name !== 'listPlugins' && vi.isMockFunction(fn))
        .filter(([, fn]) => vi.mocked(fn).mock.calls.length > 0)
        .map(([name]) => name);
const posts = () => fetched.filter(f => f.method !== 'GET' && f.url.includes('permissions'));

const ROWS: {
    name: string;
    via: string[];
    row: string;
    hash: string;
    /** the page after a second press that did nothing */
    untouched: () => void;
    /** the page after a press that came after the quiet time */
    later: () => void;
}[] = [
    {
        name: 'a system → a game: Build is not pressed',
        via: ['Supported games', 'Nintendo 64'],
        row: 'Ocarina of Time',
        hash: '#settings/games/oot',
        untouched: () => expect(api.startJob).not.toHaveBeenCalled(),
        later: () => expect(api.startJob).toHaveBeenCalledOnce(),
    },
    {
        name: "Permissions' list → a game: its read switch is not turned off",
        via: ['Permissions'],
        row: 'Ocarina of Time',
        hash: '#settings/permissions/oot',
        untouched: () => expect(posts()).toEqual([]),
        later: () => expect(posts()).toHaveLength(1),
    },
    {
        name: "Plugins' list → a plugin: nothing on its page is pressed",
        via: ['Plugins'],
        row: 'Nintendo 64',
        hash: '#settings/plugins/n64',
        untouched: () => {
            expect(window.location.hash).toBe('#settings/plugins/n64');
            expect(actionsDone()).toEqual([]);
        },
        later: () =>
            expect(
                window.location.hash !== '#settings/plugins/n64' || actionsDone().length > 0,
            ).toBe(true),
    },
    {
        name: "Supported games' list → a system: its first game is not opened",
        via: ['Supported games'],
        row: 'Nintendo 64',
        hash: '#settings/games/system/n64',
        untouched: () => expect(window.location.hash).toBe('#settings/games/system/n64'),
        later: () => expect(window.location.hash).toMatch(/^#settings\/games\/(oot|mk)$/),
    },
];

describe('STEAMENTRY-28: the second press of a double press does nothing', () => {
    it.each(ROWS)('$name', async ({ via, row, hash, untouched }) => {
        const r = open();
        await reach(r, via);
        await press(link(r, row));
        const placed = document.activeElement;
        expect(
            placed?.closest('.settings-card-body'),
            'the page put its first control in focus',
        ).not.toBeNull();
        await press(placed);
        expect(window.location.hash).toBe(hash);
        untouched();
    });

    it.each(ROWS)(
        '$name: after the quiet time a press works',
        async ({ via, row, hash, later }) => {
            const r = open();
            await reach(r, via);
            await press(link(r, row));
            expect(window.location.hash).toBe(hash);
            await advance(PLACED_QUIET_MS + 50);
            await press(document.activeElement);
            later();
        },
    );

    it('the quiet time is 300 ms of the real clock: held at 250, pressing at 350', async () => {
        const r = open();
        await reach(r, ['Permissions']);
        await press(link(r, 'Ocarina of Time'));
        await advance(230);
        await press(document.activeElement);
        expect(posts()).toEqual([]);
        await advance(100);
        await press(document.activeElement);
        expect(posts()).toHaveLength(1);
    });

    it('a redraw of the page inside the quiet time does not start it again', async () => {
        const r = open();
        await reach(r, ['Permissions']);
        await press(link(r, 'Ocarina of Time'));
        await advance(200);
        act(
            () =>
                void document
                    .querySelector('.settings-card-body')
                    ?.append(document.createElement('div')),
        );
        await advance(150);
        await press(document.activeElement);
        expect(posts()).toHaveLength(1);
    });

    it('a click of a mouse or a finger (it has a detail) is never held', async () => {
        const r = open();
        await reach(r, ['Supported games']);
        await press(link(r, 'Nintendo 64'));
        const first = document.activeElement;
        act(() => void first?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
        await advance(20);
        expect(window.location.hash).toMatch(/^#settings\/games\/(oot|mk)$/);
    });
});
