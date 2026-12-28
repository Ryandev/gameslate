import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse } from '@gameslate/sdk';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import {
    NETWORK_SWITCH_LABEL,
    shareAddressLink,
    shareLink,
    NetworkProvider,
    useNetwork,
    type NetworkRead,
} from './NetworkSwitch.js';
import { ShareSection } from './SettingsSections.js';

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
const AUTHORITY = {
    fingerprint: '0A1B 2C3D 4E5F 6071 8293 A4B5 C6D7 E8F9 0A1B 2C3D 4E5F 6071 8293 A4B5 C6D7 E8F9',
    validUntil: '2046-12-13',
    endsEarly: false,
};
const read = (view: NetworkAccessResponse, error: string | null = null): NetworkRead => ({
    view,
    error,
});

/* `local`: whether the PC judged the asking connection its own (`here`) */
function share(network: NetworkRead, local: boolean, set = vi.fn()) {
    const view = network.view && { ...network.view, here: local };
    const link = shareLink(view);
    const r = render(
        <ShareSection
            onShowQr={() => undefined}
            disc={null}
            network={{ ...network, view }}
            setNetwork={set}
            link={link}
            addressLink={shareAddressLink(view)}
            pairing={pairingApi()}
        />,
    );
    return { ...r, set, link };
}

const WINDOWS_LINE =
    'Windows may ask whether to allow GameSlate on public and private networks. Choose Allow.';
const PUBLIC_LINE =
    'On public Wi-Fi (a café, a hotel, a train), anyone on that network could open GameSlate: turn this off there.';
