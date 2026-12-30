import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pairingApi } from '../testing/pairing.js';
import { settingsProps } from '../testing/settingsProps.js';
import { render } from '../testing/render.js';
import { ReportSheet } from './ProblemReport.js';
import { SettingsPopup } from './SettingsPopup.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/* STEAMENTRY-03, 04: Settings by keyboard and by controller, through the page itself: the pad is a
 * fake `navigator.getGamepads` read on the real clock and the real animation frame (the rules on
 * made-up readings are gamepad/padRules.test.ts) */

/** The page, in the document so the focus can be in it. */
function shown(over: Partial<SettingsPageProps> = {}) {
    const r = render(<SettingsPage {...settingsProps(over)} />, { attached: true });
    return r;
}

/** Every control of the page, in the order the page has them */
const controls = (r: ReturnType<typeof render>) => [
    ...r.container.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'),
];
const key = (name: string, to: EventTarget = window) =>
    act(() => {
        to.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
        );
    });
const wait = (ms: number) =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, ms));
    });

/** Stepped time in place of the real clock, for a test of the half second: a loaded machine can't stretch a wait past it
 * (#1128). Fakes what the pad reads: the timers, the animation frame and `performance.now`. */
async function steppedTime(body: (advance: (ms: number) => Promise<void>) => Promise<void>) {
    vi.useFakeTimers({
        toFake: ['setTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
    });
    try {
        await body(ms =>
            act(async () => {
                await vi.advanceTimersByTimeAsync(ms);
            }),
        );
    } finally {
        vi.useRealTimers();
    }
}

/** What the fake pad holds now; `a`, `b`, and a D-pad direction. */
const held = { a: false, b: false, down: false, right: false };
const reads = vi.fn();
const fakePad = () => ({
    buttons: Array.from({ length: 16 }, (_, i) => ({
        pressed:
            (i === 0 && held.a) ||
            (i === 1 && held.b) ||
            (i === 13 && held.down) ||
            (i === 15 && held.right),
    })),
    axes: [0, 0],
});

let pageShown = true;
beforeEach(() => {
    /* a touch: no key from an earlier test is this one's (keyedInput.ts) */
    window.dispatchEvent(new Event('pointerdown'));
    localStorage.clear();
    window.location.hash = '';
    held.a = held.b = held.down = held.right = false;
    reads.mockClear();
    pageShown = true;
    Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => {
            reads();
            return [fakePad()];
        },
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(document, 'hasFocus').mockImplementation(() => pageShown);
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    Reflect.deleteProperty(navigator, 'getGamepads');
});

describe('Settings by keyboard (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: the arrow keys move the focus down and up the list of pages, and stop at its ends', () => {
        const r = shown();
        const list = controls(r);
        list[0]?.focus();
        key('ArrowDown', list[0]);
        expect(document.activeElement).toBe(list[1]);
        key('ArrowDown', list[1]);
        expect(document.activeElement).toBe(list[2]);
        key('ArrowUp', list[2]);
        expect(document.activeElement).toBe(list[1]);
        list[0]?.focus();
        key('ArrowUp', list[0]);
        expect(document.activeElement).toBe(list[0]);
    });

    it('STEAMENTRY-03: with nothing focused an arrow takes the first control', () => {
        const r = shown();
        key('ArrowDown', document.body);
        expect(document.activeElement).toBe(controls(r)[0]);
    });

    it('STEAMENTRY-03: Escape on a page goes back to the list, and on the list is left to the shell', () => {
        const r = shown();
        r.click(r.container.querySelector<HTMLElement>('[data-page="storage"]') ?? undefined);
        expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
        key('Escape');
        expect(r.container.querySelector('.settings-page-title')).toBeNull();
        const onList = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        window.dispatchEvent(onList);
        expect(onList.defaultPrevented).toBe(false);
    });

    it('STEAMENTRY-03, STEAMENTRY-04: a question opens on its safe answer, the arrows reach its other button, Escape closes it and resets nothing', () => {
        const reset = vi.fn(() => Promise.resolve(null));
        const r = shown({ pairing: pairingApi({ reset }) });
        r.click(r.button('Factory reset'));
        const cancel = r.button('Cancel');
        const confirm = [
            ...r.container.querySelectorAll<HTMLElement>('[role="dialog"] button'),
        ].find(b => b.textContent === 'Factory reset');
        expect(document.activeElement).toBe(cancel);
        key('ArrowRight', cancel);
        expect(document.activeElement).toBe(confirm);
        key('ArrowLeft', confirm);
        expect(document.activeElement).toBe(cancel);
        key('Escape');
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        expect(reset).not.toHaveBeenCalled();
    });

    it('STEAMENTRY-03: the focus ring is 3 px and high contrast on every control, drawn after a pad’s move too', () => {
        const css = readFileSync(path.resolve(__dirname, 'settings-shell.css'), 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );
        const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
            .filter(([, sel]) => /focus-visible/.test(sel ?? '') && /settings-own/.test(sel ?? ''))
            .map(m => m[2])
            .join('\n');
        expect(rule).toMatch(/outline:\s*3px solid var\(--ring-dark\)/);
        expect(css).toMatch(/html\[data-input='pad'\] \.settings-own :focus/);
    });

    it('STEAMENTRY-03: the control in focus is drawn with a 3 px ring after a pad’s move, whatever the browser last saw', () => {
        const style = document.createElement('style');
        style.textContent = readFileSync(path.resolve(__dirname, 'settings-shell.css'), 'utf8');
        document.head.append(style);
        const host = document.createElement('div');
        host.className = 'settings-own';
        host.innerHTML = '<button type="button">A</button><button type="button">B</button>';
        document.body.append(host);
        const [a, b] = host.querySelectorAll('button');
        a?.focus();
        document.documentElement.dataset.input = 'pad';
        expect(getComputedStyle(a as Element).outline).toContain('3px');
        expect(getComputedStyle(b as Element).outline).not.toContain('3px');
        delete document.documentElement.dataset.input;
        style.remove();
    });
});

