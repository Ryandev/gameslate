import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { pluginsApi } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage, shellSettingsProps, type SettingsPageProps } from './SettingsPage.js';

const withPlugin = { plugins: pluginsApi() };
const page = (over: Partial<SettingsPageProps> = {}) => (
    <SettingsPage {...settingsProps({ connectedClients: 3, ...withPlugin, ...over })} />
);
const card = (r: ReturnType<typeof render>) => r.container.querySelector('.settings-head');
/* the browser says the address changed a moment later */
const arrived = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
const line = (r: ReturnType<typeof render>) =>
    card(r)?.querySelector('.settings-head-line')?.textContent;

beforeEach(() => {
    window.location.hash = '#settings';
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
});
afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
});

describe('the card at the top of Settings', () => {
    it('SETTINGS-896: with no game: the words, the two buttons and the devices, in that order', () => {
        const r = render(page());
        expect(card(r)?.textContent).toBe(
            'No game running' +
                'Start a game and it’ll appear here.' +
                'How to set up a game' +
                'Add a phone or tablet' +
                '3 devices connected',
        );
        expect(card(r)?.querySelector('[role="status"]')?.textContent).toContain('No game running');
        expect(card(r)?.querySelector('.settings-head-dot')).toBeNull();
        expect(card(r)?.querySelector('a')).toBeNull();
    });

    it('SETTINGS-914: on a Linux PC the card says to start the game through Mabel, once the PC has said what it is', async () => {
        const answers = (pcOs: string) =>
            vi.stubGlobal(
                'fetch',
                vi.fn((url: string) =>
                    Promise.resolve(
                        url === '/api/network'
                            ? new Response(
                                  JSON.stringify({
                                      lan: false,
                                      fixed: false,
                                      link: null,
                                      pcOs,
                                      here: true,
                                      problem: null,
                                  }),
                              )
                            : new Response('{}', { status: 404 }),
                    ),
                ),
            );
        const sub = (drawn: ReturnType<typeof render>) =>
            drawn.container.querySelector('.settings-head-sub')?.textContent;
        answers('other');
        const linux = render(page());
        expect(sub(linux)).toBe('Start a game and it’ll appear here.');
        await act(() => Promise.resolve());
        await vi.waitFor(() =>
            expect(sub(linux)).toBe(
                'On Linux, start your game through Mabel and it’ll appear here.',
            ),
        );
        answers('windows');
        const windows = render(page());
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(sub(windows)).toBe('Start a game and it’ll appear here.');
    });

    it('SETTINGS-896, SETTINGS-901: "How to set up a game" opens Help, in the app, with the steps on the page', async () => {
        const r = render(page());
        r.click(r.button('How to set up a game'));
        await arrived();
        expect(window.location.hash).toBe('#settings/help/set-up');
        expect(r.container.querySelector('[aria-expanded="true"]')?.textContent).toBe(
            'How do I set up Mabel with my game?',
        );
        expect(r.container.querySelector('[data-launch-line]')?.textContent).toContain(
            'mabel run -- %command%',
        );
        /* one step back is the card again */
        act(() => window.history.back());
        await vi.waitFor(() => expect(line(r)).toBe('No game running'));
    });

    it('SETTINGS-897, SETTINGS-901: with a game that isn’t read, "What to try" opens Help at a game that doesn’t show up', async () => {
        const now = {
            stream: 'not-streaming' as const,
            live: true,
            pageStale: false,
            unreadNotice: null,
            readingStopped: false,
            gameSilent: true,
            consent: null,
            devices: 3,
        };
        const r = render(page({ now }));
        expect(line(r)).toBe('A game is running, but Mabel isn’t reading it');
        r.click(r.button('What to try'));
        await arrived();
        expect(window.location.hash).toBe('#settings/help/no-show');
        expect(r.container.querySelector('[aria-expanded="true"]')?.textContent).toBe(
            'My game doesn’t show up',
        );
        expect(r.container.querySelector('.unpaired-answer')?.textContent).toContain('games list');
    });

    it('SETTINGS-167: with a game it names it, the devices under it and the one button', () => {
        const r = render(page({ isGameRunning: true, gameId: 'doom', gameTitle: 'Doom' }));
        expect(card(r)?.textContent).toBe('Playing Doom3 devices connectedAdd a phone or tablet');
        expect(card(r)?.querySelector('.settings-head-dot')).not.toBeNull();
    });

    it('SETTINGS-900: with no plugin its button opens Plugins', async () => {
        const none = pluginsApi({ plugins: [], hidden: [] });
        const r = render(page({ plugins: none }));
        expect(line(r)).toBe('No game plugins');
        expect(r.button('How to set up a game')).toBeUndefined();
        r.click(r.button('Open Plugins'));
        await arrived();
        expect(r.container.querySelector('.settings-page-title')?.textContent).toBe('Plugins');
        expect(window.location.hash).toBe('#settings/plugins');
    });

    it('SETTINGS-900: until the plugins are known it claims nothing, and says so when they couldn’t be read', () => {
        const asking = pluginsApi({}, { data: null });
        const r = render(page({ plugins: asking }));
        expect(line(r)).toBe('Checking for a game…');
        r.rerender(page({ plugins: { ...asking, error: 'HTTP 500' } }));
        expect(line(r)).toBe('Can’t tell if a game is running');
        /* a read lost with the link: the link's own words are to come */
        const down = { plugins: { ...asking, error: 'Failed to fetch' } };
        const now = {
            stream: 'not-streaming' as const,
            live: true,
            pageStale: false,
            unreadNotice: null,
            readingStopped: false,
            gameSilent: false,
            consent: null,
            devices: 3,
        };
        r.rerender(page({ ...down, now, connStatus: 'offline' }));
        expect(line(r)).toBe('Checking for a game…');
    });

    it('SETTINGS-899: what it tells reaches the shell', () => {
        const setSettingsFront = vi.fn();
        const m = {
            live: { stream: 'not-streaming', readingStopped: null },
            shell: { setSettingsFront },
        } as unknown as AppModel;
        shellSettingsProps(m).onFront?.(true);
        expect(setSettingsFront).toHaveBeenCalledWith(true);
    });

    it('SETTINGS-899: tells the shell when the front page is on screen, when a page under it is, and when Settings goes', async () => {
        const onFront = vi.fn();
        const r = render(page({ onFront }));
        expect(onFront).toHaveBeenLastCalledWith(true);
        r.click(r.button('How to set up a game'));
        await arrived();
        expect(onFront).toHaveBeenLastCalledWith(false);
        onFront.mockClear();
        const again = render(page({ onFront }));
        again.unmount();
        expect(onFront).toHaveBeenLastCalledWith(false);
    });
});
