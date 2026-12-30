import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import { renderHook } from '../testing/renderHook.js';
import { usePairing } from './usePairing.js';

/* PAIRING-137: the real hook behind Rename. */

const named = (givenName?: string): PairingView => ({
    asker: 'pc',
    devices: [
        {
            id: 'd1',
            name: 'iPad · Safari',
            ...(givenName === undefined ? {} : { givenName }),
            lastSeen: 0,
            connected: false,
            main: true,
        },
    ],
    pending: [],
    main: 'device',
});
const settle = () => act(async () => {});
const bodyOf = (init?: RequestInit): unknown =>
    JSON.parse(typeof init?.body === 'string' ? init.body : '');

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('usePairing rename (PAIRING-137)', () => {
    it('PAIRING-137: posts the id and the name, or the name alone for this device, and shows the answer', async () => {
        const posts: unknown[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                if (init?.method === 'POST') posts.push([url, bodyOf(init)]);
                return Promise.resolve(
                    Response.json(init?.method === 'POST' ? named('Kids') : named()),
                );
            }),
        );
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        await act(async () => {
            expect(await h.result.current.rename('d1', 'Kids')).toBeNull();
        });
        expect(h.result.current.view).toEqual(named('Kids'));
        await act(async () => void (await h.result.current.rename(null, 'Mine')));
        expect(posts).toEqual([
            ['/api/pairing/rename', { id: 'd1', name: 'Kids' }],
            ['/api/pairing/rename', { name: 'Mine' }],
        ]);
        h.unmount();
    });

    it('SETTINGS-845: a refusal resolves the PC’s words and leaves the list and the page’s error alone', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) =>
                Promise.resolve(
                    init?.method === 'POST'
                        ? Response.json({ error: 'Not that name.' }, { status: 400 })
                        : Response.json(named('Kept')),
                ),
            ),
        );
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        let said: string | null = null;
        await act(async () => {
            said = await h.result.current.rename('d1', 'x\ny');
        });
        expect(said).toBe('Not that name.');
        expect(h.result.current.view).toEqual(named('Kept'));
        expect(h.result.current.error).toBeNull();
        h.unmount();
    });

    it('PAIRING-137: a read that began before the name was kept does not bring the old one back', async () => {
        vi.useFakeTimers();
        let answerRead: (r: Response) => void = () => {};
        let reads = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                if (init?.method === 'POST') return Promise.resolve(Response.json(named('Kids')));
                if (reads++ === 0) return Promise.resolve(Response.json(named()));
                return new Promise<Response>(resolve => (answerRead = resolve));
            }),
        );
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        /* the page's timed read goes out, and is still on its way when the name is saved */
        await act(() => vi.advanceTimersByTimeAsync(5000));
        expect(reads).toBe(2);
        await act(async () => void (await h.result.current.rename('d1', 'Kids')));
        await act(() => {
            answerRead(Response.json(named()));
            return Promise.resolve();
        });
        expect(h.result.current.view).toEqual(named('Kids'));
        h.unmount();
    });
});