describe('a sheet over Settings (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: Escape (a pad’s B) closes the report sheet and does not leave Settings, which the shell does on an Escape nobody stopped', () => {
        for (const sheet of [
            (close: () => void) => <ReportSheet data={null} onClose={close} onSent={() => {}} />,
        ]) {
            const closed = vi.fn();
            const shell = vi.fn();
            const seeing = (ev: KeyboardEvent) => {
                if (ev.key === 'Escape' && !ev.defaultPrevented) shell();
            };
            window.addEventListener('keydown', seeing);
            const r = render(sheet(closed));
            const ev = new KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true,
                cancelable: true,
            });
            act(() => {
                window.dispatchEvent(ev);
            });
            expect(closed).toHaveBeenCalledOnce();
            expect(shell).not.toHaveBeenCalled();
            window.removeEventListener('keydown', seeing);
            r.unmount();
        }
    });
});

describe('every question starts on its safe answer (STEAMENTRY-04)', () => {
    it.each([
        ['a danger question (Remove, Factory reset, Delete maps, Uninstall)', 'danger', 'Cancel'],
        ['a next-step question (Update, Install, Make primary)', 'next', 'Cancel'],
        ['a notice', 'notice', 'Close'],
    ] as const)(
        'STEAMENTRY-04: %s opens with the focus on %s, which answers no',
        (_name, kind, safe) => {
            const host = document.createElement('div');
            document.body.append(host);
            const root = createRoot(host);
            const popup =
                kind === 'notice' ? (
                    <SettingsPopup kind="notice" title="T" says="S" onCancel={() => {}} />
                ) : (
                    <SettingsPopup
                        kind={kind}
                        title="T"
                        goes="G"
                        stays="S"
                        confirm="Do it"
                        onConfirm={() => {}}
                        onCancel={() => {}}
                    />
                );
            act(() => root.render(popup));
            expect(document.activeElement?.textContent).toBe(safe);
            act(() => root.unmount());
        },
    );
});

