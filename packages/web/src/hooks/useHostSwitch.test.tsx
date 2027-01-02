import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { HostSwitchToast } from '../banners/HostSwitchToast.js';
import type { HostSwitchState } from './useHostSwitch.js';
import { ASKED_KEY } from '../banners/hostSwitch.js';
import { render } from '../testing/render.js';
import { renderHook } from '../testing/renderHook.js';
import { useHostSwitch, type HostSwitchEnv } from './useHostSwitch.js';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

function setup(opts: { hostname?: string; reachable: boolean; asked?: boolean }) {
    const store = new Map<string, string>([[STORAGE_KEYS.activePanel, 'map']]);
    if (opts.asked) store.set(ASKED_KEY, '1');
    const navigate = vi.fn<(url: string) => void>();
    const fetchFn = vi.fn<typeof fetch>(input => {
        if (urlOf(input) === '/api/hostnames') {
            return Promise.resolve(json({ names: ['n64mini.local'] }));
        }
        if (opts.reachable) return Promise.resolve(json({ ok: true }));
        return Promise.reject(new TypeError('Failed to fetch'));
    });
    const env: HostSwitchEnv = {
        location: {
            protocol: 'http:',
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
    const hook = renderHook(() => useHostSwitch(env));
    return { hook, store, navigate, fetchFn };
}

/* Lets the hook's fetch promises settle and React apply their state. */
const settle = () => act(async () => {});

describe('useHostSwitch', () => {
    it('offers the name the daemon gives, on an IP address not yet asked', async () => {
        const { hook } = setup({ reachable: true });
        await settle();
        expect(hook.result.current.state).toEqual({ kind: 'offer', names: ['n64mini.local'] });
    });

    it.each([
        ['already asked on this origin', { asked: true }],
        ['opened by its .local name', { hostname: 'n64mini.local' }],
    ])('stays hidden when %s', async (_why, extra) => {
        const { hook, fetchFn } = setup({ reachable: true, ...extra });
        await settle();
        expect(hook.result.current.state).toEqual({ kind: 'hidden' });
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('PAIRING-101: Check on a reachable name switches there, with nothing in the address after the path', async () => {
        const { hook, store, navigate } = setup({ reachable: true });
        await settle();
        await act(() => hook.result.current.check());
        expect(hook.result.current.state).toEqual({ kind: 'found', name: 'n64mini.local' });
        expect(store.get(ASKED_KEY)).toBe('1');
        expect(navigate.mock.calls).toEqual([['http://n64mini.local:4310/']]);
    });

    it('PAIRING-101: Check stops when the offer has gone while it looked: no move follows', async () => {
        const { hook, navigate } = setup({ reachable: true });
        await settle();
        const checking = hook.result.current.check();
        hook.unmount();
        await checking;
        expect(navigate).not.toHaveBeenCalled();
    });

    it('SHELL-11: Check on an unreachable name stays, says so, and does not ask again', async () => {
        const { hook, store, navigate } = setup({ reachable: false });
        await settle();
        await act(() => hook.result.current.check());
        expect(hook.result.current.state).toEqual({
            kind: 'unreachable',
            names: ['n64mini.local'],
        });
        expect(navigate).not.toHaveBeenCalled();
        expect(store.get(ASKED_KEY)).toBe('1');
    });

    it('SHELL-11: × hides the offer and remembers it was asked', async () => {
        const { hook, store } = setup({ reachable: true });
        await settle();
        act(() => hook.result.current.dismiss());
        expect(hook.result.current.state).toEqual({ kind: 'hidden' });
        expect(store.get(ASKED_KEY)).toBe('1');
    });
});

describe('HostSwitchToast', () => {
    /* the ×: a drawn sign, so it is found by its name */
    const closeOf = (root: HTMLElement) =>
        root.querySelector<HTMLElement>('button[aria-label="Dismiss"]') ?? undefined;
    const noop = () => {};

    it('offers the name with Check and ×', () => {
        const onCheck = vi.fn();
        const onDismiss = vi.fn();
        const t = render(
            <HostSwitchToast
                state={{ kind: 'offer', names: ['n64mini.local'] }}
                popUpOpen={false}
                onCheck={onCheck}
                onDismiss={onDismiss}
            />,
        );
        expect(t.text()).toContain('Open Mabel at n64mini.local?');
        expect(t.text()).toContain('may ask for permission');
        t.click(t.button('Check'));
        t.click(closeOf(t.container));
        expect(onCheck).toHaveBeenCalledOnce();
        expect(onDismiss).toHaveBeenCalledOnce();
    });

    it('says when the name is not reachable, with only ×', () => {
        const t = render(
            <HostSwitchToast
                state={{ kind: 'unreachable', names: ['n64mini.local'] }}
                popUpOpen={false}
                onCheck={noop}
                onDismiss={noop}
            />,
        );
        expect(t.text()).toContain(
            "n64mini.local isn't reachable from this device. Staying on the IP address.",
        );
        expect(t.button('Check')).toBeUndefined();
        expect(closeOf(t.container)).toBeDefined();
    });

    it('says it is switching once found', () => {
        const t = render(
            <HostSwitchToast
                state={{ kind: 'found', name: 'n64mini.local' }}
                popUpOpen={false}
                onCheck={noop}
                onDismiss={noop}
            />,
        );
        expect(t.text()).toBe('Found it, switching…');
    });

    /* on 2026-12-19 the offer showed on top of the first-visit spoiler question on a Pixel */
    it.each<[string, HostSwitchState]>([
        ['offer', { kind: 'offer', names: ['n64mini.local'] }],
        ['unreachable', { kind: 'unreachable', names: ['n64mini.local'] }],
    ])('SHELL-22: the %s waits while a pop-up is open, and shows once it closes', (_, state) => {
        const shown = (popUpOpen: boolean) =>
            render(
                <HostSwitchToast
                    state={state}
                    popUpOpen={popUpOpen}
                    onCheck={noop}
                    onDismiss={noop}
                />,
            ).container.innerHTML;
        expect(shown(true)).toBe('');
        expect(shown(false)).toContain('n64mini.local');
    });

    it('renders nothing when hidden', () => {
        const t = render(
            <HostSwitchToast
                state={{ kind: 'hidden' }}
                popUpOpen={false}
                onCheck={noop}
                onDismiss={noop}
            />,
        );
        expect(t.container.innerHTML).toBe('');
    });
});
