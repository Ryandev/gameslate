// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStage } from '../packages/web/src/demo/stage.js';
import { placeApp, sayingWhatShows, type StagePage } from '../tools/site/open-app.mjs';

/* The demo page as the picture tool opens it (docs/specs/site.md): the page's own stage code, in this window. */
const ROOM_MS = 20_000;
const SIZE = { width: 390, height: 844 };
const root = document.documentElement;

const page: StagePage = {
    locator: selector => ({
        waitFor: ({ timeout }) =>
            vi.waitFor(() => expect(document.querySelector(selector)).not.toBeNull(), { timeout }),
    }),
    evaluate: (fn, arg) => Promise.resolve(fn(arg)),
};
/* a message is delivered in a turn of its own */
const turns = () => new Promise(resolve => setTimeout(resolve, 50));

let listening = new AbortController();
beforeEach(() => {
    for (const said of ['stage', 'app', 'game']) delete root.dataset[said];
    document.body.innerHTML = '<div id="app"></div>';
    /* the stage listens for as long as its page lives: here, a test */
    listening = new AbortController();
    const listen = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
        (type: string, heard: EventListenerOrEventListenerObject) =>
            listen(type, heard, { signal: listening.signal }),
    );
    /* jsdom leaves out who sent a message and from where, which a browser says */
    vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
        const { origin } = window.location;
        setTimeout(() =>
            window.dispatchEvent(new MessageEvent('message', { data, origin, source: window })),
        );
    });
});
afterEach(() => {
    listening.abort();
    vi.restoreAllMocks();
});

describe('the page the front page’s pictures are taken of', () => {
    it('SITE-39: takes its layout though it listens long after it has loaded', async () => {
        const placing = placeApp(page, SIZE, ROOM_MS);
        await turns();
        expect(root.dataset.stage).toBeUndefined();
        startStage({});
        await placing;
        await vi.waitFor(() => expect(root.dataset.stage).toBe('placed'), { timeout: ROOM_MS });
        expect(root.style.getPropertyValue('--app-width')).toBe('390px');
        expect(root.style.getPropertyValue('--app-height')).toBe('844px');
    });

    it('SITE-39: takes it as well when it listened first', async () => {
        startStage({});
        await placeApp(page, SIZE, ROOM_MS);
        await vi.waitFor(() => expect(root.dataset.stage).toBe('placed'), { timeout: ROOM_MS });
    });

    it('SITE-40: a wait that runs out says what for, how far the page was and its words', async () => {
        root.dataset.stage = 'placed';
        root.dataset.app = 'drawing';
        document.body.innerHTML = '<p>Building\n the map</p>';
        const cause = new Error('Timeout 210000ms exceeded.');
        const failed = sayingWhatShows(page, '"E1M1"', Promise.reject(cause));
        await expect(failed).rejects.toMatchObject({
            message:
                'waited for "E1M1": stage placed, app drawing, game unknown; it showed: Building the map',
            cause,
        });
    });

    it('SITE-40: a page that can’t be asked doesn’t hide the first failure', async () => {
        const cause = new Error('Timeout');
        const gone = { evaluate: () => Promise.reject(new Error('page closed')) };
        const failed = sayingWhatShows(gone, 'the map', Promise.reject(cause));
        await expect(failed).rejects.toMatchObject({
            message: "waited for the map: the page couldn't be asked: Error: page closed",
            cause,
        });
    });

    it('SITE-40: a page that never answers is given up on', async () => {
        vi.useFakeTimers();
        try {
            const stuck = { evaluate: () => new Promise<never>(() => {}) };
            const failed = sayingWhatShows(stuck, 'the map', Promise.reject(new Error('Timeout')));
            const said = expect(failed).rejects.toThrow("the page didn't answer in 10 s");
            await vi.advanceTimersByTimeAsync(10_000);
            await said;
        } finally {
            vi.useRealTimers();
        }
    });

    it('SITE-40: a wait that ends well is left alone', async () => {
        await expect(sayingWhatShows(page, 'x', Promise.resolve(3))).resolves.toBe(3);
    });
});
