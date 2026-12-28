// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScreenStayAwake } from './wakelock.js';

const stubWakeLock = (request: () => Promise<unknown>) =>
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });

describe('ScreenStayAwake', () => {
    afterEach(() => {
        Reflect.deleteProperty(navigator, 'wakeLock');
        vi.restoreAllMocks();
        document.body.innerHTML = '';
    });

    it('uses the native lock and releases it on disable', async () => {
        const sentinel = new FakeSentinel();
        stubWakeLock(() => Promise.resolve(sentinel));
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(true);
        lock.disable();
        expect(sentinel.release).toHaveBeenCalledOnce();
    });

    it('plays a video where the browser has no lock to ask for (plain http)', async () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
            value: () => ({}),
            configurable: true,
        });
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(true);
        expect(document.querySelectorAll('video')).toHaveLength(1);
        lock.disable();
        expect(document.querySelectorAll('video')).toHaveLength(0);
        Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
    });

    /* Regression, on the maintainer's iPad (2026-12-28): Safari refuses until a tap but plays a silent
     * video without one, so the video read as held, no tap asked again, and the screen went off. */
    it('SETTINGS-369: a refused lock is not held, though a silent video would play, and the next call asks again', async () => {
        const request = vi
            .fn<() => Promise<unknown>>()
            .mockRejectedValueOnce(new Error('NotAllowedError'))
            .mockResolvedValueOnce(new FakeSentinel());
        stubWakeLock(request);
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
            value: () => ({}),
            configurable: true,
        });
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(false);
        expect(lock.holding()).toBe(false);
        expect(document.querySelectorAll('video')).toHaveLength(0);
        expect(await lock.enable()).toBe(true);
        expect(request).toHaveBeenCalledTimes(2);
        lock.disable();
        Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
    });

    /* Regression: a failed enable() stayed "active", so the retry on the first tap returned true
     * without holding any lock and the UI showed stay-awake on while the screen could sleep. */
    it('a failed enable leaves nothing held, so the next call really retries', async () => {
        const request = vi
            .fn<() => Promise<unknown>>()
            .mockRejectedValueOnce(new Error('NotAllowedError'))
            .mockResolvedValueOnce(new FakeSentinel());
        stubWakeLock(request);
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(false);
        expect(await lock.enable()).toBe(true);
        expect(request).toHaveBeenCalledTimes(2);
    });
});

/* A fake sentinel: the browser lets it go (hidden page, low battery) by firing "release". */
class FakeSentinel extends EventTarget {
    released = false;
    release = vi.fn(() => {
        this.released = true;
        return Promise.resolve();
    });
    drop() {
        this.released = true;
        this.dispatchEvent(new Event('release'));
    }
}

const setVisibility = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
};
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const stubSentinels = () => {
    const sentinels: FakeSentinel[] = [];
    stubWakeLock(() => {
        const s = new FakeSentinel();
        sentinels.push(s);
        return Promise.resolve(s);
    });
    return sentinels;
};

describe('SETTINGS-362: the lock is taken again', () => {
    afterEach(() => {
        Reflect.deleteProperty(navigator, 'wakeLock');
        Reflect.deleteProperty(document, 'visibilityState');
        vi.restoreAllMocks();
        document.body.innerHTML = '';
    });

    it('asks again when the page comes back into view after the browser let go', async () => {
        const sentinels = stubSentinels();
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(true);
        setVisibility('hidden');
        sentinels[0]?.drop();
        expect(lock.holding()).toBe(false);
        setVisibility('visible');
        await settle();
        expect(sentinels).toHaveLength(2);
        expect(lock.holding()).toBe(true);
        lock.disable();
    });

    it('asks again when the browser lets go while the page is in view', async () => {
        const sentinels = stubSentinels();
        const lock = new ScreenStayAwake();
        await lock.enable();
        sentinels[0]?.drop();
        await settle();
        expect(sentinels).toHaveLength(2);
        expect(lock.holding()).toBe(true);
        lock.disable();
    });

    it('plays the plain-http video again if it stopped', async () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
            value: () => ({}),
            configurable: true,
        });
        const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
        const lock = new ScreenStayAwake();
        await lock.enable();
        document.querySelector('video')?.dispatchEvent(new Event('pause'));
        expect(lock.holding()).toBe(false);
        setVisibility('visible');
        await settle();
        expect(play).toHaveBeenCalledTimes(2);
        expect(document.querySelectorAll('video')).toHaveLength(1);
        expect(lock.holding()).toBe(true);
        lock.disable();
        Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
    });

    it('SETTINGS-365: after disable, coming into view takes no lock', async () => {
        const sentinels = stubSentinels();
        const lock = new ScreenStayAwake();
        await lock.enable();
        lock.disable();
        setVisibility('visible');
        await settle();
        expect(sentinels).toHaveLength(1);
    });

    it('reports a change of what is held', async () => {
        const sentinels = stubSentinels();
        const seen: boolean[] = [];
        const lock = new ScreenStayAwake(held => seen.push(held));
        await lock.enable();
        setVisibility('hidden');
        sentinels[0]?.drop();
        expect(seen.at(-1)).toBe(false);
        lock.disable();
    });
});
