// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { needsAwakeClip } from './awake-clip.js';
import { ScreenStayAwake } from './wakelock.js';

const define = (target: object, name: string, value: unknown) =>
    Object.defineProperty(target, name, { value, configurable: true, writable: true });

const sentinel = () =>
    Object.assign(new EventTarget(), { released: false, release: vi.fn(() => Promise.resolve()) });

/* An iPad on 16.7 opened from its icon: the lock is granted, the screen sleeps all the same. */
describe('SETTINGS-631: iPads and iPhones before 18.4', () => {
    let tapped = false;
    let paused = true;
    const request = vi.fn(() => Promise.resolve(sentinel()));

    beforeEach(() => {
        tapped = false;
        paused = true;
        request.mockClear();
        define(navigator, 'standalone', true);
        define(navigator, 'wakeLock', { request });
        define(navigator, 'audioSession', { type: 'auto' });
        vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(() => paused);
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => {
            if (!tapped) return Promise.reject(new Error('NotAllowedError'));
            paused = false;
            return Promise.resolve();
        });
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {
            paused = true;
        });
    });

    afterEach(() => {
        for (const name of ['standalone', 'wakeLock', 'audioSession'])
            Reflect.deleteProperty(navigator, name);
        Reflect.deleteProperty(window, 'cookieStore');
        vi.restoreAllMocks();
        document.body.innerHTML = '';
    });

    const clip = () => {
        const video = document.querySelector('video');
        if (!video) throw new Error('no clip on the page');
        return video;
    };

    it('is every one of them, in a tab too, and no other device', () => {
        expect(needsAwakeClip()).toBe(true);
        define(navigator, 'standalone', false);
        expect(needsAwakeClip()).toBe(true);
        define(window, 'cookieStore', {});
        expect(needsAwakeClip()).toBe(false);
        Reflect.deleteProperty(window, 'cookieStore');
        Reflect.deleteProperty(navigator, 'standalone');
        expect(needsAwakeClip()).toBe(false);
    });

    it('a granted lock is not taken for held: the first tap starts the clip, and that is', async () => {
        const seen: boolean[] = [];
        const lock = new ScreenStayAwake(held => seen.push(held));
        expect(await lock.enable()).toBe(false);
        expect(request).toHaveBeenCalled();
        expect(lock.holding()).toBe(false);
        tapped = true;
        expect(await lock.enable()).toBe(true);
        expect(lock.holding()).toBe(true);
        expect(seen.at(-1)).toBe(true);
        lock.disable();
        expect(lock.holding()).toBe(false);
        expect(document.querySelectorAll('video')).toHaveLength(0);
    });

    it('a tap plays the clip itself while an earlier refusal is still on its way', async () => {
        const lock = new ScreenStayAwake();
        const early = lock.enable();
        tapped = true;
        const tap = lock.enable();
        expect(await early).toBe(false);
        expect(await tap).toBe(true);
        expect(lock.holding()).toBe(true);
        lock.disable();
    });

    it('the clip is what Safari counts: sound on, no loop, back to the start before its end', async () => {
        tapped = true;
        const lock = new ScreenStayAwake();
        await lock.enable();
        const video = clip();
        expect([video.muted, video.volume, video.loop]).toEqual([false, 1, false]);
        expect(Reflect.get(Reflect.get(navigator, 'audioSession'), 'type')).toBe('ambient');
        define(video, 'duration', 20);
        video.currentTime = 9;
        video.dispatchEvent(new Event('timeupdate'));
        expect(video.currentTime).toBe(9);
        video.currentTime = 11;
        video.dispatchEvent(new Event('timeupdate'));
        expect(video.currentTime).toBe(0);
        lock.disable();
    });

    it('stopped by the system it is not held, and coming back into view plays it again', async () => {
        tapped = true;
        const seen: boolean[] = [];
        const lock = new ScreenStayAwake(held => seen.push(held));
        await lock.enable();
        paused = true;
        clip().dispatchEvent(new Event('pause'));
        expect(lock.holding()).toBe(false);
        expect(seen.at(-1)).toBe(false);
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => expect(lock.holding()).toBe(true));
        lock.disable();
    });

    it('turned off while the clip is starting, nothing is left playing', async () => {
        tapped = true;
        const lock = new ScreenStayAwake();
        const starting = lock.enable();
        lock.disable();
        expect(await starting).toBe(false);
        expect(lock.holding()).toBe(false);
        expect(document.querySelectorAll('video')).toHaveLength(0);
    });
});
