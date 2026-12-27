import { StrictMode, useState } from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPopup } from '../panels/SettingsPopup.js';
import { useSettingsPlace } from './useSettingsPlace.js';
import { usePairingLink } from './usePairingLink.js';
import { useShellState } from './useShellState.js';
import { render } from '../testing/render.js';

/*
 * The shell's and Settings' hold on the address bar (SETTINGS-158) and on Escape (SETTINGS-160):
 * a mounted shell state with the real popup and the real place hook, not either alone.
 */

let shell: ReturnType<typeof useShellState>;
let place: ReturnType<typeof useSettingsPlace>;

/** A Settings stand-in: the real place hook, and a popup the page can have open. */
function Settings() {
    place = useSettingsPlace(null);
    const [popup, setPopup] = useState(true);
    return popup ? (
        <SettingsPopup
            title="Delete the maps?"
            goes="The maps."
            stays="Your saves."
            confirm="Delete"
            kind="danger"
            onConfirm={() => setPopup(false)}
            onCancel={() => setPopup(false)}
        />
    ) : (
        <p>no popup</p>
    );
}

/* in useAppModel's order: the pairing link's listener is added before the shell's */
function Shell() {
    usePairingLink(() => undefined);
    shell = useShellState();
    return shell.showGlobalSettings ? <Settings /> : <p>map</p>;
}

const key = (k: string) =>
    act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    });
/** Back, Forward or a link: the address changes and the event says from where and to where. */
const hashTo = (hash: string) =>
    act(() => {
        const oldURL = window.location.href;
        window.history.replaceState(null, '', window.location.pathname + hash);
        window.dispatchEvent(
            new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }),
        );
    });

beforeEach(() => {
    window.history.replaceState(null, '', window.location.pathname);
});
afterEach(() => {
    document.documentElement.className = '';
    window.history.replaceState(null, '', window.location.pathname);
});

describe('Escape with a popup open', () => {
    it('SETTINGS-160: closes the popup and leaves Settings open; the next Escape leaves Settings', () => {
        const r = render(<Shell />);
        act(() => shell.openSettings());
        expect(r.container.querySelector('.settings-popup')).not.toBeNull();
        key('Escape');
        expect(r.container.querySelector('.settings-popup')).toBeNull();
        expect(shell.showGlobalSettings).toBe(true);
        key('Escape');
        expect(shell.showGlobalSettings).toBe(false);
    });
});

describe('Settings and the address bar', () => {
    it('SETTINGS-158: openSettings opens a page named from the closed list', () => {
        render(<Shell />);
        act(() => shell.openSettings('ai'));
        expect(shell.showGlobalSettings).toBe(true);
        expect(window.location.hash).toBe('#settings/ai');
        expect(place.place).toBe('ai');
    });

    it('SETTINGS-158: Back and Forward follow the address: a Settings address opens Settings at its page', () => {
        render(<Shell />);
        hashTo('#settings/about');
        expect(shell.showGlobalSettings).toBe(true);
        expect(place.place).toBe('about');
        hashTo('#settings');
        expect(place.place).toBeNull();
    });

    it('SETTINGS-158: an empty address, Back out of Settings, closes it', () => {
        render(<Shell />);
        act(() => shell.openSettings('about'));
        hashTo('');
        expect(shell.showGlobalSettings).toBe(false);
    });

    it('SETTINGS-158: a hash that is not Settings address, while Settings is open, leaves Settings as it is and is not taken off', () => {
        render(<Shell />);
        act(() => shell.openSettings('about'));
        hashTo('#other=abc');
        expect(shell.showGlobalSettings).toBe(true);
        expect(place.place).toBe('about');
        expect(window.location.hash).toBe('#other=abc');
    });

    it('SETTINGS-158: leaving Settings takes its address off this entry and adds or removes no step', () => {
        render(<Shell />);
        act(() => shell.openSettings('about'));
        const steps = window.history.length;
        act(() => shell.setShowGlobalSettings(false));
        expect(window.location.hash).toBe('');
        expect(window.history.length).toBe(steps);
    });

    it('SETTINGS-158: a page a link opened keeps its address under StrictMode, which mounts and unmounts it once first', () => {
        window.location.hash = '#settings/plugins';
        render(
            <StrictMode>
                <Shell />
            </StrictMode>,
        );
        expect(shell.showGlobalSettings).toBe(true);
        expect(place.place).toBe('plugins');
        expect(window.location.hash).toBe('#settings/plugins');
    });

    it('SETTINGS-158: a page that is not there is corrected in the address without a step', () => {
        render(<Shell />);
        act(() => shell.openSettings());
        const steps = window.history.length;
        act(() => place.go('updates'));
        const before = window.history.length;
        act(() => place.correct(null));
        expect(place.place).toBeNull();
        expect(window.location.hash).toBe('#settings');
        expect(window.history.length).toBe(before);
        expect(before).toBeGreaterThanOrEqual(steps);
    });
});

describe('a pairing link opened while Settings is showing', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('SETTINGS-158: the code is taken, and Settings stays open on its page', async () => {
        const sent: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                sent.push(`${url} ${typeof init?.body === 'string' ? init.body : ''}`);
                return Promise.resolve(new Response('{"error":"no"}', { status: 400 }));
            }),
        );
        render(<Shell />);
        await act(async () => {
            shell.openSettings('about');
            /* its own hashchange arrives first, as it does for a player */
            await new Promise(resolve => setTimeout(resolve, 20));
        });
        /* a real navigation: jsdom fires hashchange with the old and new address */
        await act(async () => {
            window.location.hash = '#pair=zz-code';
            await new Promise(resolve => setTimeout(resolve, 20));
        });
        expect(sent.some(s => s.includes('/api/pairing/pair') && s.includes('zz-code'))).toBe(true);
        expect(window.location.hash).toBe('');
        expect(shell.showGlobalSettings).toBe(true);
        expect(place.place).toBe('about');
    });
});
