// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_MS, RESET_PAGE_CSP, RESET_WORDS, SETTLE_MS, resetPage } from './reset-page.js';

/*
 * The Steam shortcut's Reset page as GNOME Web runs it on the TV (PAIRING-19): the served HTML is
 * put in the test's document and its script run as the browser would, with the keys Steam's
 * desktop configuration sends (arrows, Enter as a click, Escape), a fake gamepad
 * (`navigator.getGamepads`, PAIRING-68) and a stand-in `fetch`.
 */

function scriptOf(html: string): string {
    const found = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
    if (found === undefined) throw new Error('the page has no script');
    return found;
}

function styleOf(html: string): string {
    const found = /<style>([\s\S]*)<\/style>/.exec(html)?.[1];
    if (found === undefined) throw new Error('the page has no style');
    return found;
}

/* what the page says once the reset is written, with no screen to open (PAIRING-65, 52) */
const PRINTED =
    'No screen to open GameSlate on from here, so nothing was opened. The first device to open GameSlate becomes its primary device. On this PC, open http://localhost:4310/ in its browser; on another device, open https://gamingpc.local:4310/.';

let posts: { url: string; init: RequestInit | undefined }[] = [];

/* the fake controller: standard mapping, 0 A, 1 B, 12-15 the D-pad; what it holds is what
 * the next animation frame reads */
let padDown = new Set<number>();
let axes: [number, number] = [0, 0];
/* which slots of getGamepads() hold the pad; a false one is the null a browser lists for no pad */
let padSlots: boolean[] = [true];
let frames: FrameRequestCallback[] = [];
let reads = 0;
let focused = true;
let visibility: DocumentVisibilityState = 'visible';

function fakePads(): Gamepad[] {
    reads += 1;
    const buttons = Array.from({ length: 17 }, (_, i) => ({
        pressed: padDown.has(i),
        touched: false,
        value: 0,
    }));
    return padSlots.map(
        present => (present ? { buttons, axes: [...axes] } : null) as unknown as Gamepad,
    );
}

/** One animation frame: the page's poll runs once. */
const frame = () => {
    const run = frames;
    frames = [];
    for (const cb of run) cb(0);
};

/** Opens the page for what pairing holds, the reset route answering `answer`. */
function open(
    held: { devices: number; pending: number; pcIsMain?: boolean },
    answer: () => Promise<Response> = () => Promise.resolve(new Response('{}')),
): void {
    posts = [];
    padDown = new Set();
    axes = [0, 0];
    padSlots = [true];
    frames = [];
    reads = 0;
    focused = true;
    visibility = 'visible';
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: fakePads });
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
        posts.push({ url, init });
        return answer();
    });
    const html = resetPage({ pcIsMain: false, ...held }, PRINTED);
    const page = new DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = page.body.innerHTML;
    vm.runInThisContext(scriptOf(html));
}

const button = (id: 'keep' | 'remove') => {
    const el = document.getElementById(id);
    if (!(el instanceof HTMLButtonElement)) throw new Error(`the page has no #${id} button`);
    return el;
};
const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }));
const said = () => document.getElementById('said')?.textContent ?? '';
const settle = () => vi.advanceTimersByTime(SETTLE_MS);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'Date'] });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'getGamepads');
    document.body.innerHTML = '';
});

