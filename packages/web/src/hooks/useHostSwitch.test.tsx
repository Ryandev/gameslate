import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { STAYED_KEY } from '../banners/hostSwitch.js';
import { renderHook } from '../testing/renderHook.js';
import { useHostSwitch, type HostSwitchEnv } from './useHostSwitch.js';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

function setup(opts: { hostname?: string; reachable: boolean; asked?: boolean; may?: boolean }) {
    const store = new Map<string, string>([[STORAGE_KEYS.activePanel, 'map']]);
    if (opts.asked) store.set(STAYED_KEY, '1');
    const navigate = vi.fn<(url: string) => void>();
    const fetchFn = vi.fn<typeof fetch>(input => {
        if (urlOf(input) === '/api/hostnames') {
            return Promise.resolve(json({ httpsName: 'n64mini.local' }));
        }
        if (opts.reachable) return Promise.resolve(json({ ok: true }));
        return Promise.reject(new TypeError('Failed to fetch'));
    });
    const env: HostSwitchEnv = {
        location: {
            protocol: 'https:',
            hostname: opts.hostname ?? '192.168.1.20',
            port: '4310',
            pathname: '/',
            search: '',
        },
        storage: {
            getItem: k => store.get(k) ?? null,
            setItem: (k, v) => void store.set(k, v),
        },
        fetch: fetchFn,
        navigate,
    };
    const hook = renderHook(() => useHostSwitch({ may: opts.may ?? true, sending: false }, env));
    return { hook, store, navigate, fetchFn };
}

/* Lets the hook's fetch promises settle and React apply their state. */
const settle = () => act(async () => {});

describe('useHostSwitch', () => {
    it.each(['192.168.1.20', '[fd00::20]'])(
        'PAIRING-100: at %s it looks by itself, finds the name and goes nowhere until told',
        async hostname => {
            const { hook, store, navigate } = setup({ reachable: true, hostname });
            expect(hook.result.current.state).toEqual({ kind: 'looking' });
            await settle();
            expect(hook.result.current.state).toEqual({ kind: 'found', name: 'n64mini.local' });
            expect(navigate).not.toHaveBeenCalled();
            /* unanswered: a reload asks again */
            expect(store.get(STAYED_KEY)).toBeUndefined();
        },
    );

    it.each([
        ['the player stayed at this address before', { asked: true }],
        ['opened by its .local name', { hostname: 'n64mini.local' }],
        ['the page may not offer it', { may: false }],
    ])('SHELL-11: asks nothing when %s', async (_why, extra) => {
        const { hook, fetchFn } = setup({ reachable: true, ...extra });
        await settle();
        expect(hook.result.current.state).toEqual({ kind: 'none' });
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('PAIRING-100: a name this device cannot open is no offer, and is looked for again next time', async () => {
        const { hook, store } = setup({ reachable: false });
        await settle();
        expect(hook.result.current.state).toEqual({ kind: 'none' });
        expect(store.get(STAYED_KEY)).toBeUndefined();
    });

    it('SHELL-11: staying ends the offer and is remembered', async () => {
        const { hook, store, navigate } = setup({ reachable: true });
        await settle();
        act(() => hook.result.current.stay());
        expect(hook.result.current.state).toEqual({ kind: 'none' });
        expect(store.get(STAYED_KEY)).toBe('1');
        expect(navigate).not.toHaveBeenCalled();
    });
});
