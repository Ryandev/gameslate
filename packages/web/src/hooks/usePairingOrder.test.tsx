import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PairingCode, PairingView } from '@mabelguide/sdk';
import { heldPc } from '../testing/heldPc.js';
import { renderHook } from '../testing/renderHook.js';
import { PC_REQUEST_LIMIT_MS } from '../connection/pairing-link.js';
import { ASK_AGAIN_MS, NO_ANSWER } from './pairingRequests.js';
import { usePairing } from './usePairing.js';

/* What the page holds when the PC's answers come late, out of order or not at all
 * (docs/specs/pairing.md, PAIRING-40, 141, 145) */

const READ = 'GET /api/pairing';
const ADD = 'POST /api/pairing/add';
const CANCEL = 'POST /api/pairing/cancel';
const REMOVE = 'POST /api/pairing/remove';
const RENAME = 'POST /api/pairing/rename';
const POLL_MS = 5000;

const code = (id: string, expiresInS = 900): PairingCode => ({
    id,
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '1234 5678',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS,
});
const device = (id: string, main = false, givenName?: string) => ({
    ...(givenName === undefined ? {} : { givenName }),
    id,
    name: 'iPad · Safari',
    lastSeen: 0,
    connected: false,
    main,
});
const pc = (pending: string[] = [], devices = [device('d1')]): PairingView => ({
    asker: 'pc',
    devices,
    pending: pending.map(id => ({ id, expiresInS: 600 })),
    main: 'pc',
});

/** The PC's page, open and answered once, and its next poll on its way when `polled`. */
async function open(view: PairingView = pc()) {
    const held = heldPc();
    const h = renderHook(() => usePairing('live', 0));
    await held.last(READ).answer(view);
    const pass = (ms: number) =>
        act(async () => {
            await vi.advanceTimersByTimeAsync(ms);
        });
    const poll = () => pass(POLL_MS);
    const now = () => h.result.current;
    return { ...held, now, pass, poll, unmount: h.unmount };
}

/* the page's timers and clocks: the answers come by the real event loop */
beforeEach(() => {
    vi.useFakeTimers({
        toFake: [
            'setInterval',
            'clearInterval',
            'setTimeout',
            'clearTimeout',
            'performance',
            'Date',
        ],
    });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('a read that fails (PAIRING-40)', () => {
    it('PAIRING-40: one that gets no answer keeps what the PC last said, says so, and asks again', async () => {
        const p = await open();
        await p.poll();
        await p.last(READ).drop();
        expect(p.now().error).toBeNull();
        await p.pass(ASK_AGAIN_MS);
        await p.last(READ).drop();
        expect(p.now().view).toEqual(pc());
        expect(p.now().error).toBe(NO_ANSWER);
        const before = p.count(READ);
        await p.pass(POLL_MS - ASK_AGAIN_MS);
        expect(p.count(READ)).toBe(before + 1);
        await p.last(READ).answer(pc([], []));
        expect(p.now().view).toEqual(pc([], []));
        expect(p.now().error).toBeNull();
        p.unmount();
    });

    it('PAIRING-40: one that got no answer is asked again once on a page with no timer, which then knows who it is', async () => {
        const held = heldPc();
        const h = renderHook(() => usePairing('live', 0));
        await held.last(READ).drop();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS);
        });
        expect(held.count(READ)).toBe(2);
        await held.last(READ).answer({ asker: 'paired', name: 'iPad · Safari', hasMain: true });
        expect(h.result.current.view?.asker).toBe('paired');
        expect(h.result.current.error).toBeNull();
        h.unmount();
    });

    it('PAIRING-40: one that broke off halfway is no answer either', async () => {
        const p = await open();
        await p.poll();
        const half = new Response('{', { status: 200 });
        vi.spyOn(half, 'json').mockRejectedValue(new TypeError('Load failed'));
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(half)),
        );
        act(() => p.now().remove('d1'));
        await act(() => new Promise(done => setImmediate(done)));
        expect(p.now().error).toBe(NO_ANSWER);
        p.unmount();
    });

    it('PAIRING-40: one the PC answers with a refusal leaves the page unknown', async () => {
        const p = await open();
        await p.poll();
        await p.last(READ).answer({ error: 'not from here' }, 403);
        expect(p.now().view).toBeUndefined();
        expect(p.now().error).toBe('not from here');
        p.unmount();
    });
});

