import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { renderHook } from '../testing/renderHook.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { mayChangeOf, usePairing } from './usePairing.js';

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
        const onPc = renderHook(() => usePairing('live', 0));
        await settle();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10_000);
        });
        expect(pc.filter(c => c === 'GET /api/pairing').length).toBeGreaterThanOrEqual(3);
        onPc.unmount();
        const device = stubPc(() => ({ asker: 'unpaired' }));
        const other = renderHook(() => usePairing('live', 0));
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
        const h = renderHook(() => usePairing('live', 0));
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
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        act(() => h.result.current.add());
        await settle();
        expect(h.result.current.code).not.toBeNull();
        act(() => h.result.current.reset());
        await settle();
        expect(h.result.current.code).toBeNull();
        h.unmount();
    });

    /* the pairing review (2026-12-18): a removed device kept its buttons until Settings was
     * opened again, and the PC refused each one */
    it('PAIRING-40: a device removed while Settings is open asks again when its connection comes back, and may change nothing', async () => {
        let paired = true;
        const calls = stubPc(() =>
            paired ? { asker: 'paired', name: 'iPad · Safari' } : { asker: 'unpaired' },
        );
        let conn: ConnStatus = 'live';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        expect(mayChangeOf(h.result.current.view)).toBe(true);
        /* Remove: the PC forgets the device and closes its live connection, which comes back */
        paired = false;
        conn = 'offline';
        h.rerender();
        await settle();
        conn = 'connecting';
        h.rerender();
        await settle();
        expect(calls).toEqual(['GET /api/pairing']);
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls).toEqual(['GET /api/pairing', 'GET /api/pairing']);
        expect(h.result.current.view).toEqual({ asker: 'unpaired' });
        expect(mayChangeOf(h.result.current.view)).toBe(false);
        h.unmount();
    });

    it('PAIRING-40: asks on opening even before the connection is live, and not again until it comes back', async () => {
        const calls = stubPc(() => ({ asker: 'unpaired' }));
        let conn: ConnStatus = 'connecting';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        expect(calls).toEqual(['GET /api/pairing']);
        expect(h.result.current.view).toEqual({ asker: 'unpaired' });
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls).toEqual(['GET /api/pairing', 'GET /api/pairing']);
        h.unmount();
    });

    it('PAIRING-40: asks again when a link pairs this page, with the connection untouched', async () => {
        let isPaired = false;
        const calls = stubPc(() =>
            isPaired ? { asker: 'paired', name: 'iPad · Safari' } : { asker: 'unpaired' },
        );
        let paired = 0;
        const h = renderHook(() => usePairing('live', paired));
        await settle();
        expect(mayChangeOf(h.result.current.view)).toBe(false);
        isPaired = true;
        paired = 1;
        h.rerender();
        await settle();
        expect(calls).toEqual(['GET /api/pairing', 'GET /api/pairing']);
        expect(mayChangeOf(h.result.current.view)).toBe(true);
        h.unmount();
    });

    it('PAIRING-40: a re-read that fails leaves the page unknown, offering no change on the old answer', async () => {
        let down = false;
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                down
                    ? Promise.reject(new TypeError('Failed to fetch'))
                    : Promise.resolve(
                          new Response(JSON.stringify({ asker: 'paired', name: 'iPad · Safari' }), {
                              status: 200,
                          }),
                      ),
            ),
        );
        let conn: ConnStatus = 'live';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        expect(mayChangeOf(h.result.current.view)).toBe(true);
        down = true;
        conn = 'offline';
        h.rerender();
        conn = 'live';
        h.rerender();
        await settle();
        expect(mayChangeOf(h.result.current.view)).toBeUndefined();
        expect(h.result.current.error).toBe('Failed to fetch');
        h.unmount();
    });

    it("says an answer it can't read, never taking it as a view", async () => {
        stubPc(() => ({ asker: 'someone' }));
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        expect(h.result.current.view).toBeUndefined();
        expect(h.result.current.error).not.toBeNull();
        h.unmount();
    });
});
