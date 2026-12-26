import { StrictMode, useState } from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsPopup } from '../panels/SettingsPopup.js';
import { useSettingsPlace } from './useSettingsPlace.js';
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

function Shell() {
    shell = useShellState();
    return shell.showGlobalSettings ? <Settings /> : <p>map</p>;
}

const key = (k: string) =>
    act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    });
const hashTo = (hash: string) =>
    act(() => {
        window.location.hash = hash;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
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

    it('SETTINGS-158: a pairing link while Settings is open leaves Settings as it is and is not taken off', () => {
        render(<Shell />);
        act(() => shell.openSettings('about'));
        hashTo('#pair=abc');
        expect(shell.showGlobalSettings).toBe(true);
        expect(window.location.hash).toBe('#pair=abc');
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
