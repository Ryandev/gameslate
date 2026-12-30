import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { renderHook } from '../testing/renderHook.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { ASK_AGAIN_MS, NO_ANSWER, UNREADABLE } from './pairingRequests.js';
import { mayChangeOf, RESET_NO_ANSWER, usePairing } from './usePairing.js';

const CODE = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '1234 5678',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 300,
};
const pcWith = (pending: string[]): PairingView => ({
    asker: 'pc',
    devices: [],
    pending: pending.map(id => ({ id, expiresInS: 120 })),
    main: 'pc',
});

/** A PC that answers GET /api/pairing with `view()` and each POST as `posts` says, with `status`
 * when it names one. */
function stubPc(
    view: () => unknown,
    posts: Record<string, () => unknown> = {},
    status: Record<string, number> = {},
) {
    const calls: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            const body = init?.method === 'POST' ? posts[url]?.() : view();
            return Promise.resolve(
                new Response(JSON.stringify(body ?? null), { status: status[url] ?? 200 }),
            );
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
        const device = stubPc(() => ({ asker: 'unpaired', hasMain: true }));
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

    it('PAIRING-142: Make a new code shows the new one, then cancels the old', async () => {
        let pending = ['c1'];
        const made = [CODE, { ...CODE, id: 'c2', shortCode: '8765 4321' }];
        const calls = stubPc(() => pcWith(pending), {
            '/api/pairing/add': () => made.shift(),
            '/api/pairing/cancel': () => {
                pending = pending.filter(id => id !== 'c1');
                return pcWith(pending);
            },
        });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        act(() => h.result.current.add());
        await settle();
        pending = ['c1', 'c2'];
        act(() => h.result.current.renew());
        await settle();
        expect(calls.filter(c => c.startsWith('POST'))).toEqual([
            'POST /api/pairing/add',
            'POST /api/pairing/add',
            'POST /api/pairing/cancel',
        ]);
        expect(pending).toEqual(['c2']);
        expect(h.result.current.code?.shortCode).toBe('8765 4321');
        h.unmount();
    });

    it("PAIRING-62: the primary device's own page, once the PC has answered a reset, is an unpaired device's and asks to claim nothing", async () => {
        const main: PairingView = {
            asker: 'primary',
            name: 'iPhone · Safari',
            devices: [
                { id: 'd1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: true },
            ],
            pending: [],
        };
        const after: PairingView = { asker: 'unpaired', hasMain: false };
        let reset = false;
        const calls = stubPc(() => (reset ? after : main), {
            '/api/pairing/reset': () => {
                reset = true;
                return after;
            },
        });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        act(() => void h.result.current.reset());
        await settle();
        expect(h.result.current.view).toEqual(after);
        expect(calls).not.toContain('POST /api/pairing/claim');
        h.unmount();
    });

    it("PAIRING-62: the primary device's page, when its connection closes at its own reset and comes back, claims GameSlate back no more than a page opened after it", async () => {
        const main: PairingView = {
            asker: 'primary',
            name: 'iPhone · Safari',
            devices: [
                { id: 'd1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: true },
            ],
            pending: [],
        };
        const after: PairingView = { asker: 'unpaired', hasMain: false };
        let reset = false;
        const calls = stubPc(() => (reset ? after : main), {
            '/api/pairing/reset': () => {
                reset = true;
                return after;
            },
            '/api/pairing/claim': () => main,
        });
        let conn: ConnStatus = 'live';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        act(() => void h.result.current.reset());
        await settle();
        /* the daemon closed this page's connection with the answer, and it reopens */
        conn = 'connecting';
        h.rerender();
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls.filter(c => c === 'GET /api/pairing')).toHaveLength(2);
        expect(calls).not.toContain('POST /api/pairing/claim');
        expect(h.result.current.view).toEqual(after);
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
        act(() => void h.result.current.reset());
        await settle();
        expect(h.result.current.code).toBeNull();
        h.unmount();
    });

    it('SETTINGS-432: reset says null once the PC has reset, and the PC’s own words when it refused', async () => {
        stubPc(
            () => pcWith([]),
            { '/api/pairing/reset': () => ({ error: 'the PC could not save' }) },
            { '/api/pairing/reset': 500 },
        );
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        let said: string | null = null;
        await act(async () => {
            said = await h.result.current.reset();
        });
        expect(said).toBe('the PC could not save');
        expect(h.result.current.error).toBe('the PC could not save');
        stubPc(() => pcWith([]), { '/api/pairing/reset': () => pcWith([]) });
        await act(async () => {
            said = await h.result.current.reset();
        });
        expect(said).toBeNull();
        h.unmount();
    });

    it('SETTINGS-587: reset says the PC gave no answer, in words, when the connection was lost', async () => {
        stubPc(() => pcWith([]));
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
        );
        let said: string | null = null;
        await act(async () => {
            said = await h.result.current.reset();
        });
        expect(said).toBe(RESET_NO_ANSWER);
        expect(said).not.toContain('Failed to fetch');
        h.unmount();
    });

    it('SETTINGS-587: a TypeError thrown by reading the PC’s answer is not taken for a lost connection', async () => {
        stubPc(() => pcWith([]), { '/api/pairing/reset': () => pcWith([]) });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        /* an answer the page cannot read throws inside the page's own code, not at the fetch */
        const answer = new Response(JSON.stringify(null), { status: 200 });
        vi.spyOn(answer, 'json').mockImplementation(() => {
            throw new TypeError('a bug of ours');
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(answer)),
        );
        let said: unknown = 'unset';
        await act(async () => {
            said = await h.result.current.reset().catch((e: unknown) => e);
        });
        /* said as an answer that can't be read, never as a lost connection nor in the browser's words */
        expect(said).toBe(UNREADABLE);
        /* and what the page makes of an answer it did get surfaces: it is not reported as a reset's result */
        stubPc(() => pcWith([]), { '/api/pairing/reset': () => ({ not: 'a view' }) });
        let thrown: unknown = null;
        await act(async () => {
            thrown = await h.result.current.reset().catch((e: unknown) => e);
        });
        expect(thrown).toBeInstanceOf(Error);
        expect(thrown).not.toBe(RESET_NO_ANSWER);
        h.unmount();
    });

    /* the pairing review (2026-12-18): a removed device kept its buttons until Settings was
     * opened again, and the PC refused each one */
    it('PAIRING-40: a device removed while Settings is open asks again when its connection comes back, and may change nothing', async () => {
        let paired = true;
        const calls = stubPc(() =>
            paired
                ? { asker: 'paired', name: 'iPad · Safari', hasMain: true }
                : { asker: 'unpaired', hasMain: true },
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
        /* PAIRING-72: it asks as soon as the connection closes, not only when it comes back */
        expect(calls).toEqual(['GET /api/pairing', 'GET /api/pairing']);
        expect(h.result.current.view).toEqual({ asker: 'unpaired', hasMain: true });
        conn = 'connecting';
        h.rerender();
        await settle();
        expect(calls).toHaveLength(2);
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls).toHaveLength(3);
        expect(h.result.current.view).toEqual({ asker: 'unpaired', hasMain: true });
        expect(mayChangeOf(h.result.current.view)).toBe(false);
        h.unmount();
    });

    it('PAIRING-40: asks on opening even before the connection is live, and not again until it comes back', async () => {
        const calls = stubPc(() => ({ asker: 'unpaired', hasMain: true }));
        let conn: ConnStatus = 'connecting';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        expect(calls).toEqual(['GET /api/pairing']);
        expect(h.result.current.view).toEqual({ asker: 'unpaired', hasMain: true });
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls).toEqual(['GET /api/pairing', 'GET /api/pairing']);
        h.unmount();
    });

    it('PAIRING-40: asks again when a link pairs this page, with the connection untouched', async () => {
        let isPaired = false;
        const calls = stubPc(() =>
            isPaired
                ? { asker: 'paired', name: 'iPad · Safari', hasMain: true }
                : { asker: 'unpaired', hasMain: true },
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

    it('PAIRING-40: a re-read that gets no answer keeps who this page is, and says it failed', async () => {
        let down = false;
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                down
                    ? Promise.reject(new TypeError('Failed to fetch'))
                    : Promise.resolve(
                          new Response(
                              JSON.stringify({
                                  asker: 'paired',
                                  name: 'iPad · Safari',
                                  hasMain: true,
                              }),
                              {
                                  status: 200,
                              },
                          ),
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
        await act(() => new Promise(done => setTimeout(done, ASK_AGAIN_MS + 100)));
        expect(mayChangeOf(h.result.current.view)).toBe(true);
        expect(h.result.current.error).toBe(NO_ANSWER);
        h.unmount();
    });

    it("says an answer it can't read, never taking it as a view", async () => {
        stubPc(() => ({ asker: 'someone' }));
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        expect(h.result.current.view).toBeUndefined();
        expect(h.result.current.error).toBe(UNREADABLE);
        h.unmount();
    });
});

/* PAIRING-59: the page's opening is the first load, and it claims when GameSlate has no primary
 * device */
describe('the first load claims (PAIRING-59)', () => {
    const UNCLAIMED: PairingView = { asker: 'unpaired', hasMain: false };
    const CLAIMED: PairingView = {
        asker: 'primary',
        name: 'iPhone · Safari',
        devices: [],
        pending: [],
    };

    it('PAIRING-59: a device that finds no primary device posts the claim once, and shows what it became', async () => {
        let view: PairingView = UNCLAIMED;
        const calls = stubPc(() => view, {
            '/api/pairing/claim': () => {
                view = CLAIMED;
                return CLAIMED;
            },
        });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        expect(calls).toEqual(['GET /api/pairing', 'POST /api/pairing/claim']);
        expect(h.result.current.view).toEqual(CLAIMED);
        h.unmount();
    });

    it("PAIRING-59: the PC's own page claims too, and only while no primary device is named", async () => {
        const pc = (main: 'none' | 'pc' | 'device'): PairingView => ({
            asker: 'pc',
            devices: [],
            pending: [],
            main,
        });
        const free = stubPc(() => pc('none'), { '/api/pairing/claim': () => pc('pc') });
        renderHook(() => usePairing('live', 0)).unmount();
        await settle();
        expect(free).toContain('POST /api/pairing/claim');
        for (const taken of ['pc', 'device'] as const) {
            const calls = stubPc(() => pc(taken));
            renderHook(() => usePairing('live', 0)).unmount();
            await settle();
            expect(calls).toEqual(['GET /api/pairing']);
        }
    });

    it.each<[string, PairingView]>([
        ['an unpaired device', { asker: 'unpaired', hasMain: true }],
        ['a paired device', { asker: 'paired', name: 'x', hasMain: true }],
        ['the primary device', CLAIMED],
    ])('PAIRING-59: %s that finds a primary device claims nothing', async (_who, view) => {
        const calls = stubPc(() => view);
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        expect(calls).toEqual(['GET /api/pairing']);
        h.unmount();
    });

    it('PAIRING-59: a claim is asked once per opening, though the page reads again', async () => {
        const calls = stubPc(() => UNCLAIMED, { '/api/pairing/claim': () => UNCLAIMED });
        let conn: ConnStatus = 'live';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        conn = 'offline';
        h.rerender();
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls.filter(c => c === 'POST /api/pairing/claim')).toHaveLength(1);
        h.unmount();
    });

    it('PAIRING-59: a page opened while a primary device exists never claims, though a reset and a reconnect later show none', async () => {
        let view: PairingView = { asker: 'unpaired', hasMain: true };
        const calls = stubPc(() => view, { '/api/pairing/claim': () => CLAIMED });
        let conn: ConnStatus = 'live';
        const h = renderHook(() => usePairing(conn, 0));
        await settle();
        view = UNCLAIMED;
        conn = 'connecting';
        h.rerender();
        conn = 'live';
        h.rerender();
        await settle();
        expect(calls.filter(c => c === 'GET /api/pairing')).toHaveLength(2);
        expect(calls.filter(c => c === 'POST /api/pairing/claim')).toHaveLength(0);
        h.unmount();
    });

    it("PAIRING-59: the PC's own page, opened while a primary device exists, does not claim when its poll finds none", async () => {
        vi.useFakeTimers();
        let main: 'pc' | 'none' = 'pc';
        const calls = stubPc(() => ({ asker: 'pc', devices: [], pending: [], main }), {
            '/api/pairing/claim': () => CLAIMED,
        });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        main = 'none';
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10_000);
        });
        expect(calls.filter(c => c === 'GET /api/pairing').length).toBeGreaterThanOrEqual(2);
        expect(calls).not.toContain('POST /api/pairing/claim');
        h.unmount();
    });

    it("PAIRING-59: a device that lost is told so in the PC's words, and reads that GameSlate has a primary device", async () => {
        let view: PairingView = UNCLAIMED;
        stubPc(
            () => view,
            {
                '/api/pairing/claim': () => {
                    view = { asker: 'unpaired', hasMain: true };
                    return { error: 'GameSlate already has a primary device.' };
                },
            },
            { '/api/pairing/claim': 409 },
        );
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        expect(h.result.current.error).toBe('GameSlate already has a primary device.');
        expect(h.result.current.view).toEqual({ asker: 'unpaired', hasMain: true });
        h.unmount();
    });
});

