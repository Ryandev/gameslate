import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull } from '@gameslate/sdk';
import { CODE_REFUSED_WORDS, LINK_REFUSED_WORDS } from '../connection/pairing-link.js';
import type * as SecurePage from '../connection/secure-page.js';
import { render } from '../testing/render.js';

/*
 * PAIRING-72 (docs/specs/only-paired.md): the page an unpaired device is shown, through the door
 * that decides it (PairingGate over the real hooks), with a stand-in for the app behind it.
 */

const secure = vi.hoisted(() => ({ origin: 'https://gameslate.local' }));
vi.mock('../connection/secure-page.js', async importOriginal => ({
    ...(await importOriginal<typeof SecurePage>()),
    pageOriginNow: () => secure.origin,
}));
const reload = vi.hoisted(() => ({ count: 0 }));
vi.mock('../connection/reload-document.js', () => ({
    reloadDocument: () => {
        reload.count++;
    },
}));

const { PairingGate } = await import('./PairingGate.js');
const {
    NOT_PAIRED_LINE,
    NEEDS_HTTPS_LINE,
    WAS_RESET_LINE,
    TURN_OFF_LINE,
    WRONG_SHAPE_LINE,
    LOST_MAIN_LINE,
} = await import('./UnpairedPage.js');

const UNPAIRED = { asker: 'unpaired', hasMain: true };
const RESET = { asker: 'unpaired', hasMain: false };
const PAIRED = { asker: 'paired', name: 'iPad · Safari', hasMain: true };

/** A PC that answers GET /api/pairing with `view()` and a POST to /api/pairing/pair with `pair`;
 * the calls it was sent, and the bodies. */
function stubPc(view: () => unknown, pair: () => Response = () => json(PAIRED)) {
    const calls: string[] = [];
    const bodies: unknown[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (init?.method === 'POST') {
                bodies.push(JSON.parse(typeof init.body === 'string' ? init.body : ''));
                return Promise.resolve(url === '/api/pairing/pair' ? pair() : json(view()));
            }
            return Promise.resolve(json(view()));
        }),
    );
    return { calls, bodies };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = () => act(async () => {});