describe('an older read answered after a change (PAIRING-145)', () => {
    it('PAIRING-145: does not close the page of the code just made', async () => {
        const p = await open();
        await p.poll();
        const older = p.last(READ);
        act(() => p.now().add());
        await p.last(ADD).answer(code('c1'));
        await older.answer(pc([]));
        expect(p.now().code?.id).toBe('c1');
        await p.last(READ).answer(pc(['c1']));
        expect(p.now().code?.id).toBe('c1');
        p.unmount();
    });

    it('PAIRING-145, PAIRING-142: nor the new code put in place of a used-up one', async () => {
        const p = await open();
        act(() => p.now().add());
        await p.last(ADD).answer(code('c1'));
        await p.last(READ).answer(pc(['c1']));
        await p.poll();
        const older = p.last(READ);
        act(() => p.now().renew());
        await p.last(ADD).answer(code('c2'));
        await older.answer(pc(['c1']));
        expect(p.now().code?.id).toBe('c2');
        expect(p.last(CANCEL).body).toBe('{"id":"c1"}');
        await p.last(CANCEL).answer(pc(['c2']));
        expect(p.now().code?.id).toBe('c2');
        p.unmount();
    });

    it('PAIRING-145: does not bring back a removed device, nor does one the PC refused', async () => {
        for (const status of [200, 500]) {
            const p = await open();
            await p.poll();
            const older = p.last(READ);
            act(() => p.now().remove('d1'));
            await p.last(REMOVE).answer(pc([], []));
            await older.answer(status === 200 ? pc() : { error: 'busy' }, status);
            expect(p.now().view).toEqual(pc([], []));
            p.unmount();
        }
    });

    it('PAIRING-145, PAIRING-79: does not give the primary device back its place after a move', async () => {
        const moved = pc([], [device('d1', true)]);
        const p = await open();
        await p.poll();
        const older = p.last(READ);
        act(() => void p.now().makeMain('d1'));
        await p.last('POST /api/pairing/main').answer({ view: moved, before: null });
        await older.answer(pc());
        expect(p.now().view).toEqual(moved);
        p.unmount();
    });
});

describe('two changes answered out of order (PAIRING-145)', () => {
    it('PAIRING-145: a name kept after a code was made does not close the code’s page: the PC is asked again', async () => {
        const p = await open();
        let said: string | null = 'unset';
        act(
            () =>
                void p
                    .now()
                    .rename('d1', 'Kitchen')
                    .then(why => (said = why)),
        );
        act(() => p.now().add());
        await p.last(ADD).answer(code('c1'));
        await p.last(READ).answer(pc(['c1']));
        const reads = p.count(READ);
        await p.last(RENAME).answer(pc([]));
        expect(said).toBeNull();
        expect(p.now().code?.id).toBe('c1');
        expect(p.count(READ)).toBe(reads + 1);
        const named = pc(['c1'], [device('d1', false, 'Kitchen')]);
        await p.last(READ).answer(named);
        expect(p.now().code?.id).toBe('c1');
        expect(p.now().view).toEqual(named);
        p.unmount();
    });

    it('PAIRING-145: of two devices removed, the first answer coming last brings neither back', async () => {
        const p = await open(pc([], [device('d1'), device('d2')]));
        act(() => p.now().remove('d1'));
        const first = p.last(REMOVE);
        act(() => p.now().remove('d2'));
        await p.last(REMOVE).answer(pc([], []));
        await first.answer(pc([], [device('d2')]));
        expect(p.now().view).toEqual(pc([], []));
        p.unmount();
    });

    it('PAIRING-145, PAIRING-79: nor does a move answered late', async () => {
        const p = await open();
        act(() => void p.now().makeMain('d1'));
        act(() => p.now().remove('d1'));
        await p.last(REMOVE).answer(pc([], []));
        await p.last('POST /api/pairing/main').answer({ view: pc(), before: null });
        expect(p.now().view).toEqual(pc([], []));
        p.unmount();
    });
});