/* FIRSTRUN-04: a press the PC refused for want of a primary device reads who the page is again, and
 * claims if GameSlate has none: on the PC's own page only. Another device's page, whatever it sent
 * or failed to read, never gets back the right to claim (PAIRING-59, 62). */
describe('the page reads again after a refused press (FIRSTRUN-04)', () => {
    const pc = (main: 'none' | 'pc'): PairingView => ({
        asker: 'pc',
        devices: [],
        pending: [],
        main,
    });

    it('FIRSTRUN-04: the PC’s own stale page, told again after a Factory reset, claims', async () => {
        let view: PairingView = pc('pc');
        const calls = stubPc(() => view, { '/api/pairing/claim': () => pc('pc') });
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        view = pc('none');
        h.result.current.recheck();
        await settle();
        expect(calls).toContain('POST /api/pairing/claim');
        h.unmount();
    });

    it('FIRSTRUN-04: a phone’s page that read a primary device, fails a read, and then finds a reset, sends no claim, even if told to read again', async () => {
        let view: unknown = { asker: 'unpaired', hasMain: true };
        const calls = stubPc(() => view);
        const h = renderHook(() => usePairing('live', 0));
        await settle();
        /* a read that fails, then the reset, then the page is told to read again */
        view = null;
        h.result.current.recheck();
        await settle();
        view = { asker: 'unpaired', hasMain: false };
        h.result.current.recheck();
        await settle();
        expect(calls).not.toContain('POST /api/pairing/claim');
        h.unmount();
    });
});
