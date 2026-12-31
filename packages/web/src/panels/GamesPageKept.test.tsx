import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import { pairingApi } from '../testing/pairing.js';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { SettingsPage } from './SettingsPage.js';

/* Back through Permissions keeps the Games list's place (SETTINGS-682, #889) */

const listing = {
    problem: null,
    games: ['mk', 'sf', 'ys'].map(gameId => ({
        gameId,
        title: gameId,
        plugin: { id: 'n64', name: 'Nintendo 64' },
        status: 'allowed',
        problem: null,
        filesAgain: false,
        switches: {
            read: { on: true, usable: true },
            live: { on: true, usable: true },
            folders: [],
        },
    })),
};

const base = pluginView().games[0];
if (base === undefined) throw new Error('the fixture has a game');
const api = pluginsApi({
    plugins: [
        pluginView({
            id: 'n64',
            name: 'Nintendo 64',
            games: [
                { ...base, id: 'mk', title: 'Mario Kart' },
                { ...base, id: 'sf', title: 'Star Fox' },
                { ...base, id: 'ys', title: 'Yoshi’s Story' },
            ],
        }),
    ],
});

const mount = () =>
    render(
        <SettingsPage
            titleStrip={null}
            connStatus="live"
            isGameRunning={false}
            gameId="mk"
            gameTitle="Mario Kart"
            connectedClients={1}
            stayAwakeOn={false}
            stayAwakeHeld={false}
            onToggleStayAwake={() => undefined}
            llmSettings={settingsForKind('anthropic', 'pc.local')}
            onChangeLlmSettings={() => undefined}
            aiUsage={emptyUsage(new Date())}
            onReplyUsage={() => undefined}
            onStartChat={() => undefined}
            chatTabHidden={false}
            tabs={{
                offered: ['map'],
                rules: { hidden: [], aiSetUp: true },
                onToggle: () => undefined,
            }}
            chatOptions={{ hintTier: 1, drawMapTrails: false }}
            onChangeChatOptions={() => undefined}
            plugins={api}
            pairing={pairingApi()}
            spoilers={{
                gameTitle: 'Mario Kart',
                level: 'left',
                revealed: 0,
                onLevel: () => undefined,
                onHideRevealed: () => undefined,
            }}
        />,
    );

const tick = () => act(async () => void (await new Promise(done => setTimeout(done, 0))));
const back = () =>
    act(async () => {
        window.history.back();
        await new Promise(done => setTimeout(done, 20));
    });
const rowOf = (r: ReturnType<typeof render>, name: string) =>
    [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
        a.textContent?.includes(name),
    );

const typeInto = (r: ReturnType<typeof render>, text: string) => {
    const input = r.container.querySelector('input');
    if (input === null) throw new Error('no search field');
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            input,
            text,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
};
const goTo = (hash: string) =>
    act(async () => {
        window.location.hash = hash;
        await new Promise(done => setTimeout(done, 20));
    });

describe('SETTINGS-682: Back from a game through its Permissions page', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        window.location.hash = '';
    });

    const stubPc = () =>
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    new Response(
                        url.startsWith('/api/permissions') ? JSON.stringify(listing) : '{}',
                    ),
                ),
            ),
        );

    it('SETTINGS-682: reaching Games from a game’s Permissions page by a link is a new visit', async () => {
        stubPc();
        window.location.hash = '#settings/games';
        const r = mount();
        document.body.append(r.container);
        typeInto(r, 'yoshi');
        r.click(rowOf(r, 'Yoshi'));
        await tick();
        r.click(rowOf(r, 'Permissions'));
        await goTo('#settings/permissions/ys');
        expect(window.location.hash).toBe('#settings/permissions/ys');
        expect(r.container.querySelector('input')).toBeNull();
        await goTo('#settings/games');
        expect(r.container.querySelector('input')?.value).toBe('');
        r.container.remove();
        r.unmount();
    });

    it('SETTINGS-682: the place is let go on a page that is neither Games nor Permissions', async () => {
        stubPc();
        window.location.hash = '#settings/games';
        const r = mount();
        document.body.append(r.container);
        typeInto(r, 'zz');
        await goTo('#settings/spoilers');
        await goTo('#settings/games');
        expect(r.container.querySelector('input')?.value).toBe('');
        r.container.remove();
        r.unmount();
    });

    it('SETTINGS-682: Games, Permissions, another page, Games: a new visit', async () => {
        stubPc();
        window.location.hash = '#settings/games';
        const r = mount();
        document.body.append(r.container);
        typeInto(r, 'zz');
        await goTo('#settings/permissions');
        await goTo('#settings/spoilers');
        await goTo('#settings/games');
        expect(r.container.querySelector('input')?.value).toBe('');
        r.container.remove();
        r.unmount();
    });

    it('SETTINGS-682: two Backs through Permissions, on a scroller that clamps as a browser does, return to the place', async () => {
        stubPc();
        window.location.hash = '#settings/games';
        const r = mount();
        document.body.append(r.container);
        typeInto(r, 'nintendo');
        const scroller = r.container.querySelector<HTMLElement>('.settings-page');
        if (scroller === null) throw new Error('no settings page');
        /* a real scroller holds no more than its content allows: the list is tall, the rest short */
        let top = 0;
        const room = () => (r.container.querySelector('input') === null ? 0 : 400);
        Object.defineProperty(scroller, 'scrollTop', {
            get: () => Math.min(top, room()),
            set: (value: number) => {
                top = Math.max(0, Math.min(value, room()));
            },
        });
        scroller.scrollTop = 400;
        r.click(rowOf(r, 'Yoshi'));
        await tick();
        r.click(rowOf(r, 'Permissions'));
        await tick();
        expect(window.location.hash).toBe('#settings/permissions/ys');
        await back();
        await tick();
        await back();
        await tick();
        expect(window.location.hash).toBe('#settings/games');
        expect(r.container.querySelector('input')?.value).toBe('nintendo');
        expect(scroller.scrollTop).toBe(400);
        expect(document.activeElement).toBe(rowOf(r, 'Yoshi'));
        r.container.remove();
        r.unmount();
    });

    it('SETTINGS-682: returns to the list as it was left: what was typed, the scroll and the opened row', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    new Response(
                        url.startsWith('/api/permissions') ? JSON.stringify(listing) : '{}',
                    ),
                ),
            ),
        );
        window.location.hash = '#settings/games';
        const r = mount();
        document.body.append(r.container);
        const input = r.container.querySelector('input');
        if (input === null) throw new Error('no search field');
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                input,
                'nintendo',
            );
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        const scroller = r.container.querySelector<HTMLElement>('.settings-page');
        if (scroller === null) throw new Error('no settings page');
        scroller.scrollTop = 300;
        r.click(rowOf(r, 'Yoshi'));
        await tick();
        r.click(rowOf(r, 'Permissions'));
        await tick();
        expect(window.location.hash).toBe('#settings/permissions/ys');
        await back();
        await tick();
        expect(window.location.hash).toBe('#settings/games/ys');
        await back();
        await tick();
        expect(window.location.hash).toBe('#settings/games');
        expect(r.container.querySelector('input')?.value).toBe('nintendo');
        expect(scroller.scrollTop).toBe(300);
        expect(document.activeElement).toBe(rowOf(r, 'Yoshi'));
        r.container.remove();
        r.unmount();
    });
});
