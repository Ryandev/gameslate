import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { renderHook } from '../testing/renderHook.js';
import { usePairing } from './usePairing.js';

const CODE = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 300,
};
const pcWith = (pending: string[]): PairingView => ({
    asker: 'pc',
    devices: [],
    pending: pending.map(id => ({ id, expiresInS: 120 })),
});

/** A PC that answers GET /api/pairing with `view()` and each POST as `posts` says. */
function stubPc(view: () => unknown, posts: Record<string, () => unknown> = {}) {
    const calls: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            const body = init?.method === 'POST' ? posts[url]?.() : view();
            return Promise.resolve(new Response(JSON.stringify(body ?? null), { status: 200 }));
        }),
    );
    return calls;
}

const settle = () => act(async () => {});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('usePairing', () => {
    it('PAIRING-13: the PC asks again every few seconds; another device asks once', async () => {
        vi.useFakeTimers();
        const pc = stubPc(() => pcWith([]));
        const onPc = renderHook(() => usePairing());
        await settle();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10_000);
        });
        expect(pc.filter(c => c === 'GET /api/pairing').length).toBeGreaterThanOrEqual(3);
        onPc.unmount();
        const device = stubPc(() => ({ asker: 'unpaired' }));
        const other = renderHook(() => usePairing());
        await settle();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10_000);
        });
        expect(device).toEqual(['GET /api/pairing']);
        other.unmount();
    });

    it("PAIRING-11: Add a device shows the code until it's spent, cancelled or expired", async () => {
        let pending = ['c1'];
        stubPc(() => pcWith(pending), {
            '/api/pairing/add': () => CODE,
            '/api/pairing/cancel': () => {
                pending = [];
                return pcWith(pending);
            },
        });
        const h = renderHook(() => usePairing());
        await settle();
        act(() => h.result.current.add());
        await settle();
        expect(h.result.current.code).toEqual(CODE);
        act(() => h.result.current.cancel('c1'));
        await settle();
        expect(h.result.current.code).toBeNull();
        h.unmount();
    });

    it('PAIRING-18: Reset takes the code off the screen', async () => {
        let pending = ['c1'];
        stubPc(() => pcWith(pending), {
            '/api/pairing/add': () => CODE,
            '/api/pairing/reset': () => {
                pending = [];
                return pcWith(pending);
            },
        });
        const h = renderHook(() => usePairing());
        await settle();
        act(() => h.result.current.add());
        await settle();
        expect(h.result.current.code).not.toBeNull();
        act(() => h.result.current.reset());
        await settle();
        expect(h.result.current.code).toBeNull();
        h.unmount();
    });

    it("says an answer it can't read, never taking it as a view", async () => {
        stubPc(() => ({ asker: 'someone' }));
        const h = renderHook(() => usePairing());
        await settle();
        expect(h.result.current.view).toBeUndefined();
        expect(h.result.current.error).not.toBeNull();
        h.unmount();
    });
});
