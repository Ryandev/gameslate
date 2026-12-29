import { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageControlsOf, useArrowFocus } from '../gamepad/arrowFocus.js';
import { KEEP_MS, useKeptFocus } from '../gamepad/keptFocus.js';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage } from './SettingsPage.js';

/* STEAMENTRY-18 to 20 (#1088): Settings by a key or a controller alone, on every page, in an ordinary
 * browser and in the Steam entry alike: the first control has the focus, each control is reached by
 * the arrows, a toast never has the first focus, and a pressed switch keeps it. jsdom has no layout,
 * so the arrows follow the page's order here; tools/ui-check-steam-settings.mjs holds the real layout. */

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
const wait = (ms: number) =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });
const press = (key: string, to: Element = document.activeElement ?? document.body) =>
    act(() => {
        to.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
const touch = () => window.dispatchEvent(new Event('pointerdown'));

function mount(node: React.ReactNode): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(node));
    roots.push(root);
    hosts.push(host);
    return host;
}

beforeEach(() => {
    window.history.replaceState(null, '', '/');
    window.location.hash = '';
    delete document.documentElement.dataset.input;
    /* no key from an earlier test: a touch */
    touch();
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
});
afterEach(() => {
    for (const r of roots.splice(0)) act(() => r.unmount());
    for (const h of hosts.splice(0)) h.remove();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const pageIds = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLElement>('[data-page]')].map(r => r.dataset.page ?? '');

describe.each([
    ['an ordinary browser', ''],
    ['the Steam entry', '?steam'],
])('STEAMENTRY-18: every Settings page opened by a key, in %s', (_, search) => {
    it('has its first control in focus once it has loaded, and every control is reached by the arrows', async () => {
        window.history.replaceState(null, '', `/${search}`);
        const host = mount(<SettingsPage {...settingsProps()} />);
        const ids = pageIds(host);
        expect(ids.length).toBeGreaterThan(8);
        for (const id of ids) {
            window.location.hash = '';
            await wait(0);
            press('ArrowDown', document.body);
            const row = host.querySelector<HTMLElement>(`[data-page="${id}"]`);
            row?.focus();
            press('Enter', row ?? document.body);
            act(() => row?.click());
            await wait(30);
            const card = host.querySelector('.settings-card-body');
            expect(card, id).not.toBeNull();
            const own = pageControlsOf(card);
            const crumbs = pageControlsOf(host.querySelector('.settings-crumbs'));
            const at = document.activeElement;
            /* never nothing: the body's first control, or the way back when it has none */
            expect(at, `${id}: something is in focus`).not.toBe(document.body);
            const want = own[0] ?? crumbs[0];
            /* a group of choices takes the focus on the one chosen, as a browser's Tab does */
            const sameGroup =
                at instanceof HTMLInputElement &&
                want instanceof HTMLInputElement &&
                at.type === 'radio' &&
                at.name === want.name;
            expect(sameGroup || at === want, id).toBe(true);
            /* each control of the page is reached by the arrows from there, and they end */
            const seen = new Set<Element>([at as Element]);
            for (const key of ['ArrowDown', 'ArrowUp']) {
                (at as HTMLElement).focus();
                for (let i = 0; i < 400; i++) {
                    const before = document.activeElement;
                    press(key);
                    if (document.activeElement === before) break;
                    seen.add(document.activeElement as Element);
                }
            }
            for (const c of own) expect(seen.has(c), `${id}: ${c.textContent}`).toBe(true);
        }
    });
});

describe('STEAMENTRY-19: the first focus is the first item of the list, never a toast', () => {
    const toast = (host: HTMLElement) => {
        const bar = document.createElement('div');
        bar.setAttribute('data-banners', '');
        bar.innerHTML = '<div class="maps-build-toast"><a href="#plugins">Open plugin</a></div>';
        host.before(bar);
        return bar;
    };

    it('a toast there when Settings opens does not take the focus: the first item of the list does', async () => {
        window.history.replaceState(null, '', '/?steam');
        const holder = document.createElement('div');
        document.body.append(holder);
        hosts.push(holder);
        const bar = toast(holder);
        const r = createRoot(holder);
        act(() => r.render(<SettingsPage {...settingsProps()} />));
        roots.push(r);
        await wait(10);
        const first = pageControlsOf(holder.querySelector('.settings-own'))[0];
        expect(first).toBeDefined();
        expect(document.activeElement).toBe(first);
        /* moving up from the first item reaches the toast */
        press('ArrowUp');
        expect(document.activeElement).toBe(bar.querySelector('a'));
        bar.remove();
    });

    it('a key with nothing in focus goes to the first item of the page, not to the toast above it', async () => {
        const holder = document.createElement('div');
        document.body.append(holder);
        hosts.push(holder);
        const bar = toast(holder);
        const r = createRoot(holder);
        act(() => r.render(<SettingsPage {...settingsProps()} />));
        roots.push(r);
        await wait(10);
        expect(document.activeElement).toBe(document.body);
        press('ArrowDown', document.body);
        expect(document.activeElement).toBe(
            pageControlsOf(holder.querySelector('.settings-own'))[0],
        );
        bar.remove();
    });

    it('a toast that arrives later never takes the focus', async () => {
        window.history.replaceState(null, '', '/?steam');
        const holder = document.createElement('div');
        document.body.append(holder);
        hosts.push(holder);
        const r = createRoot(holder);
        act(() => r.render(<SettingsPage {...settingsProps()} />));
        roots.push(r);
        await wait(10);
        const at = document.activeElement;
        const bar = toast(holder);
        await wait(20);
        expect(document.activeElement).toBe(at);
        bar.remove();
    });
});

describe('STEAMENTRY-20: a pressed switch keeps the focus when the page redraws from the PC’s answer', () => {
    /* a page like the permissions: the switch is disabled while the PC answers, then every row is
     * drawn again (new elements) from the answer, as the page does */
    function Switches(props: { redraw: 'remount' | 'disable' }) {
        const page = useRef<HTMLDivElement>(null);
        const [answer, setAnswer] = useState({ n: 0, on: [false, false, false] });
        const [busy, setBusy] = useState(false);
        useArrowFocus(page);
        useKeptFocus(page);
        /* a browser drops the focus from a button that has just been disabled; jsdom does not */
        useEffect(() => {
            const at = document.activeElement;
            if (busy && at instanceof HTMLButtonElement && at.disabled) {
                /* jsdom's blur() does nothing on a disabled button: enable it for the instant */
                at.disabled = false;
                at.blur();
                at.disabled = true;
            }
        }, [busy]);
        const flip = (i: number) => {
            setBusy(true);
            setTimeout(() => {
                setAnswer(a => ({ n: a.n + 1, on: a.on.map((v, j) => (j === i ? !v : v)) }));
                setBusy(false);
            }, 5);
        };
        return (
            <div ref={page}>
                <button type="button">Top</button>
                <ul key={props.redraw === 'remount' ? answer.n : 0}>
                    {answer.on.map((on, i) => (
                        <li key={i}>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={on}
                                aria-label="Allow"
                                disabled={props.redraw === 'disable' && busy}
                                onClick={() => flip(i)}
                            >
                                {on ? 'On' : 'Off'}
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        );
    }
    const third = (host: HTMLElement): HTMLElement =>
        host.querySelectorAll<HTMLElement>('[role="switch"]')[2] as HTMLElement;

    it.each(['remount', 'disable'] as const)(
        'by a key: the third switch is still in focus after the answer (%s)',
        async redraw => {
            const host = mount(<Switches redraw={redraw} />);
            press('ArrowDown', document.body);
            const sw = third(host);
            sw.focus();
            press('Enter', sw);
            act(() => sw.click());
            await wait(40);
            expect(document.activeElement).toBe(third(host));
            expect(third(host).getAttribute('aria-checked')).toBe('true');
            /* and the next arrow moves from there, not from the top */
            press('ArrowUp');
            expect(document.activeElement).toBe(host.querySelectorAll('[role="switch"]')[1]);
        },
    );

    it('a text field the player pressed Enter in and then left is not given back', async () => {
        function Field() {
            const page = useRef<HTMLDivElement>(null);
            const [n, setN] = useState(0);
            useKeptFocus(page);
            return (
                <div ref={page}>
                    <input type="text" aria-label="Name" />
                    <button type="button" onClick={() => setN(n + 1)}>
                        Other {n}
                    </button>
                </div>
            );
        }
        const host = mount(<Field />);
        press('ArrowDown', document.body);
        const field = host.querySelector('input') as HTMLInputElement;
        field.focus();
        press('Enter', field);
        field.blur();
        act(() => host.firstElementChild?.append(document.createElement('i')));
        await wait(20);
        expect(document.activeElement).toBe(document.body);
    });

    it('by a finger: the focus is not forced back', async () => {
        const host = mount(<Switches redraw="remount" />);
        touch();
        const sw = third(host);
        act(() => sw.click());
        await wait(40);
        expect(document.activeElement).toBe(document.body);
    });

    it('a press that was long ago, or a page that was left, is not kept', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const host = mount(<Switches redraw="remount" />);
        press('ArrowDown', document.body);
        const sw = third(host);
        sw.focus();
        press('Enter', sw);
        act(() => sw.click());
        /* the PC takes longer than the focus is kept for */
        vi.setSystemTime(Date.now() + KEEP_MS + 1000);
        await wait(40);
        vi.useRealTimers();
        expect(document.activeElement).toBe(document.body);
    });
});

describe('STEAMENTRY-20: two switches of the same words (#1100)', () => {
    /* two folders both shown as "Games": the one pressed is disabled while it saves, and the focus,
     * dropped as a browser does, goes back to it, not to its twin */
    function Twins() {
        const page = useRef<HTMLDivElement>(null);
        const [busy, setBusy] = useState(false);
        const [on, setOn] = useState(false);
        useArrowFocus(page);
        useKeptFocus(page);
        useEffect(() => {
            const at = document.activeElement;
            if (busy && at instanceof HTMLButtonElement && at.disabled) {
                at.disabled = false;
                at.blur();
                at.disabled = true;
            }
        }, [busy]);
        return (
            <div ref={page}>
                {[0, 1].map(i => (
                    <button
                        key={i}
                        type="button"
                        role="switch"
                        aria-checked={i === 0 && on}
                        aria-label="Games"
                        disabled={i === 0 && busy}
                        onClick={() => {
                            setBusy(true);
                            setTimeout(() => {
                                setOn(true);
                                setBusy(false);
                            }, 5);
                        }}
                    >
                        Games
                    </button>
                ))}
            </div>
        );
    }
    it('the pressed switch gets the focus back, not the twin of the same words', async () => {
        const host = mount(<Twins />);
        press('ArrowDown', document.body);
        const first = host.querySelectorAll<HTMLElement>('[role="switch"]')[0] as HTMLElement;
        first.focus();
        press('Enter', first);
        act(() => first.click());
        await wait(40);
        expect(document.activeElement).toBe(first);
    });
});

describe('STEAMENTRY-20: Settings itself keeps the focus on a switch it draws again', () => {
    it('the Keep the screen awake switch, pressed by Enter and then replaced by a redraw, is in focus again', async () => {
        const host = mount(<SettingsPage {...settingsProps()} />);
        await wait(10);
        const find = () =>
            [...host.querySelectorAll<HTMLElement>('[role="switch"]')].find(s =>
                (s.textContent ?? '').includes('Keep the screen awake'),
            );
        const sw = find();
        expect(sw).toBeDefined();
        sw?.focus();
        press('Enter', sw);
        act(() => sw?.click());
        /* the page draws it again: a new element in the old one's place */
        act(() => sw?.replaceWith(sw.cloneNode(true)));
        await wait(20);
        expect(document.activeElement).toBe(find());
        expect(document.activeElement).not.toBe(sw);
    });
});

describe('STEAMENTRY-19: the button that opened Settings does not keep the focus', () => {
    it.each(['', '?steam'])(
        'with the cog still in focus when the list is drawn (%j), the first item of the list takes it',
        async search => {
            window.history.replaceState(null, '', `/${search}`);
            const cog = document.createElement('button');
            cog.setAttribute('data-panel-tab', 'settings');
            document.body.append(cog);
            cog.focus();
            press('Enter', cog);
            const host = mount(<SettingsPage {...settingsProps()} />);
            await wait(10);
            const first = pageControlsOf(host.querySelector('.settings-own'))[0];
            expect(first).toBeDefined();
            expect(document.activeElement).toBe(first);
            cog.remove();
        },
    );
});