/** Types `text` into the page's field and presses its button, as a player does. */
async function typeAndSend(container: HTMLElement, text: string) {
    const input = container.querySelector('input');
    guardNotNull(input, 'the page has no field');
    act(() => {
        /* React reads the value through the prototype's setter, which a plain assignment skips */
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            input,
            text,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
        container
            .querySelector('form')
            ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
}
const door = () =>
    render(
        <PairingGate>
            {() => (
                <div data-testid="the-app">
                    <nav className="fm-panel-tabs" />
                    the app
                </div>
            )}
        </PairingGate>,
    );

beforeEach(() => {
    secure.origin = 'https://gameslate.local';
    reload.count = 0;
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('PAIRING-72: the page an unpaired device is shown', () => {
    it('PAIRING-72: with a main device, the page is the code field first, then the steps, with no app, no bar and no request but /api/pairing', async () => {
        const pc = stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.container.querySelector('[data-testid="the-app"]')).toBeNull();
        expect(r.container.querySelector('.fm-panel-tabs')).toBeNull();
        const form = r.container.querySelector('main > form');
        expect(form?.previousElementSibling?.tagName).toBe('HEADER');
        expect(form?.textContent).toContain(NOT_PAIRED_LINE);
        expect(form?.querySelector('input')).not.toBeNull();
        const main = r.container.querySelector('main');
        const steps = main?.querySelector('ol')?.textContent ?? '';
        expect(steps).toContain('Settings → Share with another device → Add a device');
        expect(steps).toContain(TURN_OFF_LINE);
        expect(pc.calls).toEqual(['GET /api/pairing']);
    });

    it('PAIRING-130: the page starts with the app’s icon, its name and a heading, before the field; the reset page has none', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const head = r.container.querySelector('main')?.firstElementChild;
        expect(head?.tagName).toBe('HEADER');
        expect(head?.querySelector('img')?.getAttribute('src')).toBe('/icon.svg');
        expect(head?.textContent).toContain('GameSlate');
        expect(head?.querySelector('h1')?.textContent).toBe('Pair this device');
        r.unmount();
        stubPc(() => RESET);
        const reset = door();
        await settle();
        expect(reset.container.querySelector('header')).toBeNull();
    });

    it('PAIRING-131: the numbered steps are set off from the button above them', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const steps = r.container.querySelector('main > ol');
        expect(steps?.classList.contains('unpaired-steps')).toBe(true);
        const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');
        expect(css).toMatch(/\.unpaired-steps\s*\{[^}]*margin-top:\s*16px/);
    });

    it('PAIRING-131: the label, the field and the button are three rows, in the app’s own styles at 44 px', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const form = r.container.querySelector('main > form');
        expect([...(form?.children ?? [])].slice(0, 3).map(c => c.tagName)).toEqual([
            'LABEL',
            'INPUT',
            'BUTTON',
        ]);
        const button = form?.querySelector('button');
        expect(button?.classList.contains('tool-btn')).toBe(true);
        const css = readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');
        const rule = (cls: string) =>
            [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
                .filter(([, sel]) => (sel ?? '').split(',').some(s => s.trim() === cls))
                .map(m => m[2])
                .join('\n');
        expect(form?.classList.contains('unpaired-form')).toBe(true);
        expect(rule('.unpaired-form')).toMatch(/flex-direction:\s*column/);
        for (const el of [form?.querySelector('input'), button]) {
            const cls = [...(el?.classList ?? [])].find(c => c.startsWith('unpaired-'));
            expect(rule(`.${cls}`)).toMatch(/min-height:\s*44px/);
        }
        expect(form?.querySelector('input')?.className).toContain('unpaired-field');
    });

    it('SETTINGS-700: the steps say a re-added icon is a new device to pair again, and Make main on the PC when the main device is lost', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const steps = r.container.querySelector('ol')?.textContent ?? '';
        expect(steps).toContain(LOST_MAIN_LINE);
        expect(LOST_MAIN_LINE).toContain('new device');
        expect(LOST_MAIN_LINE).toContain('pair it again with a code from the PC');
        expect(LOST_MAIN_LINE).toContain('Make main');
    });

    it('SETTINGS-700: the page never names Factory reset', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.container.textContent ?? '').not.toMatch(/factory reset/i);
        expect(LOST_MAIN_LINE).not.toMatch(/factory reset/i);
    });

    it('PAIRING-72: it says the PC itself opens http://localhost:<port>/, with the port the page was opened on', async () => {
        secure.origin = 'https://gameslate.local:4310';
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.text()).toContain('On the PC itself, open http://localhost:4310/');
    });

    it('PAIRING-72: a page whose address shows no port names its scheme’s own, and guesses nothing else', async () => {
        stubPc(() => UNPAIRED);
        const https = door();
        await settle();
        expect(https.text()).toContain('On the PC itself, open http://localhost:443/');
        expect(https.text()).not.toContain('with the port GameSlate shows');
        secure.origin = 'http://gameslate.local';
        const http = door();
        await settle();
        expect(http.text()).toContain('On the PC itself, open http://localhost:80/');
    });

    it('PAIRING-72: on plain http the field is not drawn and its reason is said in its place', async () => {
        secure.origin = 'http://gameslate.local:4310';
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.container.querySelector('input')).toBeNull();
        expect(r.text()).toContain(NEEDS_HTTPS_LINE);
        expect(r.text()).not.toContain(NOT_PAIRED_LINE);
    });

    it('PAIRING-72: typing the eight digits, with or without the space, sends them as the code and loads the page again once paired', async () => {
        const pc = stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        await typeAndSend(r.container, '1234 5678');
        expect(pc.calls).toContain('POST /api/pairing/pair');
        expect(pc.bodies).toEqual([{ code: '12345678', touch: false }]);
        expect(reload.count).toBe(1);
    });

    it('PAIRING-72, PAIRING-81: a code refused to a device the PC already knows loads the page again, as paired', async () => {
        let asked = 0;
        stubPc(
            () => (asked++ === 0 ? UNPAIRED : PAIRED),
            () => json({ error: 'That code is used.' }, 400),
        );
        const r = door();
        await settle();
        await typeAndSend(r.container, '12345678');
        expect(reload.count).toBe(1);
    });

    it('PAIRING-72: a code that is not eight digits is never sent, and the PC’s refusal of one is said in its own words', async () => {
        const pc = stubPc(
            () => UNPAIRED,
            () => json({ error: 'That code is not right.' }, 400),
        );
        const r = door();
        await settle();
        await typeAndSend(r.container, '1234');
        expect(r.text()).toContain(WRONG_SHAPE_LINE);
        expect(pc.calls).toEqual(['GET /api/pairing']);
        await typeAndSend(r.container, '12345678');
        expect(r.text()).toContain('That code is not right.');
        expect(reload.count).toBe(0);
    });

    it('PAIRING-133: a refused link’s code says to get a new code, a refused typed code says to check the digits', async () => {
        stubPc(
            () => UNPAIRED,
            () => json({ error: CODE_REFUSED_WORDS }, 403),
        );
        history.replaceState(null, '', '/#pair=AAAAAAAAAAAAAAAAAAAAAA');
        const linked = door();
        await settle();
        expect(linked.text()).toContain(LINK_REFUSED_WORDS);
        expect(linked.text()).not.toContain('Check the eight digits');
        linked.unmount();
        history.replaceState(null, '', '/');
        const typed = door();
        await settle();
        await typeAndSend(typed.container, '12345678');
        expect(typed.text()).toContain(CODE_REFUSED_WORDS);
    });

    it('PAIRING-72: a device the PC then pairs leaves the page by itself: it asks again every few seconds', async () => {
        let view: unknown = UNPAIRED;
        const pc = stubPc(() => view);
        door();
        await settle();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expect(pc.calls.filter(c => c === 'GET /api/pairing')).toHaveLength(2);
        expect(reload.count).toBe(0);
        view = PAIRED;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expect(reload.count).toBe(1);
    });

    it('PAIRING-72: a factory reset under an open unpaired page sends no claim, and the page says it was reset', async () => {
        let view: unknown = UNPAIRED;
        const pc = stubPc(() => view);
        const r = door();
        await settle();
        view = RESET;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(9000);
        });
        expect(r.text()).toContain(WAS_RESET_LINE);
        expect(r.container.querySelector('input')).toBeNull();
        expect(r.container.querySelector('[data-testid="the-app"]')).toBeNull();
        expect(pc.calls.filter(c => c.startsWith('POST'))).toEqual([]);
        expect(reload.count).toBe(0);
    });

    it('PAIRING-72: with no main device when the page opens, the app is let in (its opening claims, PAIRING-59)', async () => {
        stubPc(() => RESET);
        const r = door();
        await settle();
        expect(r.container.querySelector('[data-testid="the-app"]')).not.toBeNull();
    });

    it('PAIRING-72: a paired device is let in, and a PC that does not answer is not mistaken for unpaired', async () => {
        stubPc(() => PAIRED);
        const paired = door();
        await settle();
        expect(paired.container.querySelector('[data-testid="the-app"]')).not.toBeNull();
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
        );
        const off = door();
        await settle();
        expect(off.container.querySelector('[data-testid="the-app"]')).not.toBeNull();
    });
});
