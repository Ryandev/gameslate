// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import type { PanelId } from '../settings/appConfig.js';
import { useStayAwake } from './useStayAwake.js';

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

const TWO: readonly PanelId[] = ['map', 'inventory'];
const MAP_ONLY: readonly PanelId[] = ['map'];
const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 0)));
const tap = () =>
    act(() => {
        window.dispatchEvent(new Event('pointerdown'));
    });
const setVisibility = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
};

let request: ReturnType<typeof vi.fn<() => Promise<FakeSentinel>>>;
let sentinels: FakeSentinel[];
beforeEach(() => {
    localStorage.clear();
    sentinels = [];
    request = vi.fn(() => {
        const s = new FakeSentinel();
        sentinels.push(s);
        return Promise.resolve(s);
    });
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
});
afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    Reflect.deleteProperty(document, 'visibilityState');
    document.body.innerHTML = '';
});

describe('SETTINGS-361: the choice is remembered', () => {
    it('is on again after a reload, with no visit to Settings', async () => {
        const first = renderHook(() => useStayAwake(TWO));
        act(() => first.result.current.toggleStayAwake());
        await settle();
        expect(first.result.current.stayAwakeOn).toBe(true);
        first.unmount();
        request.mockClear();

        const reloaded = renderHook(() => useStayAwake(TWO));
        await settle();
        expect(reloaded.result.current.stayAwakeOn).toBe(true);
        expect(request).toHaveBeenCalledOnce();
        expect(reloaded.result.current.stayAwakeHeld).toBe(true);
        reloaded.unmount();
    });

    it('a refused lock is retried on a tap (SETTINGS-361), and not called held meanwhile (SETTINGS-363)', async () => {
        localStorage.setItem(STORAGE_KEYS.stayAwake, 'true');
        request.mockRejectedValueOnce(new Error('NotAllowedError'));
        const h = renderHook(() => useStayAwake(TWO));
        await settle();
        expect(h.result.current.stayAwakeOn).toBe(true);
        expect(h.result.current.stayAwakeHeld).toBe(false);
        tap();
        await settle();
        expect(h.result.current.stayAwakeHeld).toBe(true);
        h.unmount();
    });
});

describe('SETTINGS-362: taken again by the hook', () => {
    it('hidden then shown asks again, and the switch never claims a lock it lost', async () => {
        localStorage.setItem(STORAGE_KEYS.stayAwake, 'true');
        const h = renderHook(() => useStayAwake(TWO));
        await settle();
        setVisibility('hidden');
        act(() => sentinels[0]?.drop());
        expect(h.result.current.stayAwakeHeld).toBe(false);
        setVisibility('visible');
        await settle();
        expect(request).toHaveBeenCalledTimes(2);
        expect(h.result.current.stayAwakeHeld).toBe(true);
        h.unmount();
    });

    it('released while in view asks again', async () => {
        localStorage.setItem(STORAGE_KEYS.stayAwake, 'true');
        const h = renderHook(() => useStayAwake(TWO));
        await settle();
        act(() => sentinels[0]?.drop());
        await settle();
        expect(request).toHaveBeenCalledTimes(2);
        h.unmount();
    });
});

describe('SETTINGS-364: off stays off', () => {
    it('a saved off holds on a page that shows only the Map', async () => {
        localStorage.setItem(STORAGE_KEYS.stayAwake, 'false');
        const h = renderHook(() => useStayAwake(MAP_ONLY));
        await settle();
        tap();
        await settle();
        expect(h.result.current.stayAwakeOn).toBe(false);
        expect(request).not.toHaveBeenCalled();
        h.unmount();
    });

    it('with nothing chosen, a Map-only page turns it on', async () => {
        const h = renderHook(() => useStayAwake(MAP_ONLY));
        await settle();
        expect(h.result.current.stayAwakeOn).toBe(true);
        expect(request).toHaveBeenCalledOnce();
        h.unmount();
    });

    it('SETTINGS-365: turning it off lets go, and later views and taps take nothing', async () => {
        localStorage.setItem(STORAGE_KEYS.stayAwake, 'true');
        const h = renderHook(() => useStayAwake(MAP_ONLY));
        await settle();
        act(() => h.result.current.toggleStayAwake());
        await settle();
        expect(sentinels[0]?.release).toHaveBeenCalled();
        expect(localStorage.getItem(STORAGE_KEYS.stayAwake)).toBe('false');
        setVisibility('visible');
        tap();
        await settle();
        expect(request).toHaveBeenCalledOnce();
        expect(h.result.current.stayAwakeHeld).toBe(false);
        h.unmount();
    });

    it('SETTINGS-366: an unreadable saved choice counts as not chosen', async () => {
        localStorage.setItem(STORAGE_KEYS.stayAwake, '"maybe"');
        const h = renderHook(() => useStayAwake(TWO));
        await settle();
        expect(h.result.current.stayAwakeOn).toBe(false);
        h.unmount();
    });

    it('SETTINGS-361: a touch counts on its release (pointerup, click), where a browser takes it as a gesture', async () => {
        request.mockRejectedValueOnce(new Error('NotAllowedError'));
        localStorage.setItem('gameslate.stayAwake', 'true');
        const h = renderHook(() => useStayAwake(TWO));
        await settle();
        expect(h.result.current.stayAwakeHeld).toBe(false);
        act(() => {
            window.dispatchEvent(new Event('pointerup'));
        });
        await settle();
        expect(h.result.current.stayAwakeHeld).toBe(true);
    });
});
