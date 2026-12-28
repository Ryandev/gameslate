import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { permissionRefusals, usePermissions } from './usePermissions.js';

/* What the Permissions page keeps across leaving it (docs/specs/settings.md, SETTINGS-674,
 * SETTINGS-675): a refusal is the page's, and a list read from before a change is never shown
 * after it. */

const FAKE = {
    toFake: [
        'setTimeout' as const,
        'clearTimeout' as const,
        'setInterval' as const,
        'clearInterval' as const,
    ],
};

interface Pending {
    method: string;
    url: string;
    settle: () => void;
}
let pending: Pending[] = [];
/* what the PC holds: a read answers with what it held when the read began */
let held = 'before';
let refused = new Set<string>();

function pc() {
    pending = [];
    held = 'before';
    refused = new Set();
    permissionRefusals.forgetAll();
    vi.stubGlobal(
        'fetch',
        vi.fn(
            (url: string, init?: RequestInit) =>
                new Promise<Response>(resolve => {
                    const method = init?.method ?? 'GET';
                    const sentAt = held;
                    const gameId =
                        (typeof init?.body === 'string' ? init.body : '').match(
                            /"gameId":"([^"]*)"/,
                        )?.[1] ?? '';
                    const settle = () => {
                        if (method === 'POST' && refused.has(gameId)) {
                            resolve(
                                new Response(JSON.stringify({ error: `no to ${gameId}` }), {
                                    status: 409,
                                }),
                            );
                            return;
                        }
                        if (method === 'POST') held = 'after';
                        const problem = method === 'POST' ? held : sentAt;
                        resolve(new Response(JSON.stringify({ problem, games: [] })));
                    };
                    pending.push({ method, url, settle });
                }),
        ),
    );
}
const settle = (method: string) =>
    act(async () => {
        pending
            .splice(
                pending.findIndex(p => p.method === method),
                1,
            )[0]
            ?.settle();
        await vi.advanceTimersByTimeAsync(0);
    });
const later = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

afterEach(async () => {
    /* a read answered can start the next one: until the PC has nothing left unanswered */
    for (let i = 0; i < 10 && pending.length > 0; i += 1) {
        await act(async () => {
            for (const p of pending.splice(0)) p.settle();
            await vi.advanceTimersByTimeAsync(0);
        });
    }
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('what the Permissions page keeps across leaving it', () => {
    it('SETTINGS-674: a refusal that comes after the page was left is said when the page returns', async () => {
        vi.useFakeTimers(FAKE);
        pc();
        refused.add('oot');
        const first = renderHook(() => usePermissions(true));
        await later(0);
        await settle('GET');
        act(() => first.result.current.change({ route: 'read', gameId: 'oot', on: false }));
        first.unmount();
        await settle('POST');
        await later(0);
        const back = renderHook(() => usePermissions(true));
        await later(0);
        expect(back.result.current.error).toContain('no to oot');
        back.unmount();
    });

    it('SETTINGS-674: another control’s success does not take a refusal away; its own success does', async () => {
        vi.useFakeTimers(FAKE);
        pc();
        refused.add('oot');
        const { result, unmount } = renderHook(() => usePermissions(true));
        await later(0);
        await settle('GET');
        act(() => result.current.change({ route: 'read', gameId: 'oot', on: false }));
        await settle('POST');
        await later(0);
        expect(result.current.error).toContain('no to oot');
        act(() => result.current.change({ route: 'read', gameId: 'mm', on: false }));
        await settle('POST');
        await later(0);
        expect(result.current.error).toContain('no to oot');
        refused.delete('oot');
        act(() => result.current.change({ route: 'read', gameId: 'oot', on: false }));
        await settle('POST');
        await later(0);
        expect(result.current.error).toBeNull();
        unmount();
    });

    it('SETTINGS-675: a page opened after a change is not given a read that began before it', async () => {
        vi.useFakeTimers(FAKE);
        pc();
        const first = renderHook(() => usePermissions(true));
        await later(0);
        /* the page's own read is still going when the change is made and the page is left */
        act(() => first.result.current.change({ route: 'read', gameId: 'oot', on: false }));
        await settle('POST');
        await later(0);
        first.unmount();
        const back = renderHook(() => usePermissions(true));
        await later(0);
        await settle('GET');
        await later(0);
        /* the read that began before the change answers: what it says is not shown, and the page
         * reads again at once instead of waiting for its next poll */
        expect(back.result.current.data?.problem).not.toBe('before');
        expect(pending.some(p => p.method === 'GET')).toBe(true);
        await settle('GET');
        await later(0);
        expect(back.result.current.data?.problem).toBe('after');
        back.unmount();
    });
});
