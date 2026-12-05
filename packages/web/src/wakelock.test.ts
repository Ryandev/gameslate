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
        const release = vi.fn(() => Promise.resolve());
        stubWakeLock(() => Promise.resolve({ release }));
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(true);
        lock.disable();
        expect(release).toHaveBeenCalledOnce();
    });

    it('falls back to a playing video when the native lock is refused', async () => {
        stubWakeLock(() => Promise.reject(new Error('NotAllowedError')));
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

    /* Regression: a failed enable() stayed "active", so the retry on the first tap returned true
     * without holding any lock and the UI showed stay-awake on while the screen could sleep. */
    it('a failed enable leaves nothing held, so the next call really retries', async () => {
        const request = vi
            .fn<() => Promise<unknown>>()
            .mockRejectedValueOnce(new Error('NotAllowedError'))
            .mockResolvedValueOnce({ release: () => Promise.resolve() });
        stubWakeLock(request);
        const lock = new ScreenStayAwake();
        expect(await lock.enable()).toBe(false);
        expect(await lock.enable()).toBe(true);
        expect(request).toHaveBeenCalledTimes(2);
    });
});
