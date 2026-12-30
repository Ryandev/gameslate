import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { NetworkProvider, useNetwork } from './NetworkSwitch.js';

const OFF: NetworkAccessResponse = {
    lan: false,
    fixed: false,
    link: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};
const ON: NetworkAccessResponse = {
    lan: true,
    fixed: false,
    link: 'http://chimeraos.local:4310/',
    addressLink: 'http://192.168.1.250:4310/',
    secureLink: 'https://chimeraos.local:4310/',
    authority: null,
    checkProblem: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};

describe('useNetwork', () => {
    afterEach(() => vi.unstubAllGlobals());

    function Probe(props: { onRead: (n: ReturnType<typeof useNetwork>) => void }) {
        props.onRead(useNetwork());
        return null;
    }

    it("NETWORK-09: sends { lan } and keeps the PC's answer, or its refusal's words", async () => {
        const calls: Array<{ url: string; body: unknown }> = [];
        let answer: Response = new Response(JSON.stringify(OFF));
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                calls.push({ url, body: init?.body });
                return Promise.resolve(answer);
            }),
        );
        let latest: ReturnType<typeof useNetwork> | undefined;
        render(<Probe onRead={n => (latest = n)} />);
        const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
        await settle();
        expect(latest?.network).toEqual({ view: OFF, error: null, code: null });
        answer = new Response(JSON.stringify(ON));
        act(() => latest?.set(true));
        await settle();
        expect(calls.at(-1)).toEqual({ url: '/api/network', body: '{"lan":true}' });
        expect(latest?.network).toEqual({ view: ON, error: null, code: null });
        answer = new Response(JSON.stringify({ error: 'refused here' }), { status: 403 });
        act(() => latest?.set(false));
        await settle();
        expect(latest?.network).toEqual({ view: ON, error: 'refused here', code: null });
    });

    it('PAIRING-82: a page refused its first read (not yet paired) reads the switch again when the PC’s live heartbeat arrives', async () => {
        let paired = false;
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    paired
                        ? new Response(JSON.stringify(ON))
                        : new Response(JSON.stringify({ error: 'Not paired' }), { status: 403 }),
                ),
            ),
        );
        let latest: ReturnType<typeof useNetwork> | undefined;
        const page = (told: boolean | null) => (
            <NetworkProvider told={told}>
                <Probe onRead={n => (latest = n)} />
            </NetworkProvider>
        );
        const view = render(page(null));
        const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
        await settle();
        expect(latest?.network.view).toBeUndefined();
        expect(latest?.network.error).not.toBeNull();
        paired = true;
        view.rerender(page(true));
        await settle();
        expect(latest?.network).toEqual({ view: ON, error: null, code: null });
    });
});
