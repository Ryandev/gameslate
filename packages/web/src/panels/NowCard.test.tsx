import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_GRACE_MS } from '../banners/NoGameBanner.js';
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
    vi.useRealTimers();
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

    it('SETTINGS-896: "How to set up a game" opens Help, in the app', () => {
        const r = render(page());
        r.click(r.button('How to set up a game'));
        expect(window.location.hash).toBe('#settings/help');
        expect(r.container.querySelector('.settings-page-title')?.textContent).toBe('Help');
    });

    it('SETTINGS-167: with a game it names it, the devices under it and the one button', () => {
        const r = render(page({ isGameRunning: true, gameId: 'doom', gameTitle: 'Doom' }));
        expect(card(r)?.textContent).toBe('Playing Doom3 devices connectedAdd a phone or tablet');
        expect(card(r)?.querySelector('.settings-head-dot')).not.toBeNull();
    });

    it('SETTINGS-900: with no plugin its button opens Plugins', () => {
        const none = pluginsApi({ plugins: [], hidden: [] });
        const r = render(page({ plugins: none }));
        expect(line(r)).toBe('No game plugins');
        expect(r.button('How to set up a game')).toBeUndefined();
        r.click(r.button('Open Plugins'));
        expect(window.location.hash).toBe('#settings/plugins');
    });

    it('SETTINGS-897: what the shell knows of the game reaches the card', () => {
        const live = {
            stream: 'not-streaming',
            pageIsStale: false,
            unsupportedGame: null as string | null,
            readingStopped: null as object | null,
            consent: null,
        };
        const told = (over: Partial<Record<keyof typeof live, unknown>>) => {
            const m = {
                live: { ...live, ...over },
                shell: { problemFocus: null, pluginFocus: null, setSettingsFront: vi.fn() },
            } as unknown as AppModel;
            return line(render(page(shellSettingsProps(m))));
        };
        expect(told({})).toBe('No game running');
        expect(told({ stream: 'unknown' })).toBe('Connecting…');
        expect(told({ pageIsStale: true })).toBe('Can’t read your PC');
        const unread = 'A game is running, but Mabel isn’t reading it';
        expect(told({ unsupportedGame: 'Not read: Doom is blocked in Settings.' })).toBe(unread);
        expect(told({ readingStopped: {} })).toBe(unread);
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

    it('SETTINGS-899: tells the shell when the front page is on screen, when a page under it is, and when Settings goes', () => {
        const onFront = vi.fn();
        const r = render(page({ onFront }));
        expect(onFront).toHaveBeenLastCalledWith(true);
        r.click(r.button('How to set up a game'));
        expect(onFront).toHaveBeenLastCalledWith(false);
        onFront.mockClear();
        const again = render(page({ onFront }));
        again.unmount();
        expect(onFront).toHaveBeenLastCalledWith(false);
    });

    it('SETTINGS-898: a dropped link leaves the card for 5 seconds, then says the PC can’t be reached and no number of devices', () => {
        vi.useFakeTimers();
        const r = render(page());
        const before = card(r)?.textContent;
        r.rerender(page({ connStatus: 'offline' }));
        act(() => void vi.advanceTimersByTime(LINK_GRACE_MS / 2));
        r.rerender(page({ connStatus: 'connecting' }));
        act(() => void vi.advanceTimersByTime(LINK_GRACE_MS / 2 - 1));
        expect(card(r)?.textContent).toBe(before);
        r.rerender(page({ connStatus: 'offline' }));
        act(() => void vi.advanceTimersByTime(1));
        expect(card(r)?.textContent).toBe('Can’t reach your PCTrying again…Add a phone or tablet');
        r.rerender(page());
        expect(card(r)?.textContent).toBe(before);
    });
});
