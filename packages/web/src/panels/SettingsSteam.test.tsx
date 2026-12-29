import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage } from './SettingsPage.js';

/* STEAMENTRY-03: Settings opened by the Steam entry (`?steam`) stays where nothing else works by
 * pad, starts with the focus and the ring on its first button, and a page left by B shows its row */

const at = (search: string) => window.history.replaceState(null, '', `/${search}`);
const held = { b: false };
const shell = vi.fn();
const seen = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && !ev.defaultPrevented) shell();
};
const wait = (ms: number) =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });
const roots: Array<() => void> = [];
/* mounted in the document, so the focus the page takes on opening can be read */
const shown = () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<SettingsPage {...settingsProps()} />));
    roots.push(() => act(() => root.unmount()));
    return host;
};
const escape = () =>
    act(() => {
        (document.activeElement ?? document.body).dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
    });

beforeEach(() => {
    held.b = false;
    shell.mockClear();
    window.location.hash = '';
    window.addEventListener('keydown', seen);
    Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => [
            {
                buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 1 && held.b })),
                axes: [0, 0],
            },
        ],
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
});
afterEach(() => {
    while (roots.length > 0) roots.pop()?.();
    window.removeEventListener('keydown', seen);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    at('');
    document.body.replaceChildren();
    document.documentElement.removeAttribute('data-input');
    Reflect.deleteProperty(navigator, 'getGamepads');
});

describe('the front page by the Steam entry (STEAMENTRY-03)', () => {
    it.each([
        ['?steam', true],
        ['', false],
    ])('STEAMENTRY-03: Escape on the front page with %j is %s stopped here', (search, stops) => {
        at(search);
        shown();
        escape();
        expect(shell).toHaveBeenCalledTimes(stops ? 0 : 1);
    });

    it.each([
        ['?steam', true],
        ['', false],
    ])(
        'STEAMENTRY-03: a pad’s B on the front page with %j is %s stopped here',
        async (search, stops) => {
            at(search);
            shown();
            await wait(650);
            held.b = true;
            await wait(80);
            held.b = false;
            await wait(40);
            expect(shell).toHaveBeenCalledTimes(stops ? 0 : 1);
        },
    );

    it('STEAMENTRY-03: opened with ?steam the focus is on the first button and the ring shows at once; otherwise nothing has it', () => {
        at('?steam');
        const r = shown();
        const first = r.querySelector<HTMLElement>('a[href], button:not([disabled])');
        expect(document.activeElement).toBe(first);
        expect(document.documentElement.dataset.input).toBe('pad');
        while (roots.length > 0) roots.pop()?.();
        document.body.replaceChildren();
        document.documentElement.removeAttribute('data-input');
        at('');
        /* a touch, not a key: an earlier test's key press is not this one's */
        window.dispatchEvent(new Event('pointerdown'));
        shown();
        expect(document.activeElement).toBe(document.body);
        expect(document.documentElement.dataset.input).toBeUndefined();
    });
});

describe('going back to the list (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: B or Escape from a page puts the focus on its row and scrolls the row into view', async () => {
        const into = vi.fn();
        Element.prototype.scrollIntoView = into;
        const r = shown();
        const open = r.querySelector<HTMLElement>('[data-page="about"]');
        if (!open) throw new Error('no About row');
        act(() => open.click());
        await wait(20);
        expect(r.querySelector('.settings-page-title')).not.toBeNull();
        into.mockClear();
        escape();
        await wait(20);
        const row = r.querySelector('[data-page="about"]');
        expect(document.activeElement).toBe(row);
        expect(into).toHaveBeenCalledWith({ block: 'nearest' });
        expect(into.mock.contexts).toContain(row);
    });
});