const said = (r: { text: () => string }) => r.text().replace(/\s+/g, ' ').replace(/'/g, '’');

describe('Share with another device, while other devices may not connect', () => {
    it('NETWORK-09: offers the one switch, with its note, and no QR code or link', () => {
        const r = share(read(OFF), true);
        expect(r.button(NETWORK_SWITCH_LABEL)).toBeDefined();
        expect(r.container.querySelector('.switch.on')).toBeNull();
        expect(r.button('Show QR code')).toBeUndefined();
        expect(r.button('Copy link')).toBeUndefined();
        expect(said(r)).toContain(WINDOWS_LINE);
        expect(said(r)).toContain(PUBLIC_LINE);
        expect(r.link).toBeNull();
    });

    it('NETWORK-09: turns it on when tapped', () => {
        const r = share(read(OFF), true);
        r.click(r.button(NETWORK_SWITCH_LABEL));
        expect(r.set).toHaveBeenCalledWith(true);
    });

    it('NETWORK-09: a page on another device offers no switch it could not use', () => {
        const r = share(read(OFF), false);
        expect(r.button(NETWORK_SWITCH_LABEL)).toBeUndefined();
        expect(r.text()).toContain('only from GameSlate on the PC itself');
    });
});

describe('Share with another device, while other devices may connect', () => {
    it("NETWORK-10: on the PC, the QR code and the link are the PC's network link, not localhost", () => {
        const r = share(read(ON), true);
        expect(r.link).toBe('http://chimeraos.local:4310/');
        expect(r.button('Show QR code')).toBeDefined();
        expect(r.button('Copy link')).toBeDefined();
        expect(r.container.querySelector('.switch.on')).not.toBeNull();
    });

    it("NETWORK-10, PAIRING-05: on another device, the PC's link too, not the page's own https address", () => {
        expect(share(read(ON), false).link).toBe(ON.link);
    });

    it('PAIRING-36: gives the landing page by address under the link, and nothing when the PC has no home address', () => {
        expect(said(share(read(ON), true))).toContain(
            'If that doesn’t open, use http://192.168.1.250:4310/',
        );
        expect(said(share(read({ ...ON, addressLink: null }), true))).not.toContain(
            'If that doesn’t open',
        );
        expect(shareAddressLink(OFF)).toBeNull();
    });

    it('NETWORK-13: keeps the note under the switch, and the Windows line only on Windows', () => {
        expect(said(share(read(ON), true))).toContain(WINDOWS_LINE);
        const linux = share(read({ ...ON, pcOs: 'other' }), true);
        expect(said(linux)).not.toContain('Windows');
        expect(said(linux)).toContain(PUBLIC_LINE);
    });

    it('NETWORK-04: on another device, says turning it off disconnects it, and turns it off when tapped', () => {
        const r = share(read(ON), false);
        expect(r.text()).toContain('Turning it off disconnects this device too');
        r.click(r.button(NETWORK_SWITCH_LABEL));
        expect(r.set).toHaveBeenCalledWith(false);
        expect(share(read(ON), true).text()).not.toContain('disconnects this device');
    });

    it('NETWORK-14: kept on by the PC, it says so, and offers no switch', () => {
        const r = share(read({ ...ON, fixed: true, pcOs: 'other' }), false);
        expect(r.button(NETWORK_SWITCH_LABEL)).toBeUndefined();
        expect(r.text()).toContain(
            "Other devices on this network can connect: this PC keeps it that way, so a phone can't switch it off and lock itself out.",
        );
        /* the PC's own browser is the primary (pairing.md, decided 2026-12-18) */
        expect(r.text()).not.toMatch(/no screen|no browser/);
        expect(r.button('Show QR code')).toBeDefined();
    });

    it("NETWORK-09: a listener the PC couldn't open is said in its words, from its answer", () => {
        const r = share(
            read({ ...OFF, problem: "GameSlate couldn't listen on this computer: x" }),
            true,
        );
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(
            "GameSlate couldn't listen on this computer: x",
        );
    });

    it("NETWORK-09: a refusal is said in the PC's words, and the switch stays", () => {
        const r = share(read(OFF, "GameSlate couldn't listen on the network: in use"), true);
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(
            "GameSlate couldn't listen on the network: in use",
        );
        expect(r.button(NETWORK_SWITCH_LABEL)).toBeDefined();
    });
});

describe("Share's check of GameSlate's certificate (PAIRING-20)", () => {
    const FINGERPRINT_LINE = `GameSlate’s certificate: SHA-256 ${AUTHORITY.fingerprint}, valid until 2046-12-13. Optional: compare this with the installed certificate’s details on your device.`;

    it("PAIRING-20: the PC's own page shows the fingerprint, its end date and that it is optional", () => {
        const r = share(read({ ...ON, authority: AUTHORITY }), true);
        expect(said(r)).toContain(FINGERPRINT_LINE);
    });

    it('PAIRING-20: a page the PC gave no fingerprint shows none, and none while off', () => {
        expect(said(share(read(ON), false))).not.toContain('SHA-256');
        expect(said(share(read(OFF), true))).not.toContain('SHA-256');
    });
});

describe("Share's failed minute check (PAIRING-39)", () => {
    const WORDS =
        "GameSlate couldn't check this PC's secure address just now, so it keeps using https://chimeraos.local:4310/. It tries again every minute.";

    it("PAIRING-39: says the PC's words while the check fails, on the PC and on another device, and the link stays", () => {
        for (const local of [true, false]) {
            const r = share(read({ ...ON, checkProblem: WORDS }), local);
            expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(WORDS);
            expect(r.button('Copy link')).toBeDefined();
        }
        const kept = share(read({ ...ON, fixed: true, checkProblem: WORDS }), false);
        expect(kept.container.querySelector('[role="alert"]')?.textContent).toBe(WORDS);
    });

    it("PAIRING-39: says the failed check beside an address the PC couldn't listen on, neither hiding the other", () => {
        const r = share(read({ ...ON, problem: 'X', checkProblem: WORDS }), true);
        const alerts = [...r.container.querySelectorAll('[role="alert"]')].map(a => a.textContent);
        expect(alerts).toEqual(['X', WORDS]);
        const failed = share(read({ ...ON, checkProblem: WORDS }, 'refused here'), true);
        expect(
            [...failed.container.querySelectorAll('[role="alert"]')].map(a => a.textContent),
        ).toEqual(['refused here', WORDS]);
    });

    it('PAIRING-39: says nothing while checks pass', () => {
        expect(share(read(ON), true).container.querySelector('[role="alert"]')).toBeNull();
    });
});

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