describe('Settings by controller, on the real clock (STEAMENTRY-03, 04)', () => {
    it('STEAMENTRY-03: after the settle the D-pad moves the focus, A presses the row in focus, B goes back', async () => {
        const r = shown();
        await wait(650);
        held.down = true;
        await wait(120);
        held.down = false;
        await wait(60);
        expect(document.activeElement).toBe(controls(r)[0]);
        held.a = true;
        await wait(60);
        held.a = false;
        await wait(60);
        expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
        held.b = true;
        await wait(60);
        held.b = false;
        await wait(60);
        expect(r.container.querySelector('.settings-page-title')).toBeNull();
        expect(document.documentElement.dataset.input).toBe('pad');
    });

    it('STEAMENTRY-04: the A that opened Settings, still held, and a press in the first half second do nothing', () =>
        steppedTime(async advance => {
            const r = shown();
            held.a = true;
            document.body.focus();
            controls(r)[0]?.focus();
            await advance(250);
            expect(r.container.querySelector('.settings-page-title')).toBeNull();
            held.a = false;
            await advance(50);
            held.a = true;
            await advance(100);
            held.a = false;
            await advance(50);
            expect(r.container.querySelector('.settings-page-title')).toBeNull();
            /* 450 ms in; a press at 600 answers, so the test can see a press */
            await advance(150);
            held.a = true;
            await advance(100);
            held.a = false;
            await advance(50);
            expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
        }));

    it('STEAMENTRY-04: a question that opens starts on Cancel, and the A that opened it and one in its first half second answer nothing', () =>
        steppedTime(async advance => {
            const reset = vi.fn(() => Promise.resolve(null));
            const r = shown({ pairing: pairingApi({ reset }) });
            await advance(650);
            const row = r.button('Factory reset');
            row?.focus();
            held.a = true;
            r.click(row);
            await advance(150);
            expect(document.activeElement).toBe(r.button('Cancel'));
            held.a = false;
            await advance(50);
            held.right = true;
            await advance(50);
            held.right = false;
            held.a = true;
            await advance(60);
            held.a = false;
            expect(reset).not.toHaveBeenCalled();
            expect(r.container.querySelector('[role="dialog"]')).not.toBeNull();
            /* that press was 250 to 310 ms after the question opened; the next is at 600 */
            await advance(290);
            held.a = true;
            await advance(100);
            held.a = false;
            await advance(60);
            expect(reset).not.toHaveBeenCalled();
            expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        }));

    it('STEAMENTRY-04: nothing is read while the tab is hidden (visibilityState), and a press held while it was away does nothing on return', async () => {
        const r = shown();
        await wait(650);
        controls(r)[0]?.focus();
        let state: DocumentVisibilityState = 'visible';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
        state = 'hidden';
        await wait(60);
        reads.mockClear();
        held.a = true;
        await wait(150);
        expect(reads).not.toHaveBeenCalled();
        state = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
        await wait(200);
        expect(reads).toHaveBeenCalled();
        expect(r.container.querySelector('.settings-page-title')).toBeNull();
        held.a = false;
    });

    it('STEAMENTRY-04: a pad that is listed late, with A already down, presses nothing until A is let go', async () => {
        const r = shown();
        await wait(650);
        controls(r)[0]?.focus();
        let listed = false;
        Object.defineProperty(navigator, 'getGamepads', {
            configurable: true,
            value: () => (listed ? [fakePad()] : [null]),
        });
        /* some frames with no pad listed, then it appears with A already down */
        await wait(60);
        held.a = true;
        listed = true;
        await wait(200);
        expect(r.container.querySelector('.settings-page-title')).toBeNull();
        held.a = false;
        await wait(60);
        held.a = true;
        await wait(60);
        held.a = false;
        await wait(60);
        expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
    });

    it('STEAMENTRY-04: the window getting the focus back settles for half a second: a press in it does nothing, one after it does', () =>
        steppedTime(async advance => {
            const r = shown();
            await advance(650);
            controls(r)[0]?.focus();
            window.dispatchEvent(new Event('focus'));
            await advance(300);
            held.a = true;
            await advance(60);
            held.a = false;
            await advance(60);
            expect(r.container.querySelector('.settings-page-title')).toBeNull();
            /* the first press was at 300 ms; the next starts at 600 */
            await advance(180);
            held.a = true;
            await advance(100);
            held.a = false;
            await advance(60);
            expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
        }));

    it('STEAMENTRY-04: A and B in the same frame go back and press nothing', async () => {
        const r = shown();
        await wait(650);
        r.click(controls(r)[0]);
        await wait(20);
        expect(r.container.querySelector('.settings-page-title')).not.toBeNull();
        const first = controls(r).find(c => c.closest('.settings-own') !== null);
        first?.focus();
        held.a = true;
        held.b = true;
        await wait(80);
        held.a = held.b = false;
        await wait(40);
        expect(r.container.querySelector('.settings-page-title')).toBeNull();
    });

    it('STEAMENTRY-04: nothing is read from the pad while the page is hidden or has lost the focus', async () => {
        shown();
        await wait(100);
        expect(reads).toHaveBeenCalled();
        pageShown = false;
        await wait(60);
        reads.mockClear();
        await wait(150);
        expect(reads).not.toHaveBeenCalled();
        pageShown = true;
        await wait(100);
        expect(reads).toHaveBeenCalled();
    });
});
