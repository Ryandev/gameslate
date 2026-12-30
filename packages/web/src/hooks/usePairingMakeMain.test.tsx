import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import { renderHook } from '../testing/renderHook.js';
import { usePairing, type MakeMainResult } from './usePairing.js';

/* PAIRING-79: the real hook behind Make primary. */

const dev = (id: string, main: boolean) => ({
    id,
    name: 'iPad · Safari',
    lastSeen: 0,
    connected: false,
    main,
});
const BEFORE: PairingView = {
    asker: 'pc',
    devices: [dev('old', true), dev('new', false)],
    pending: [],
    main: 'device',
};
const AFTER: PairingView = { ...BEFORE, devices: [dev('old', false), dev('new', true)] };

/** A PC whose GET answers `BEFORE` and whose POST /api/pairing/main answers `answer`. */
function stubPc(answer: { status: number; body: unknown }) {
    const posts: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return Promise.resolve(Response.json(BEFORE));
            posts.push({ url, body: JSON.parse(typeof init.body === 'string' ? init.body : '') });
            return Promise.resolve(Response.json(answer.body, { status: answer.status }));
        }),
    );
    return posts;
}
const settle = () => act(async () => {});

afterEach(() => vi.unstubAllGlobals());

describe('usePairing makeMain (PAIRING-79)', () => {
    it('PAIRING-79, 111: a 200 posts the id to /api/pairing/main, shows the answer’s view and resolves who the primary device was', async () => {
        const posts = stubPc({
            status: 200,
            body: { view: AFTER, before: { id: 'old', name: 'iPad · Safari' } },
        });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        let result: MakeMainResult | null = null;
        await act(async () => {
            result = await h.result.current.makeMain('new');
        });
        expect(posts).toEqual([{ url: '/api/pairing/main', body: { id: 'new' } }]);
        expect(result).toEqual({ kind: 'made', before: { id: 'old', name: 'iPad · Safari' } });
        expect(h.result.current.view).toEqual(AFTER);
        h.unmount();
    });

    it.each([
        [404, "That device isn't paired any more."],
        [500, "The PC couldn't save that."],
    ])(
        "PAIRING-79: a %i resolves the PC's words, leaves the view and the page's error alone",
        async (status, words) => {
            stubPc({ status, body: { error: words } });
            const h = renderHook(() => usePairing('live', 0));
            await settle();
            let result: MakeMainResult | null = null;
            await act(async () => {
                result = await h.result.current.makeMain('new');
            });
            expect(result).toEqual({ kind: 'refused', said: words });
            expect(h.result.current.view).toEqual(BEFORE);
            expect(h.result.current.error).toBeNull();
            h.unmount();
        },
    );
});
