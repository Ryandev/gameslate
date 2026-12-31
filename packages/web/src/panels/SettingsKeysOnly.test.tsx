import { act, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_PAGES } from '../settings/settings-route.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { NoGameBanner } from '../banners/NoGameBanner.js';
import { SettingsPage } from './SettingsPage.js';
import { SettingsPopup } from './SettingsPopup.js';
import { useSettingsInput } from './useSettingsInput.js';

/* STEAMENTRY-03: Steam Input's virtual pad is never listed by the browser, so the arrow keys, Enter
 * and Escape do everything alone. No pad is listed here: every page and every kind of pop-up is
 * walked by keys only. */

const press = (name: string) => {
    const ev = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    act(() => void (document.activeElement ?? document.body).dispatchEvent(ev));
    return ev;
};
const reachable = (root: Element) =>
    [
        ...root.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled])',
        ),
    ]
        .filter(el => el.closest('[hidden], [inert], [aria-hidden="true"]') === null)
        .filter(el => el.closest('details:not([open])') === null);

/** Down the arrows from the first control to where they stop: every control the focus touched. */
function walk(root: Element): Set<Element> {
    const seen = new Set<Element>();
    const first = reachable(root)[0];
    first?.focus();
    for (let i = 0; i < 400 && document.activeElement && !seen.has(document.activeElement); i++) {
        seen.add(document.activeElement);
        press('ArrowDown');
    }
    return seen;
}

/** Settings' page as far as input goes: the same hook, a pop-up on it. */
function Over(props: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useSettingsInput(ref, { place: 'about', later: [], go: () => {} });
    return <div ref={ref}>{props.children}</div>;
}

beforeEach(() => {
    window.location.hash = '';
    Reflect.deleteProperty(navigator, 'getGamepads');
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

describe('Settings by keys alone, with no pad listed (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: no pad is listed in this run', () => {
        expect(typeof navigator.getGamepads).not.toBe('function');
    });

    it.each(SETTINGS_PAGES)(
        'STEAMENTRY-03: the %s page: the arrows reach every control, Enter is left to the control, Escape goes back to the list',
        async place => {
            const r = render(<SettingsPage {...settingsProps()} />, { attached: true });
            window.location.hash = `#settings/${place}`;
            await act(async () => {
                window.dispatchEvent(new HashChangeEvent('hashchange'));
                await Promise.resolve();
            });
            expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
            const all = reachable(r.container);
            const seen = walk(r.container);
            expect(all.filter(el => !seen.has(el)).map(el => el.outerHTML.slice(0, 140))).toEqual(
                [],
            );
            /* a row of choices is the control that takes the Enter itself, and says so: the browser
             * must not press what gets the focus next with it (SETTINGS-838) */
            const isRow = document.activeElement?.matches('.choice-row input') === true;
            const enter = press('Enter');
            expect(enter.defaultPrevented).toBe(isRow);
            /* a text field gives the focus up on the first Escape, the page goes back on the next */
            press('Escape');
            if (r.container.querySelector('.settings-page-title')) press('Escape');
            expect(r.container.querySelector('.settings-page-title')).toBeNull();
        },
    );

    it('STEAMENTRY-03: the bar’s "Settings → Plugins" button is reached by the arrows from the page and back, and Enter is left to the button', () => {
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        const bar = (
            <div data-banners>
                <NoGameBanner
                    stream="not-streaming"
                    connStatus="live"
                    gameUnread={false}
                    pageStale={false}
                    lastPlayed={null}
                    noPlugins="add"
                    onOpenPlugins={() => {}}
                />
            </div>
        );
        const Both = () => (
            <>
                {bar}
                <SettingsPage {...settingsProps()} />
            </>
        );
        act(() => root.render(<Both />));
        const link = host.querySelector<HTMLElement>('.no-game button');
        expect(link?.textContent).toBe('Settings → Plugins');
        const first = host.querySelector<HTMLElement>(
            '.settings-own a[href], .settings-own button',
        );
        first?.focus();
        press('ArrowUp');
        expect(document.activeElement).toBe(link);
        expect(press('Enter').defaultPrevented).toBe(false);
        press('ArrowDown');
        expect(document.activeElement).toBe(first);
        act(() => root.unmount());
    });

    it.each([
        ['danger', 'Cancel'],
        ['next', 'Cancel'],
        ['notice', 'Close'],
    ] as const)(
        'STEAMENTRY-03: a %s pop-up: the arrows reach every button, Enter is left to the button, Escape closes it',
        (kind, safe) => {
            const host = document.createElement('div');
            document.body.append(host);
            const root = createRoot(host);
            const onCancel = vi.fn();
            const popup =
                kind === 'notice' ? (
                    <SettingsPopup kind="notice" title="T" says="S" onCancel={onCancel} />
                ) : (
                    <SettingsPopup
                        kind={kind}
                        title="T"
                        goes="G"
                        stays="S"
                        confirm="Do it"
                        onConfirm={() => {}}
                        onCancel={onCancel}
                    />
                );
            act(() => root.render(<Over>{popup}</Over>));
            expect(document.activeElement?.textContent).toBe(safe);
            const dialog = host.ownerDocument.querySelector('[role="dialog"]');
            if (!dialog) throw new Error('no popup');
            expect(walk(dialog).size).toBe(reachable(dialog).length);
            expect(press('Enter').defaultPrevented).toBe(false);
            press('Escape');
            expect(onCancel).toHaveBeenCalled();
            act(() => root.unmount());
        },
    );
});
