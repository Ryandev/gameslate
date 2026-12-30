import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { renderHook } from '../testing/renderHook.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { usePairing } from './usePairing.js';

/* PAIRING-72 (#929, slice C): the app's own claim is not thrown out by its own reads, and only a
 * gate that saw GameSlate with no primary device lets it claim. */

const UNCLAIMED: PairingView = { asker: 'unpaired', hasMain: false };
const CLAIMED: PairingView = {
    asker: 'primary',
    name: 'iPhone · Safari',
    devices: [],
    pending: [],
};
const settle = () => act(async () => {});
const answer = (body: unknown) => new Response(JSON.stringify(body));

afterEach(() => {
    vi.unstubAllGlobals();
});

/** GET /api/pairing answers at once with `view`, unless `holdReads` was called: then each answer
 * waits for `release()`. The claim waits for `answerClaim()`. */
function slowPc(view: PairingView) {
    const held: Array<() => void> = [];
    let hold = false;
    let answerClaim: () => void = () => {};
    const claim = new Promise<void>(resolve => {
        answerClaim = resolve;
    });
    const calls: string[] = [];
    const bodies: unknown[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (url === '/api/pairing/claim') bodies.push(init?.body);
            if (url === '/api/pairing/claim') return claim.then(() => answer(CLAIMED));
            if (!hold) return Promise.resolve(answer(view));
            return new Promise<Response>(resolve => held.push(() => resolve(answer(view))));
        }),
    );
    return {
        calls,
        bodies,
        answerClaim: () => answerClaim(),
        holdReads: () => {
            hold = true;
        },
        release: () => held.splice(0).forEach(r => r()),
    };
}

describe('the first claim, under an open page (PAIRING-72)', () => {
    it.each([
        [0, false],
        [5, true],
    ])(
        'PAIRING-124: with %s touch points the claim posts touch: %s and nothing else',
        async (points, touch) => {
            vi.stubGlobal('navigator', { ...navigator, maxTouchPoints: points });
            const pc = slowPc(UNCLAIMED);
            renderHook(() =>
                usePairing('connecting', 0, true, { onUnpaired: vi.fn(), mayClaim: true }),
            );
            await settle();
            expect(pc.bodies).toEqual([JSON.stringify({ touch })]);
        },
    );

    it('PAIRING-72: a read that begins while the first claim is on its way never sends the page away, and the claim stands', async () => {
        const pc = slowPc(UNCLAIMED);
        const left = vi.fn();
        let conn: ConnStatus = 'connecting';
        const h = renderHook(() => usePairing(conn, 0, true, { onUnpaired: left, mayClaim: true }));
        await settle();
        expect(pc.calls).toEqual(['GET /api/pairing', 'POST /api/pairing/claim']);
        /* the socket goes live, then closes, before the claim is answered */
        conn = 'live';
        h.rerender();
        await settle();
        conn = 'offline';
        h.rerender();
        await settle();
        expect(left).not.toHaveBeenCalled();
        pc.answerClaim();
        await settle();
        expect(left).not.toHaveBeenCalled();
        expect(h.result.current.view).toEqual(CLAIMED);
        h.unmount();
    });

    it('PAIRING-72: a read begun before the claim was answered is ignored when its answer lands after', async () => {
        const pc = slowPc(UNCLAIMED);
        const left = vi.fn();
        let conn: ConnStatus = 'connecting';
        const h = renderHook(() => usePairing(conn, 0, true, { onUnpaired: left, mayClaim: true }));
        await settle();
        pc.holdReads();
        conn = 'live';
        h.rerender();
        await settle();
        pc.answerClaim();
        await settle();
        pc.release();
        await settle();
        expect(left).not.toHaveBeenCalled();
        expect(h.result.current.view).toEqual(CLAIMED);
        h.unmount();
    });

    it('PAIRING-72: a gate whose own read did not see no primary device lets no claim go: the page is sent to the unpaired page', async () => {
        const pc = slowPc(UNCLAIMED);
        const left = vi.fn();
        const h = renderHook(() =>
            usePairing('live', 0, true, { onUnpaired: left, mayClaim: false }),
        );
        await settle();
        expect(pc.calls).toEqual(['GET /api/pairing']);
        expect(left).toHaveBeenCalledWith(false);
        h.unmount();
    });

    it("PAIRING-72: the PC's own page claims whatever its gate read", async () => {
        const pc = slowPc({ asker: 'pc', devices: [], pending: [], main: 'none' });
        const h = renderHook(() =>
            usePairing('live', 0, true, { onUnpaired: vi.fn(), mayClaim: false }),
        );
        await settle();
        expect(pc.calls).toContain('POST /api/pairing/claim');
        h.unmount();
    });
});
