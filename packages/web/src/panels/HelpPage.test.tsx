import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { AUTHORITY, NETWORK_OFF, NETWORK_ON } from '../testing/shareNetwork.js';
import { CONNECT_QUESTION, HelpPage, PRIMARY_QUESTION, WIFI_QUESTION } from './HelpPage.js';
import { NetworkProvider } from './NetworkSwitch.js';

/* Settings → Help (docs/specs/settings.md, SETTINGS-846) */

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
const ALL = [WIFI_QUESTION, CONNECT_QUESTION, PRIMARY_QUESTION];

/** Help as the PC's answer to `GET /api/network` leaves it; null for a PC that never answers. */
async function help(network: NetworkAccessResponse | null, open: string | null = null) {
    vi.stubGlobal(
        'fetch',
        vi.fn(() =>
            network === null
                ? new Promise<Response>(() => undefined)
                : Promise.resolve(Response.json(network)),
        ),
    );
    const r = render(
        <NetworkProvider told={null}>
            <HelpPage open={open === null ? null : WIFI_QUESTION} />
        </NetworkProvider>,
    );
    document.body.append(r.container);
    await settle();
    const answer = (question: string) => {
        const button = r.button(question);
        if (button?.getAttribute('aria-expanded') === 'false') r.click(button);
        return (r.container.querySelector('.unpaired-answer')?.textContent ?? '').replace(
            /\s+/g,
            ' ',
        );
    };
    const opened = () =>
        [...r.container.querySelectorAll('[aria-expanded="true"]')].map(b => b.textContent);
    return { ...r, answer, opened };
}

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

describe('Help (SETTINGS-846)', () => {
    it('SETTINGS-846: has its three questions, closed, and answers one at a time', async () => {
        const r = await help(NETWORK_ON);
        expect(
            [...r.container.querySelectorAll('.unpaired-question')].map(b => b.textContent),
        ).toEqual(ALL);
        expect(r.opened()).toEqual([]);
        r.click(r.button(CONNECT_QUESTION));
        expect(r.opened()).toEqual([CONNECT_QUESTION]);
        r.click(r.button(PRIMARY_QUESTION));
        expect(r.opened()).toEqual([PRIMARY_QUESTION]);
        expect(r.container.querySelectorAll('.unpaired-answer')).toHaveLength(1);
        r.click(r.button(PRIMARY_QUESTION));
        expect(r.opened()).toEqual([]);
    });

    it('SETTINGS-846: from the i, the Wi-Fi question is open and in view', async () => {
        const seen = vi.fn();
        Element.prototype.scrollIntoView = seen;
        const r = await help(NETWORK_ON, WIFI_QUESTION);
        expect(r.opened()).toEqual([WIFI_QUESTION]);
        expect(seen).toHaveBeenCalled();
    });

    it('SETTINGS-846: answers before the PC does, and leaves out only what needs its word', async () => {
        const r = await help(null);
        const wifi = r.answer(WIFI_QUESTION);
        expect(wifi).toContain('Turn the switch off there');
        expect(wifi).toContain('Only devices you pair can see your game');
        expect(wifi).toContain('don’t continue');
        expect(wifi).not.toContain('SHA-256');
        expect(wifi).not.toContain('disconnects');
    });

    it('PAIRING-21, SETTINGS-846: says what the certificate gives away, and what going past the warning loses, on every page', async () => {
        for (const network of [null, NETWORK_ON, { ...NETWORK_ON, here: false, fixed: true }]) {
            const wifi = (await help(network)).answer(WIFI_QUESTION);
            expect(wifi).toContain(
                'Install the certificate only on your own devices: a device that has it trusts any site this PC signs for',
            );
            expect(wifi).toContain(
                'A device that went past the browser’s warning can’t check it is really your PC',
            );
        }
    });

    it('SETTINGS-846: a code that fails is answered truly on a device that has no Add a device', async () => {
        const phone = await help({ ...NETWORK_ON, here: false });
        expect(phone.answer(CONNECT_QUESTION)).toContain(
            'Press Add a device again, on the PC or the primary device, for a new one',
        );
    });

    it("PAIRING-20, SETTINGS-846: the certificate to compare is on the PC's own page only, while devices may connect", async () => {
        const pc = await help({ ...NETWORK_ON, authority: AUTHORITY });
        expect(pc.answer(WIFI_QUESTION)).toContain(AUTHORITY.fingerprint);
        expect(pc.answer(WIFI_QUESTION)).toContain('2046-12-13');
        for (const view of [NETWORK_ON, NETWORK_OFF]) {
            const r = await help(view);
            expect(r.answer(WIFI_QUESTION)).not.toContain('SHA-256');
        }
    });

    it('NETWORK-04, NETWORK-14, SETTINGS-846: says turning it off disconnects the device in hand, and nothing false of a switch the PC keeps', async () => {
        const phone = await help({ ...NETWORK_ON, here: false });
        expect(phone.answer(WIFI_QUESTION)).toContain(
            'Turning it off disconnects this device too: only the PC can turn it back on',
        );
        const pc = await help(NETWORK_ON);
        expect(pc.answer(WIFI_QUESTION)).not.toContain('disconnects');
        const kept = await help({ ...NETWORK_ON, here: false, fixed: true });
        expect(kept.answer(WIFI_QUESTION)).toContain('This PC keeps sharing on');
        expect(kept.answer(WIFI_QUESTION)).not.toMatch(/Turn the switch off|disconnects/);
    });

    it('NETWORK-13, SETTINGS-846: It won’t connect names what to check, and Windows’ question only on Windows', async () => {
        const windows = await help(NETWORK_ON);
        const said = windows.answer(CONNECT_QUESTION);
        for (const part of ['same Wi-Fi', 'VPN', 'choose Allow', 'certificate', 'Add a device'])
            expect(said).toContain(part);
        const other = await help({ ...NETWORK_ON, pcOs: 'other' });
        expect(other.answer(CONNECT_QUESTION)).not.toContain('Windows');
    });
});
