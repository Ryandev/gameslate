import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { renderHook } from '../testing/renderHook.js';
import { usePairing } from './usePairing.js';

/* PAIRING-79: the real hook behind Make main. */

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
    it('PAIRING-79: a 200 posts the id to /api/pairing/main, shows the answer and resolves null', async () => {
        const posts = stubPc({ status: 200, body: AFTER });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        let said: string | null = 'unset';
        await act(async () => {
            said = await h.result.current.makeMain('new');
        });
        expect(posts).toEqual([{ url: '/api/pairing/main', body: { id: 'new' } }]);
        expect(said).toBeNull();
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
            let said: string | null = null;
            await act(async () => {
                said = await h.result.current.makeMain('new');
            });
            expect(said).toBe(words);
            expect(h.result.current.view).toEqual(BEFORE);
            expect(h.result.current.error).toBeNull();
            h.unmount();
        },
    );
});