describe('a press of Add a device (PAIRING-141)', () => {
    it.each(['add', 'renew'] as const)(
        'PAIRING-141, PAIRING-142: %s is busy until the PC answers, and one never answered ends in plain words and can be pressed again',
        async press => {
            const p = await open();
            expect(p.now().adding).toBe(false);
            act(() => p.now()[press]());
            expect(p.now().adding).toBe(true);
            await p.pass(PC_REQUEST_LIMIT_MS);
            expect(p.now().adding).toBe(false);
            expect(p.now().error).toBe(NO_ANSWER);
            /* the next read's answer doesn't take the words away before they were read */
            await p.last(READ).answer(pc());
            expect(p.now().error).toBe(NO_ANSWER);
            const unanswered = p.last(ADD);
            act(() => p.now()[press]());
            expect(p.now().error).toBeNull();
            expect(p.count(ADD)).toBe(2);
            /* the first press's code comes after all: nobody will see it, so it is cancelled */
            await unanswered.answer(code('c1'));
            expect(p.now().code).toBeNull();
            expect(p.last(CANCEL).body).toBe('{"id":"c1"}');
            await p.last(ADD).answer(code('c2'));
            expect(p.now().code?.id).toBe('c2');
            expect(p.now().adding).toBe(false);
            p.unmount();
        },
    );

    it('PAIRING-141: what a press failed with goes when the page is left', async () => {
        const p = await open();
        act(() => p.now().add());
        await p.last(ADD).answer({ error: 'too many' }, 409);
        act(() => p.now().closeCode());
        expect(p.now().error).toBeNull();
        p.unmount();
    });

    it('PAIRING-141: a second press while the first is on its way asks for no second code', async () => {
        const p = await open();
        act(() => p.now().add());
        act(() => p.now().add());
        expect(p.count(ADD)).toBe(1);
        await p.last(ADD).answer(code('c1'));
        act(() => p.now().add());
        expect(p.count(ADD)).toBe(2);
        p.unmount();
    });

    it('PAIRING-141: a refused press can be made again', async () => {
        const p = await open();
        act(() => p.now().add());
        await p.last(ADD).answer({ error: 'too many' }, 409);
        expect(p.now().error).toBe('too many');
        act(() => p.now().add());
        expect(p.count(ADD)).toBe(2);
        p.unmount();
    });

    it('PAIRING-141: an answer after the page was left opens nothing, and its code is cancelled; the next press works', async () => {
        const p = await open();
        act(() => p.now().add());
        const late = p.last(ADD);
        act(() => p.now().closeCode());
        act(() => p.now().add());
        expect(p.count(ADD)).toBe(2);
        await late.answer(code('c1'));
        expect(p.now().code).toBeNull();
        expect(p.last(CANCEL).body).toBe('{"id":"c1"}');
        await p.last(ADD).answer(code('c2'));
        expect(p.now().code?.id).toBe('c2');
        p.unmount();
    });
});

describe('the code on screen goes (PAIRING-141)', () => {
    const shown = async (expiresInS = 900) => {
        const p = await open();
        act(() => p.now().add());
        await p.last(ADD).answer(code('c1', expiresInS));
        await p.last(READ).answer(pc(['c1']));
        expect(p.now().code?.id).toBe('c1');
        return p;
    };

    it.each<[string, PairingView]>([
        ['paired only', { asker: 'paired', name: 'iPad · Safari', hasMain: true }],
        ['unpaired', { asker: 'unpaired', hasMain: true }],
    ])(
        'PAIRING-141: when this device is %s now, for only the PC and the primary device add others',
        async (_what, view) => {
            const p = await shown();
            await p.poll();
            await p.last(READ).answer(view);
            expect(p.now().code).toBeNull();
            expect(p.now().ranOut).toBe(false);
            p.unmount();
        },
    );

    it('PAIRING-141: when its time is over, which is said until the next press or the page is left', async () => {
        for (const next of ['add', 'closeCode'] as const) {
            const p = await shown(POLL_MS / 1000);
            await p.poll();
            await p.last(READ).answer(pc([]));
            expect(p.now().code).toBeNull();
            expect(p.now().ranOut).toBe(true);
            act(() => p.now()[next]());
            expect(p.now().ranOut).toBe(false);
            p.unmount();
        }
    });

    it('PAIRING-141: when the time passed in the PC’s sleep, which stops one of the clocks', async () => {
        const p = await shown();
        vi.setSystemTime(Date.now() + 900_000);
        await p.poll();
        await p.last(READ).answer(pc([]));
        expect(p.now().ranOut).toBe(true);
        p.unmount();
    });

    it('PAIRING-141: when its time is over though the clock on the wall was set back', async () => {
        const p = await shown(POLL_MS / 1000);
        vi.setSystemTime(Date.now() - 3_600_000);
        await p.poll();
        await p.last(READ).answer(pc([]));
        expect(p.now().ranOut).toBe(true);
        p.unmount();
    });

    it('PAIRING-141: when it was used or cancelled in time, which is not called running out', async () => {
        const p = await shown();
        await p.poll();
        await p.last(READ).answer(pc([]));
        expect(p.now().code).toBeNull();
        expect(p.now().ranOut).toBe(false);
        p.unmount();
    });
});