describe('the Reset page (PAIRING-19)', () => {
    it('PAIRING-19: says what pairing holds and starts on "Keep them", so a stray press keeps them', () => {
        open({ devices: 2, pending: 1 });
        expect(document.body.textContent).toContain(
            `${RESET_WORDS.question} 2 devices are paired, and 1 pairing code is waiting.`,
        );
        expect(document.activeElement).toBe(button('keep'));
        settle();
        button('keep').click();
        expect(posts).toEqual([]);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it.each([
        [{ devices: 1, pending: 0 }, '1 device is paired.'],
        [{ devices: 0, pending: 2 }, '2 pairing codes are waiting.'],
        [{ devices: 3, pending: 2 }, '3 devices are paired, and 2 pairing codes are waiting.'],
    ])('PAIRING-19: %o reads "%s", leaving out a part that is none', (held, sentence) => {
        open(held);
        expect(document.body.textContent).toContain(`${RESET_WORDS.question} ${sentence}`);
    });

    it.each([
        [{ devices: 0, pending: 0 }, "This PC's own browser is the primary device."],
        [
            { devices: 2, pending: 1 },
            "This PC's own browser is the primary device, and 2 devices are paired, and 1 pairing code is waiting.",
        ],
    ])(
        'PAIRING-19, 62: when the PC\'s own browser is the primary device, %o still asks, starting a sentence: "%s"',
        (held, sentence) => {
            open({ ...held, pcIsMain: true });
            expect(document.body.textContent).toContain(`${RESET_WORDS.question} ${sentence}`);
            expect(document.getElementById('ask')).not.toBeNull();
            expect(document.activeElement).toBe(button('keep'));
        },
    );

    it("PAIRING-19, 62: with nothing held and the PC's browser not the primary device, it asks nothing", () => {
        open({ devices: 0, pending: 0, pcIsMain: false });
        expect(document.getElementById('ask')).toBeNull();
        expect(document.body.textContent).toContain(RESET_WORDS.nothing);
        expect(document.getElementById('remove')).toBeNull();
    });

    it('PAIRING-19: Right or Down goes to "Remove them all", Left or Up back to "Keep them"', () => {
        open({ devices: 1, pending: 0 });
        settle();
        for (const [key, to] of [
            ['ArrowRight', 'remove'],
            ['ArrowLeft', 'keep'],
            ['ArrowDown', 'remove'],
            ['ArrowUp', 'keep'],
        ] as const) {
            press(key);
            expect(document.activeElement).toBe(button(to));
        }
    });

    it('PAIRING-19: "Remove them all" resets through the PC\'s own route, once, and says so', async () => {
        open({ devices: 1, pending: 2 });
        settle();
        press('ArrowRight');
        button('remove').click();
        button('remove').click();
        await vi.waitFor(() => expect(said()).toContain(RESET_WORDS.removed));
        expect(posts).toHaveLength(1);
        expect(posts[0]?.url).toBe('/api/pairing/reset');
        expect(posts[0]?.init?.method).toBe('POST');
        expect(document.getElementById('ask')?.hidden).toBe(true);
    });

    it.each([
        ['refused', () => Promise.resolve(new Response('{}', { status: 403 })), RESET_WORDS.failed],
        ['unanswered', () => Promise.reject(new TypeError('network')), RESET_WORDS.unanswered],
    ])('PAIRING-19: a reset %s says so, never that it was removed', async (_, answer, words) => {
        open({ devices: 1, pending: 0 }, answer);
        settle();
        button('remove').click();
        await vi.waitFor(() => expect(said()).toContain(words));
        expect(said()).not.toContain(RESET_WORDS.removed);
    });

    const opened = () => document.getElementById('opened');

    it("PAIRING-65, 52: once the reset is written, the page says what the PC's browser would have been opened to, in PAIRING-52's words", async () => {
        open({ devices: 1, pending: 0 });
        expect(opened()?.hidden).toBe(true);
        settle();
        button('remove').click();
        await vi.waitFor(() => expect(said()).toContain(RESET_WORDS.removed));
        expect(opened()?.hidden).toBe(false);
        expect(opened()?.textContent).toBe(PRINTED);
    });

    it("PAIRING-65: after the reset the page loads GameSlate's own page, so the PC's page claims at once (a link until then)", async () => {
        open({ devices: 1, pending: 0 });
        /* a click on the link is the page going there (jsdom can't navigate, so the click is read) */
        const clicks: boolean[] = [];
        document.querySelector('#home a')?.addEventListener('click', e => {
            e.preventDefault();
            clicks.push(true);
        });
        settle();
        button('remove').click();
        await vi.waitFor(() => expect(said()).toContain(RESET_WORDS.removed));
        const link = document.querySelector<HTMLAnchorElement>('#home a');
        expect(link?.getAttribute('href')).toBe('/');
        expect(document.getElementById('home')?.hidden).toBe(false);
        expect(clicks).toEqual([]);
        vi.advanceTimersByTime(HOME_MS);
        expect(clicks).toEqual([true]);
    });

    it.each([
        ['refused', () => Promise.resolve(new Response('{}', { status: 403 }))],
        ['unanswered', () => Promise.reject(new TypeError('network'))],
    ])('PAIRING-65: a reset %s says no first-boot words', async (_, answer) => {
        open({ devices: 1, pending: 0 }, answer);
        settle();
        button('remove').click();
        await vi.waitFor(() => expect(said()).not.toBe(''));
        expect(opened()?.hidden).toBe(true);
        expect(document.getElementById('home')?.hidden).toBe(true);
        vi.advanceTimersByTime(HOME_MS);
    });

    it('PAIRING-65: keeping them says no first-boot words', () => {
        open({ devices: 1, pending: 0 });
        settle();
        press('Escape');
        expect(opened()?.hidden).toBe(true);
    });

    it('PAIRING-19: Escape keeps them', () => {
        open({ devices: 1, pending: 0 });
        settle();
        press('Escape');
        expect(posts).toEqual([]);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    const presses = {
        Remove: () => button('remove').click(),
        Keep: () => button('keep').click(),
        Escape: () => press('Escape'),
        Right: () => press('ArrowRight'),
    };
    const unsettles = {
        'the page opens': () => undefined,
        'the window gains focus': () => window.dispatchEvent(new FocusEvent('focus')),
        'the page shows again': () => window.dispatchEvent(new Event('pageshow')),
        'its tab shows again': () => document.dispatchEvent(new Event('visibilitychange')),
    };
    it.each(
        Object.keys(presses).flatMap(p =>
            Object.keys(unsettles).map(
                u => [p, u] as [keyof typeof presses, keyof typeof unsettles],
            ),
        ),
    )('PAIRING-19: %s just after %s is ignored', (pressed, when) => {
        open({ devices: 1, pending: 0 });
        if (when !== 'the page opens') {
            settle();
            unsettles[when]();
        }
        presses[pressed]();
        expect(posts).toEqual([]);
        expect(said()).toBe('');
        expect(document.activeElement).toBe(button('keep'));
        settle();
        button('remove').click();
        expect(posts).toHaveLength(1);
    });

    it('PAIRING-19: the focused button wears the accent ring, the other none', () => {
        const html = resetPage({ devices: 1, pending: 0, pcIsMain: false }, PRINTED);
        open({ devices: 1, pending: 0 });
        const style = document.createElement('style');
        style.textContent = styleOf(html);
        document.head.append(style);
        const ring = (id: 'keep' | 'remove') => getComputedStyle(button(id)).outline;
        expect(ring('keep')).toBe('4px solid var(--accent)');
        expect(ring('remove')).not.toContain('var(--accent)');
        style.remove();
    });

    it('PAIRING-19: with nothing paired it asks nothing', () => {
        open({ devices: 0, pending: 0 });
        expect(document.body.textContent).toContain(RESET_WORDS.nothing);
        expect(document.querySelector('button')).toBeNull();
    });

    it('allows only its own script and style, and requests to its own origin', () => {
        const html = resetPage({ devices: 1, pending: 1, pcIsMain: false }, PRINTED);
        const hash = (text: string) =>
            `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
        expect(RESET_PAGE_CSP).toContain(`script-src ${hash(scriptOf(html))}`);
        expect(RESET_PAGE_CSP).toContain(`style-src ${hash(styleOf(html))}`);
        expect(RESET_PAGE_CSP).toContain("default-src 'none'");
        expect(RESET_PAGE_CSP).toContain("connect-src 'self'");
        expect(RESET_PAGE_CSP).toContain("frame-ancestors 'none'");
        expect(RESET_PAGE_CSP).not.toContain('unsafe');
    });
});

describe('the Reset page answers a controller (PAIRING-68)', () => {
    /** Holds these pad inputs for one frame, then lets go for one. */
    const tap = (...buttons: number[]) => {
        padDown = new Set(buttons);
        frame();
        padDown = new Set();
        axes = [0, 0];
        frame();
    };
    /** Lets go of everything the load held and waits the settle out. */
    const ready = () => {
        frame();
        settle();
        frame();
    };

    it.each([
        ['D-pad right', () => (padDown = new Set([15])), 'remove'],
        ['D-pad down', () => (padDown = new Set([13])), 'remove'],
        ['stick right', () => (axes = [0.9, 0]), 'remove'],
        ['stick down', () => (axes = [0, 0.9]), 'remove'],
    ] as const)('PAIRING-68: %s moves to "Remove them all"', (_, push, to) => {
        open({ devices: 1, pending: 0 });
        ready();
        push();
        frame();
        expect(document.activeElement).toBe(button(to));
    });

    it.each([
        ['D-pad left', () => (padDown = new Set([14]))],
        ['D-pad up', () => (padDown = new Set([12]))],
        ['stick left', () => (axes = [-0.9, 0])],
        ['stick up', () => (axes = [0, -0.9])],
    ] as const)('PAIRING-68: %s moves back to "Keep them"', (_, push) => {
        open({ devices: 1, pending: 0 });
        ready();
        button('remove').focus();
        push();
        frame();
        expect(document.activeElement).toBe(button('keep'));
    });

    it('PAIRING-68: a stick short of half way moves nothing', () => {
        open({ devices: 1, pending: 0 });
        ready();
        axes = [0.4, 0.4];
        frame();
        expect(document.activeElement).toBe(button('keep'));
    });

    it('PAIRING-68: A presses the focused button: "Remove them all" resets, "Keep them" keeps', async () => {
        open({ devices: 1, pending: 0 });
        ready();
        tap(15);
        tap(0);
        await vi.waitFor(() => expect(said()).toContain(RESET_WORDS.removed));
        expect(posts).toHaveLength(1);

        open({ devices: 1, pending: 0 });
        ready();
        tap(0);
        expect(posts).toEqual([]);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: B keeps them, even with "Remove them all" in focus', () => {
        open({ devices: 1, pending: 0 });
        ready();
        tap(15);
        expect(document.activeElement).toBe(button('remove'));
        tap(1);
        expect(posts).toEqual([]);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: A held down does not press again, and one press presses once', async () => {
        open({ devices: 1, pending: 0 });
        ready();
        tap(15);
        padDown = new Set([0]);
        frame();
        frame();
        frame();
        await vi.waitFor(() => expect(said()).toContain(RESET_WORDS.removed));
        expect(posts).toHaveLength(1);
    });

    it('PAIRING-68: A pressed within the settle half second does nothing, even held past it', () => {
        open({ devices: 1, pending: 0 });
        frame(); /* nothing held at load: the pad is free, the settle still runs */
        padDown = new Set([0]);
        frame();
        settle();
        frame();
        expect(said()).toBe('');
        expect(posts).toEqual([]);
        /* let go, then press again once settled */
        padDown = new Set();
        frame();
        tap(0);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: a D-pad press within the settle half second moves nothing', () => {
        open({ devices: 1, pending: 0 });
        frame();
        tap(15);
        expect(document.activeElement).toBe(button('keep'));
    });

    it('PAIRING-68: an A held when the page loads does nothing until it is let go', () => {
        open({ devices: 1, pending: 0 });
        padDown = new Set([0]); /* held before the page's first read, as at load */
        settle();
        frame();
        frame();
        expect(said()).toBe('');
        padDown = new Set();
        frame();
        tap(0);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it.each([
        ['the window gains focus', () => window.dispatchEvent(new FocusEvent('focus'))],
        ['the page shows again', () => window.dispatchEvent(new Event('pageshow'))],
        ['its tab shows again', () => document.dispatchEvent(new Event('visibilitychange'))],
    ])('PAIRING-68: an A held when %s needs a release first', (_, event) => {
        open({ devices: 1, pending: 0 });
        ready();
        padDown = new Set([15]);
        event();
        settle();
        frame();
        frame();
        expect(document.activeElement).toBe(button('keep'));
        padDown = new Set([0]);
        frame();
        expect(said()).toBe('');
        padDown = new Set();
        frame();
        tap(0);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it.each([
        ['hidden', () => (visibility = 'hidden')],
        ['without the focus', () => (focused = false)],
    ])('PAIRING-68: nothing is read, and nothing answers, while the page is %s', (_, away) => {
        open({ devices: 1, pending: 0 });
        ready();
        const before = reads;
        away();
        tap(0);
        tap(1);
        expect(reads).toBe(before);
        expect(said()).toBe('');
        expect(posts).toEqual([]);
    });

    it('PAIRING-68: a pad listed late with A held does nothing until it lets go', () => {
        open({ devices: 1, pending: 0 });
        padSlots = [false]; /* the browser lists no pad yet */
        padDown = new Set([0]);
        frame();
        settle();
        frame();
        padSlots = [true]; /* listed at last, A still down */
        frame();
        frame();
        expect(said()).toBe('');
        padDown = new Set([0, 15]); /* A with the D-pad right: no reset either */
        frame();
        expect(posts).toEqual([]);
        padDown = new Set();
        frame();
        tap(0);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: a direction and A read in one frame move the focus and press nothing', () => {
        open({ devices: 1, pending: 0 });
        ready();
        padDown = new Set([0, 15]);
        frame();
        expect(document.activeElement).toBe(button('remove'));
        expect(posts).toEqual([]);
        expect(said()).toBe('');
        padDown = new Set([0]); /* A still held from that frame: it does not fire later */
        frame();
        expect(posts).toEqual([]);
    });

    it('PAIRING-68: A and B together keep them', () => {
        open({ devices: 1, pending: 0 });
        ready();
        tap(15);
        tap(0, 1);
        expect(posts).toEqual([]);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: with neither button in focus, A keeps them', () => {
        open({ devices: 1, pending: 0 });
        ready();
        button('keep').blur();
        expect(document.activeElement).toBe(document.body);
        tap(0);
        expect(posts).toEqual([]);
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: a diagonal stick follows its stronger axis', () => {
        open({ devices: 1, pending: 0 });
        ready();
        axes = [0.8, -0.55]; /* mostly right, a little up */
        frame();
        expect(document.activeElement).toBe(button('remove'));
        axes = [0, 0];
        frame();
        button('keep').focus();
        axes = [-0.55, 0.8]; /* mostly down */
        frame();
        expect(document.activeElement).toBe(button('remove'));
    });

    it('PAIRING-68: the pad is found in any slot, past an empty one', () => {
        open({ devices: 1, pending: 0 });
        padSlots = [false, true];
        ready();
        tap(15);
        expect(document.activeElement).toBe(button('remove'));
        tap(0);
        expect(posts).toHaveLength(1);
    });

    it('PAIRING-68: a browser with no gamepad support still works by keys', () => {
        open({ devices: 1, pending: 0 });
        Reflect.deleteProperty(navigator, 'getGamepads');
        frame();
        settle();
        frame();
        press('Escape');
        expect(said()).toBe(`${RESET_WORDS.kept} ${RESET_WORDS.close}`);
    });

    it('PAIRING-68: once answered, it stops polling', () => {
        open({ devices: 1, pending: 0 });
        ready();
        tap(0);
        expect(said()).not.toBe('');
        expect(frames).toEqual([]);
    });
});
