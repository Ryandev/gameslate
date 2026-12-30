import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { pairedWords, usePairingLink } from './usePairingLink.js';

const REFUSED = "That code didn't work. Check the eight digits, or get a new code on the PC.";
const NAME = 'iPad · Safari';

/** A PC that pairs the codes in `good` and refuses the rest in its own words. */
function stubPc(good: readonly string[]) {
    const spent: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
            const { code } = JSON.parse(typeof init?.body === 'string' ? init.body : '') as {
                code: string;
            };
            spent.push(code);
            return Promise.resolve(
                good.includes(code)
                    ? new Response(JSON.stringify({ asker: 'paired', name: NAME, hasMain: true }), {
                          status: 200,
                      })
                    : new Response(JSON.stringify({ error: REFUSED }), { status: 403 }),
            );
        }),
    );
    return spent;
}

/** A pairing link opened in this tab: only the fragment changes, so the page isn't reloaded. */
function openLink(code: string) {
    history.replaceState(null, '', `/#pair=${code}`);
    act(() => {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
}

const settle = () => act(async () => {});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    history.replaceState(null, '', '/');
});

/* the pairing review (2026-12-18): a refused code only flashed a 2.2-second message */
describe('usePairingLink', () => {
    it('PAIRING-42: a refused code stays said until dismissed, long after a passing message would have gone', async () => {
        vi.useFakeTimers();
        stubPc([]);
        history.replaceState(null, '', '/#pair=gone1');
        const toast = vi.fn();
        const h = renderHook(() => usePairingLink(toast));
        await settle();
        expect(window.location.hash).toBe('');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });
        expect(h.result.current.refused).toBe(REFUSED);
        expect(toast).not.toHaveBeenCalled();
        act(() => h.result.current.dismiss());
        expect(h.result.current.refused).toBeNull();
        h.unmount();
    });

    it.each([
        ['paired', { asker: 'paired', name: NAME, hasMain: true }, null],
        ['the primary one', { asker: 'primary', name: NAME, devices: [], pending: [] }, null],
        ['not paired', { asker: 'unpaired', hasMain: true }, REFUSED],
    ])(
        'PAIRING-81: a used code opened again, as an icon added from the link does: a device that is %s',
        async (who, view, said) => {
            vi.stubGlobal(
                'fetch',
                vi.fn((_url: string, init?: RequestInit) =>
                    Promise.resolve(
                        init?.method === 'POST'
                            ? new Response(JSON.stringify({ error: REFUSED }), { status: 403 })
                            : new Response(JSON.stringify(view), { status: 200 }),
                    ),
                ),
            );
            history.replaceState(null, '', `/#pair=used-${who.replaceAll(' ', '-')}`);
            const h = renderHook(() => usePairingLink(vi.fn()));
            await settle();
            await settle();
            expect(h.result.current.refused).toBe(said);
            h.unmount();
        },
    );

    it('PAIRING-81: the same used code, opened again once the PC removed this device, is said', async () => {
        let view: object = { asker: 'paired', name: NAME, hasMain: true };
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) =>
                Promise.resolve(
                    init?.method === 'POST'
                        ? new Response(JSON.stringify({ error: REFUSED }), { status: 403 })
                        : new Response(JSON.stringify(view), { status: 200 }),
                ),
            ),
        );
        history.replaceState(null, '', '/#pair=used-then-removed');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        await settle();
        expect(h.result.current.refused).toBeNull();
        view = { asker: 'unpaired', hasMain: true };
        openLink('used-then-removed');
        await settle();
        await settle();
        expect(h.result.current.refused).toBe(REFUSED);
        h.unmount();
    });

    it('PAIRING-42: a later link opened in the same tab is spent, and once it pairs the refusal goes', async () => {
        const spent = stubPc(['good2']);
        history.replaceState(null, '', '/#pair=gone2');
        const toast = vi.fn();
        const h = renderHook(() => usePairingLink(toast));
        await settle();
        expect(h.result.current.refused).toBe(REFUSED);
        openLink('good2');
        await settle();
        expect(spent).toEqual(['gone2', 'good2']);
        expect(window.location.hash).toBe('');
        expect(h.result.current.refused).toBeNull();
        expect(toast).toHaveBeenCalledWith(pairedWords(NAME));
        h.unmount();
    });

    it('PAIRING-42: a later refusal replaces the earlier one', async () => {
        stubPc([]);
        history.replaceState(null, '', '/#pair=gone3a');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        expect(h.result.current.refused).toBe(REFUSED);
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(JSON.stringify({ error: 'Too many' }), { status: 429 }),
                ),
            ),
        );
        openLink('gone3b');
        await settle();
        expect(h.result.current.refused).toBe('Too many');
        h.unmount();
    });

    it('a page with no code says nothing, and a link opened after it closes is not taken', async () => {
        const spent = stubPc([]);
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        expect(h.result.current.refused).toBeNull();
        h.unmount();
        openLink('after3');
        await settle();
        expect(spent).toEqual([]);
    });

    it("PAIRING-42: an answer that can't be read stays said too", async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(new Response(JSON.stringify({ asker: 'pc' }), { status: 200 })),
            ),
        );
        history.replaceState(null, '', '/#pair=odd4');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        expect(h.result.current.refused).toMatch(/^The PC's answer couldn't be read: /);
        /* it may have paired: Settings is told to ask */
        expect(h.result.current.paired).toBe(1);
        h.unmount();
    });

    it('PAIRING-40: counts the codes that paired, for Settings to ask again', async () => {
        stubPc(['good5']);
        history.replaceState(null, '', '/#pair=good5');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        expect(h.result.current.paired).toBe(1);
        h.unmount();
    });

    it('PAIRING-42: a refusal for an older code that lands late says nothing over a newer code that paired', async () => {
        let answerOld: (r: Response) => void = () => {};
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                const body = typeof init?.body === 'string' ? init.body : '';
                if (body.includes('slow6'))
                    return new Promise<Response>(resolve => (answerOld = resolve));
                return Promise.resolve(
                    new Response(JSON.stringify({ asker: 'paired', name: NAME, hasMain: true }), {
                        status: 200,
                    }),
                );
            }),
        );
        history.replaceState(null, '', '/#pair=slow6');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        openLink('good6');
        await settle();
        answerOld(new Response(JSON.stringify({ error: REFUSED }), { status: 403 }));
        await settle();
        expect(h.result.current.refused).toBeNull();
        h.unmount();
    });

    it('PAIRING-42: a refused link opened again, after its refusal was dismissed, says it again without spending it', async () => {
        const spent = stubPc([]);
        history.replaceState(null, '', '/#pair=gone7');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        act(() => h.result.current.dismiss());
        openLink('gone7');
        await settle();
        expect(h.result.current.refused).toBe(REFUSED);
        expect(spent).toEqual(['gone7']);
        h.unmount();
    });

    it('PAIRING-42: a code the PC never saw is said, and sent again when its link is opened again', async () => {
        let up = false;
        const sent: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                sent.push(typeof init?.body === 'string' ? init.body : '');
                if (!up) return Promise.reject(new TypeError('Failed to fetch'));
                return Promise.resolve(
                    new Response(JSON.stringify({ asker: 'paired', name: NAME, hasMain: true }), {
                        status: 200,
                    }),
                );
            }),
        );
        history.replaceState(null, '', '/#pair=away8');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        expect(h.result.current.refused).toBe("The PC couldn't be reached: Failed to fetch");
        up = true;
        openLink('away8');
        await settle();
        expect(sent).toHaveLength(2);
        expect(h.result.current.refused).toBeNull();
        expect(h.result.current.paired).toBe(1);
        h.unmount();
    });

    it('PAIRING-42: a link opened again while its code is still being asked is the one whose answer is said', async () => {
        const answers = new Map<string, (r: Response) => void>();
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                const { code } = JSON.parse(typeof init?.body === 'string' ? init.body : '') as {
                    code: string;
                };
                return new Promise<Response>(resolve => answers.set(code, resolve));
            }),
        );
        history.replaceState(null, '', '/#pair=first9');
        const h = renderHook(() => usePairingLink(vi.fn()));
        await settle();
        openLink('second9');
        await settle();
        openLink('first9');
        await settle();
        answers.get('second9')?.(
            new Response(JSON.stringify({ error: 'second' }), { status: 403 }),
        );
        await settle();
        expect(h.result.current.refused).toBeNull();
        answers.get('first9')?.(new Response(JSON.stringify({ error: 'first' }), { status: 403 }));
        await settle();
        expect(h.result.current.refused).toBe('first');
        h.unmount();
    });
});
