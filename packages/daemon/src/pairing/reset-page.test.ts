// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_MS, RESET_PAGE_CSP, RESET_WORDS, SETTLE_MS, resetPage } from './reset-page.js';

/*
 * The Steam shortcut's Reset page as GNOME Web runs it on the TV (PAIRING-19): the served HTML is
 * put in the test's document and its script run as the browser would, with the keys Steam's
 * desktop configuration sends (arrows, Enter as a click, Escape) and a stand-in `fetch`.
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
    'No screen to open GameSlate on from here, so nothing was opened. The first device to open GameSlate becomes its main device. On this PC, open http://localhost:4310/ in its browser; on another device, open https://gamingpc.local:4310/.';

let posts: { url: string; init: RequestInit | undefined }[] = [];

/** Opens the page for what pairing holds, the reset route answering `answer`. */
function open(
    held: { devices: number; pending: number; pcIsMain?: boolean },
    answer: () => Promise<Response> = () => Promise.resolve(new Response('{}')),
): void {
    posts = [];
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
        [{ devices: 0, pending: 0 }, "This PC's own browser is the main device."],
        [
            { devices: 2, pending: 1 },
            "This PC's own browser is the main device, and 2 devices are paired, and 1 pairing code is waiting.",
        ],
    ])(
        'PAIRING-19, 62: when the PC\'s own browser is the main device, %o still asks, starting a sentence: "%s"',
        (held, sentence) => {
            open({ ...held, pcIsMain: true });
            expect(document.body.textContent).toContain(`${RESET_WORDS.question} ${sentence}`);
            expect(document.getElementById('ask')).not.toBeNull();
            expect(document.activeElement).toBe(button('keep'));
        },
    );

    it("PAIRING-19, 62: with nothing held and the PC's browser not the main device, it asks nothing", () => {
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
