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
const { NEEDS_HTTPS_LINE, WAS_RESET_LINE } = await import('./UnpairedPage.js');
const { CODE_HINT } = await import('./CodeField.js');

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
/** From here on, a code sent gets no answer until `give`; `asked` counts the codes sent. */
function heldAnswer() {
    const waiting: ((res: Response) => void)[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        url === '/api/pairing/pair'
            ? new Promise<Response>(resolve => waiting.push(resolve))
            : before(url, init),
    );
    return {
        asked: () => waiting.length,
        give: (res: Response) => waiting.forEach(resolve => resolve(res)),
    };
}
function fieldOf(container: HTMLElement): HTMLInputElement {
    const input = container.querySelector('input');
    guardNotNull(input, 'the page has no field');
    return input;
}
/** The field's text becomes `text`, as typing or a phone's autofill makes it. */
function type(container: HTMLElement, text: string) {
    const input = fieldOf(container);
    act(() => {
        /* React reads the value through the prototype's setter, which a plain assignment skips */
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            input,
            text,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
/** Types `text` into the page's field and sends the form, as a player does. */
async function typeAndSend(container: HTMLElement, text: string) {
    type(container, text);
    act(() => {
        container
            .querySelector('form')
            ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
}
/** What each drawn box shows. */
const boxesOf = (container: HTMLElement) =>
    [...container.querySelectorAll('.code-box')].map(b => b.textContent).join('|');
/** Which boxes carry the mark. */
const markedOf = (container: HTMLElement) =>
    [...container.querySelectorAll('.code-box')].flatMap((b, i) =>
        b.classList.contains('is-marked') ? [i] : [],
    );
const WHY = 'Why am I seeing this?';
const STOP = 'How do I stop seeing it?';
/** The help's answer to `question`, opened if it is closed. */
function answerTo(r: ReturnType<typeof render>, question: string): string {
    const button = r.button(question);
    guardNotNull(button, () => `the help has no "${question}"`);
    if (button.getAttribute('aria-expanded') === 'false') r.click(button);
    return button.closest('section')?.querySelector('.unpaired-answer')?.textContent ?? '';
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
    it('PAIRING-72: with a primary device, the page is the head, the code field, then the help, with no app, no bar and no request but /api/pairing', async () => {
        const pc = stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.container.querySelector('[data-testid="the-app"]')).toBeNull();
        expect(r.container.querySelector('.fm-panel-tabs')).toBeNull();
        const form = r.container.querySelector('main form');
        expect(form?.previousElementSibling?.tagName).toBe('HEADER');
        expect(form?.querySelector('input')).not.toBeNull();
        expect(form?.nextElementSibling?.className).toBe('unpaired-help');
        expect(pc.calls).toEqual(['GET /api/pairing']);
    });

    it('PAIRING-130: the page starts with the app’s icon, its name and a heading, before the field; the reset page has none', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const head = r.container.querySelector('main > div')?.firstElementChild;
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

    it('PAIRING-131: one field, named by the hint above it and asking for the number pad, under eight drawn boxes no screen reader hears', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.container.querySelectorAll('input')).toHaveLength(1);
        const input = fieldOf(r.container);
        const label = r.container.querySelector(`label[for="${input.id}"]`);
        expect(label?.textContent).toBe('Enter the code shown on your PC');
        expect(input.inputMode).toBe('numeric');
        expect(input.getAttribute('autocomplete')).toBe('one-time-code');
        const groups = [...r.container.querySelectorAll('[aria-hidden="true"] > .code-group')];
        expect(groups.map(g => g.querySelectorAll('.code-box').length)).toEqual([4, 4]);
    });

    it.each([
        ['', '|||||||', 0],
        ['4', '4|||||||', 1],
        ['40718', '4|0|7|1|8|||', 5],
        ['4071 8', '4|0|7|1|8|||', 5],
        ['4a-0', '4|0||||||', 2],
        ['٤٠٧', '4|0|7|||||', 3],
        ['4071 8263', '4|0|7|1|8|2|6|3', 7],
        ['4071 8263 99', '4|0|7|1|8|2|6|3', 7],
    ])(
        'PAIRING-131: "%s" in the field shows %s, the next box marked, or the last when full; only eight digits light Pair, and none is sent by itself',
        async (text, boxes, marked) => {
            const pc = stubPc(() => UNPAIRED);
            const r = door();
            await settle();
            type(r.container, text);
            await settle();
            expect(boxesOf(r.container)).toBe(boxes);
            expect(markedOf(r.container)).toEqual([marked]);
            expect(r.button('Pair')?.type).toBe('submit');
            expect(r.button('Pair')?.disabled).toBe(boxes.endsWith('|'));
            expect(pc.calls).toEqual(['GET /api/pairing']);
        },
    );

    it('PAIRING-131: a whole code pasted takes the place of the one there; part of one is left to the field', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        type(r.container, '12345678');
        const paste = (text: string) => {
            const event = new Event('paste', { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
            act(() => void fieldOf(r.container).dispatchEvent(event));
            return event.defaultPrevented;
        };
        expect(paste('4071 8263')).toBe(true);
        expect(boxesOf(r.container)).toBe('4|0|7|1|8|2|6|3');
        expect(paste('99')).toBe(false);
    });

    it('PAIRING-131: the caret stays at the end, where the marked box is; one digit selected is the marked one, and a wider selection is left alone', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        type(r.container, '4071');
        const input = fieldOf(r.container);
        const select = (from: number, to: number) => {
            act(() => input.focus());
            input.setSelectionRange(from, to);
            /* React looks at the selection once a key or the pointer is let go */
            act(() => void input.dispatchEvent(new Event('keyup', { bubbles: true })));
            return [input.selectionStart, input.selectionEnd];
        };
        document.body.append(r.container);
        try {
            expect(select(1, 1)).toEqual([4, 4]);
            expect(markedOf(r.container)).toEqual([4]);
            expect(select(0, 4)).toEqual([0, 4]);
            expect(markedOf(r.container)).toEqual([4]);
            expect(select(1, 2)).toEqual([1, 2]);
            expect(markedOf(r.container)).toEqual([1]);
        } finally {
            r.container.remove();
        }
    });

    it('PAIRING-131: a tap on a filled box picks its digit to retype; one on an empty box picks none', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        type(r.container, '4071');
        const input = fieldOf(r.container);
        /* jsdom lays nothing out: each box 10 px wide, side by side */
        [...r.container.querySelectorAll('.code-box')].forEach((b, i) => {
            b.getBoundingClientRect = () => new DOMRect(i * 10, 0, 9, 48);
        });
        const tap = (clientX: number) =>
            act(
                () => void input.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX })),
            );
        tap(65);
        expect(markedOf(r.container)).toEqual([4]);
        tap(15);
        expect([input.selectionStart, input.selectionEnd]).toEqual([1, 2]);
        expect(markedOf(r.container)).toEqual([1]);
        type(r.container, '4971');
        expect(boxesOf(r.container)).toBe('4|9|7|1||||');
        expect(markedOf(r.container)).toEqual([4]);
    });

    it('PAIRING-131: digits a keyboard builds up are left in the field until it is done, and shown in the boxes', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const input = fieldOf(r.container);
        act(
            () =>
                void input.dispatchEvent(
                    new CompositionEvent('compositionstart', { bubbles: true }),
                ),
        );
        type(r.container, '４０');
        expect(input.value).toBe('４０');
        expect(boxesOf(r.container)).toBe('4|0||||||');
        act(
            () =>
                void input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })),
        );
        expect(input.value).toBe('40');
    });

    it('PAIRING-131: while a code is with the PC, Pair is dimmed and Enter sends it no second time', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const answer = heldAnswer();
        await typeAndSend(r.container, '12345678');
        expect(r.button('Pair')?.disabled).toBe(true);
        await typeAndSend(r.container, '12345678');
        expect(answer.asked()).toBe(1);
        answer.give(json({ error: 'That code is not right.' }, 400));
        await settle();
        expect(r.button('Pair')?.disabled).toBe(false);
    });

    it('PAIRING-131: a refusal is an alert directly under the boxes, and the digits stay to be corrected', async () => {
        const pc = stubPc(
            () => UNPAIRED,
            () => json({ error: 'That code is not right.' }, 400),
        );
        const r = door();
        await settle();
        const underBoxes = () => r.container.querySelector('.code-entry')?.nextElementSibling;
        expect(underBoxes()?.tagName).toBe('BUTTON');
        await typeAndSend(r.container, '12345678');
        expect(underBoxes()?.getAttribute('role')).toBe('alert');
        expect(underBoxes()?.textContent).toBe('That code is not right.');
        expect(fieldOf(r.container).value).toBe('12345678');
        expect(r.button('Pair')?.disabled).toBe(false);
        await typeAndSend(r.container, '12345679');
        expect(pc.bodies).toEqual([
            { code: '12345678', touch: false },
            { code: '12345679', touch: false },
        ]);
    });

    it('PAIRING-134: under the form is the help, all closed; one answer opens at a time, in these words', async () => {
        secure.origin = 'https://gameslate.local:4310';
        const pc = stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        const help = r.container.querySelector('form')?.nextElementSibling;
        guardNotNull(help, 'the page has no help');
        const questions = [...help.querySelectorAll<HTMLButtonElement>('h2 > button')];
        expect(questions.map(q => q.textContent)).toEqual(['How do I pair?', WHY, STOP]);
        const opened = () => questions.map(q => q.getAttribute('aria-expanded') === 'true');
        const answers = () => [...help.querySelectorAll('li, p')].map(e => e.textContent);
        expect(opened()).toEqual([false, false, false]);
        expect(answers()).toEqual([]);
        r.click(questions[0]);
        expect(opened()).toEqual([true, false, false]);
        const steps = [
            'On your PC, open GameSlate',
            'Go to Settings→Share',
            'Press Add a device',
            'Type the code here and press Pair',
        ];
        expect(answers()).toEqual(steps);
        expect(help.querySelectorAll('ul > li')).toHaveLength(steps.length);
        r.click(questions[1]);
        expect(opened()).toEqual([false, true, false]);
        expect(answers()).toEqual([
            'Only devices you’ve paired can open GameSlate. This one is new to your PC, or was removed from it. A Home Screen icon you deleted and added again counts as new.',
        ]);
        r.click(questions[2]);
        expect(opened()).toEqual([false, false, true]);
        expect(answers()).toEqual([
            'Pair once, and it won’t come back.',
            'Using the PC itself? Open http://localhost:4310 there instead.',
        ]);
        r.click(questions[2]);
        expect(opened()).toEqual([false, false, false]);
        expect(answers()).toEqual([]);
        expect(pc.calls).toEqual(['GET /api/pairing']);
    });

    it('PAIRING-134: no answer speaks of turning sharing off, Make primary or a factory reset (SETTINGS-700)', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        for (const question of ['How do I pair?', WHY, STOP])
            expect(answerTo(r, question)).not.toMatch(
                /sharing off|make (main|primary)|factory reset/i,
            );
    });

    it('SETTINGS-700: the help says a re-added icon counts as a new device', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(answerTo(r, WHY)).toContain(
            'A Home Screen icon you deleted and added again counts as new.',
        );
    });

    it('PAIRING-72: its help says the PC itself opens http://localhost:<port>, with the port the page was opened on', async () => {
        secure.origin = 'https://gameslate.local:4310';
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(answerTo(r, STOP)).toContain('Open http://localhost:4310 there');
    });

    it('PAIRING-72: a page whose address shows no port names its scheme’s own, and guesses nothing else', async () => {
        stubPc(() => UNPAIRED);
        const https = door();
        await settle();
        expect(answerTo(https, STOP)).toContain('Open http://localhost:443 there');
        secure.origin = 'http://gameslate.local';
        const http = door();
        await settle();
        expect(answerTo(http, STOP)).toContain('Open http://localhost:80 there');
    });

    it('PAIRING-72: on plain http the field is not drawn and its reason is said in its place', async () => {
        secure.origin = 'http://gameslate.local:4310';
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.container.querySelector('input')).toBeNull();
        expect(r.text()).toContain(NEEDS_HTTPS_LINE);
        expect(r.text()).not.toContain(CODE_HINT);
        const how = answerTo(r, 'How do I pair?');
        expect(how).toContain('Settings→Share');
        /* there are no boxes "here": the PC's page gives an address and steps (PairingSection) */
        expect(how).not.toContain('Type the code here');
        expect(how).toMatch(
            /Open the address it shows, follow the steps, and type the code there$/,
        );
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
        expect(r.container.querySelector('[role="alert"]')).toBeNull();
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

    it('PAIRING-72: with no primary device when the page opens, the app is let in (its opening claims, PAIRING-59)', async () => {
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
