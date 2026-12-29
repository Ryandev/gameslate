import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageControlsOf } from '../gamepad/arrowFocus.js';
import { pairingApi } from '../testing/pairing.js';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { skipQuietTime } from '../testing/quietTime.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage } from './SettingsPage.js';

/*
 * STEAMENTRY-18, 19 (#1088, #1100): every page inside a page, reached BY KEY through the real SettingsPage
 * (attached to the document first, as a browser has it), in an ordinary browser and in ?steam: a control
 * of the page has the focus, and Escape (or a pad's B) goes back one level. jsdom has no layout, so the
 * sizes and the arrow order are the page checks' (tools/ui-check-steam-settings.mjs).
 */

const base = pluginView().games[0];
if (base === undefined) throw new Error('the fixture has a game');
const game = (id: string, title: string) => ({ ...base, id, title });
const listed = () =>
    pluginsApi({
        plugins: [
            pluginView({
                id: 'n64',
                name: 'Nintendo 64',
                games: [game('oot', 'Ocarina of Time'), game('mk', 'Mario Kart')],
            }),
        ],
    });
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
const settle = (ms = 10) =>
    act(async () => {
        await new Promise(done => setTimeout(done, ms));
    });

let permissionsAfter = 0;
beforeEach(() => {
    permissionsAfter = 0;
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) =>
            String(url).startsWith('/api/permissions')
                ? new Promise<Response>(done =>
                      setTimeout(
                          () =>
                              done(
                                  new Response(
                                      JSON.stringify({ problem: null, games: [permissionGame] }),
                                  ),
                              ),
                          permissionsAfter,
                      ),
                  )
                : Promise.resolve(new Response('{}', { status: 404 })),
        ),
    );
    window.dispatchEvent(new Event('pointerdown'));
});
afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    window.location.hash = '';
    window.history.replaceState(null, '', '/');
});

function open() {
    return render(
        <SettingsPage {...settingsProps({ plugins: listed(), pairing: pairingApi() })} />,
        { attached: true },
    );
}
const page = (r: ReturnType<typeof open>) =>
    r.container.querySelector<HTMLElement>('.settings-own') as HTMLElement;
const link = (r: ReturnType<typeof open>, text: string) =>
    [...r.container.querySelectorAll<HTMLElement>('a, button')].find(a =>
        (a.textContent ?? '').includes(text),
    );
/* by key: focus the control, Enter (the keydown first, as a keyboard sends it, then the click it makes) */
const enter = async (el: HTMLElement | undefined) => {
    expect(el, 'the control to press').toBeDefined();
    /* a player's next press comes after the page's quiet time (STEAMENTRY-27) */
    skipQuietTime();
    el?.focus();
    key('Enter', el);
    act(() => el?.click());
    await settle(30);
};
const focusIsAControlOfThePage = (r: ReturnType<typeof open>) => {
    const at = document.activeElement;
    expect(at).not.toBe(document.body);
    expect(pageControlsOf(page(r))).toContain(at);
};

/* each page inside a page: how to reach it from the home list, where it sits, and where Escape goes */
const WAYS: {
    name: string;
    via: string[];
    hash: string;
    back: string;
    slow?: boolean;
}[] = [
    {
        name: "Supported games' list",
        via: ['Supported games'],
        hash: '#settings/games',
        back: '#settings',
    },
    {
        name: 'a system',
        via: ['Supported games', 'Nintendo 64'],
        hash: '#settings/games/system/n64',
        back: '#settings/games',
    },
    {
        name: 'a game from a system',
        via: ['Supported games', 'Nintendo 64', 'Ocarina of Time'],
        hash: '#settings/games/oot',
        back: '#settings/games',
    },
    {
        name: "Permissions' list",
        via: ['Permissions'],
        hash: '#settings/permissions',
        back: '#settings',
        slow: true,
    },
    {
        name: "a game's permissions",
        via: ['Permissions', 'Ocarina of Time'],
        hash: '#settings/permissions/oot',
        back: '#settings/permissions',
        slow: true,
    },
    {
        name: 'a plugin',
        via: ['Plugins', 'Nintendo 64'],
        hash: '#settings/plugins/n64',
        back: '#settings/plugins',
    },
];

describe.each(['', '?steam'])('STEAMENTRY-18: pages inside pages, by key (%j)', search => {
    beforeEach(() => {
        window.history.replaceState(null, '', `/${search}`);
        window.location.hash = '';
    });
    it.each(WAYS)(
        '$name: a control of the page has the focus, and Escape goes back one level',
        async way => {
            permissionsAfter = way.slow ? 40 : 0;
            const r = open();
            key('ArrowDown');
            for (const text of way.via) {
                await enter(link(r, text));
                if (way.slow) await settle(80);
            }
            expect(window.location.hash).toBe(way.hash);
            focusIsAControlOfThePage(r);
            key('Escape');
            await settle(30);
            expect(window.location.hash).toBe(way.back);
        },
    );
});

describe('STEAMENTRY-18: a page reached before its list has loaded (#1100)', () => {
    it.each(['', '?steam'])(
        "a game's permissions opened by its address (%j) takes the focus on a control once the list is drawn",
        async search => {
            window.history.replaceState(null, '', `/${search}`);
            window.location.hash = '#settings/permissions/oot';
            permissionsAfter = 60;
            if (search === '') key('ArrowDown');
            const r = open();
            await settle(10);
            await settle(120);
            const at = document.activeElement;
            expect(pageControlsOf(page(r))).toContain(at);
            expect(r.container.querySelector('.settings-card-body')?.contains(at)).toBe(true);
        },
    );
});
