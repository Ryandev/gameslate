import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse, PairingCode, PairingView } from '@gameslate/sdk';
import { useShareStep } from '../hooks/useShareStep.js';
import type { PairingApi } from '../hooks/usePairing.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { NETWORK_OFF as OFF, NETWORK_ON as ON } from '../testing/shareNetwork.js';
import { NETWORK_SWITCH_LABEL } from './NetworkSwitch.js';
import { UNPAIRED_NOTE } from './pairing-notes.js';
import { ADD_ELSEWHERE, NO_MAIN_NOTE, PUBLIC_WIFI, SharePage } from './SharePage.js';

/* Settings → Share with another device: the page itself, and Add a device under it
 * (docs/specs/settings.md, SETTINGS-843, 847; network-access.md, NETWORK-44; pairing.md,
 * PAIRING-141 to 143) */

const CODE: PairingCode = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '1234 5678',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 900,
};
const waiting = (id: string, typedUsedUp?: boolean): PairingView => ({
    asker: 'pc',
    devices: [],
    pending: [{ id, expiresInS: 130, ...(typedUsedUp === undefined ? {} : { typedUsedUp }) }],
    main: 'pc',
});
const PRIMARY: PairingView = {
    asker: 'primary',
    name: 'iPhone · Safari',
    devices: [
        { id: 'd1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: true },
        { id: 'd2', name: 'Android · Chrome', lastSeen: 0, connected: false, main: false },
    ],
    pending: [],
};
const PAIRED: PairingView = { asker: 'paired', name: 'iPad · Safari', hasMain: true };

interface Shown {
    network?: NetworkAccessResponse;
    /** a refused change, in the PC's words */
    refused?: string;
    api?: Partial<PairingApi>;
}

/** Share over the address bar, as Settings has it, with a code that Add a device makes at once. */
function share(o: Shown = {}) {
    const set = vi.fn<(lan: boolean) => void>();
    const api = pairingApi(o.api);
    function Page() {
        const { step, go } = useShareStep();
        const [code, setCode] = useState<PairingCode | null>(api.code);
        return (
            <SharePage
                disc={null}
                network={{ view: o.network ?? ON, error: o.refused ?? null }}
                setNetwork={set}
                step={step}
                goStep={go}
                pairing={{
                    ...api,
                    code,
                    add: () => {
                        api.add();
                        setCode(CODE);
                    },
                    closeCode: () => {
                        api.closeCode();
                        setCode(null);
                    },
                }}
            />
        );
    }
    const r = render(<Page />);
    document.body.append(r.container);
    const said = () => r.text().replace(/\s+/g, ' ');
    const alerts = () =>
        [...r.container.querySelectorAll('[role="alert"]')].map(a => a.textContent);
    const i = () => r.container.querySelector<HTMLAnchorElement>('a.share-i');
    return { ...r, set, api, said, alerts, i };
}

/** The last thing the player did was a key press, or a touch. */
const byKey = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
const byTouch = () => window.dispatchEvent(new Event('pointerdown'));

beforeEach(() => {
    window.location.hash = '#settings/share';
    byTouch();
});
afterEach(() => {
    document.body.replaceChildren();
    window.location.hash = '';
});

const WINDOWS_LINE =
    'Windows may ask whether to allow GameSlate on public and private networks. Choose Allow.';

describe('the switch and its one line (NETWORK-44)', () => {
    it('NETWORK-44, NETWORK-09, SETTINGS-08, SETTINGS-843: on, it is the switch, its line with the i, Add a device and the devices, and nothing else', () => {
        const r = share({ api: { view: PRIMARY } });
        const parts = [...(r.container.querySelector('.share-page')?.children ?? [])].map(e =>
            e.textContent?.replace(/\s+/g, ' ').trim(),
        );
        expect(parts).toHaveLength(3);
        expect(parts[0]).toBe(`${NETWORK_SWITCH_LABEL}${PUBLIC_WIFI}`);
        expect(parts[1]).toBe('Add a device');
        expect(parts[2]).toMatch(/^Your devices/);
        expect(r.container.querySelector('.switch.on')).not.toBeNull();
        for (const gone of ['QR', 'Copy link', 'certificate', 'http', 'Factory reset', 'encrypted'])
            expect(r.said()).not.toContain(gone);
        expect(r.container.querySelector('.share-qr')).toBeNull();
        r.click(r.button(NETWORK_SWITCH_LABEL));
        expect(r.set).toHaveBeenCalledExactlyOnceWith(false);
    });

    it('NETWORK-44, NETWORK-09: off on the PC, it says why to turn it on, and offers no device and no Add a device', () => {
        const r = share({ network: OFF });
        expect(r.said()).toContain('Turn this on to use GameSlate on a phone or tablet.');
        expect(r.said()).toContain(WINDOWS_LINE);
        expect(r.said()).not.toContain(PUBLIC_WIFI);
        expect(r.i()).toBeNull();
        expect(r.button('Add a device')).toBeUndefined();
        expect(r.said()).not.toContain('Your devices');
        r.click(r.button(NETWORK_SWITCH_LABEL));
        expect(r.set).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('NETWORK-44, NETWORK-13: Windows’ line only on Windows, on the PC, while it is off or was turned on here', () => {
        expect(share({ network: { ...OFF, pcOs: 'other' } }).said()).not.toContain('Windows');
        expect(share({ network: ON }).said()).not.toContain('Windows');
    });

    it('NETWORK-44, NETWORK-09: off, a page on another device offers no switch it could not use', () => {
        const r = share({ network: { ...OFF, here: false } });
        expect(r.button(NETWORK_SWITCH_LABEL)).toBeUndefined();
        expect(r.said()).toBe('Other devices can be let in only from GameSlate on the PC itself.');
    });

    it('NETWORK-44, NETWORK-14: kept on by the PC, it says so with the i, and offers no switch', () => {
        const r = share({ network: { ...ON, fixed: true, pcOs: 'other', here: false } });
        expect(r.button(NETWORK_SWITCH_LABEL)).toBeUndefined();
        expect(r.said()).toContain(
            'This PC keeps sharing on, so other devices can always connect.',
        );
        expect(r.said()).not.toContain(PUBLIC_WIFI);
        expect(r.i()).not.toBeNull();
        expect(r.button('Add a device')).toBeDefined();
    });

    it("NETWORK-09, PAIRING-39, SETTINGS-843: what is wrong is said in the PC's words, each its own, and the page stays", () => {
        const wrong = { ...ON, problem: 'not listening', checkProblem: 'no check' };
        const r = share({ network: wrong, api: { error: 'pairing refused' } });
        expect(r.alerts()).toEqual(['not listening', 'no check', 'pairing refused']);
        expect(r.button('Add a device')).toBeDefined();
        expect(share({ network: ON }).alerts()).toEqual([]);
        const refused = share({ network: OFF, refused: 'in use' });
        expect(refused.alerts()).toEqual(['in use']);
        expect(refused.button(NETWORK_SWITCH_LABEL)).toBeDefined();
    });
});

describe('the i (SETTINGS-847)', () => {
    it('SETTINGS-847: is a link to its question in Help, outside the switch: a press goes there and turns nothing off', () => {
        const r = share();
        const i = r.i();
        expect(i?.getAttribute('aria-label')).toBe('Is it safe on public Wi-Fi?');
        expect(i?.getAttribute('href')).toBe('#settings/share/help');
        expect(i?.closest('button, [role="switch"]')).toBeNull();
        r.click(i ?? undefined);
        expect(r.set).not.toHaveBeenCalled();
        expect(window.location.hash).toBe('#settings/share/help');
        expect(r.container.querySelector('[aria-expanded="true"]')?.textContent).toBe(
            'Is it safe on public Wi-Fi?',
        );
    });

    it('SETTINGS-846, SETTINGS-847: opened by key, the question is in focus; by touch it is not', () => {
        for (const [press, focused] of [
            [byKey, true],
            [byTouch, false],
        ] as const) {
            window.location.hash = '#settings/share';
            const r = share();
            press();
            r.click(r.i() ?? undefined);
            const question = r.container.querySelector('[aria-expanded="true"]');
            expect(question).not.toBeNull();
            expect(document.activeElement === question).toBe(focused);
            r.unmount();
        }
    });

    const backFrom = (press: () => void, open: (r: ReturnType<typeof share>) => void) => {
        const r = share();
        open(r);
        press();
        act(() => {
            window.location.hash = '#settings/share';
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
        return r;
    };
    const help = (r: ReturnType<typeof share>) => r.click(r.i() ?? undefined);
    const add = (r: ReturnType<typeof share>) => r.click(r.button('Add a device'));

    it('SETTINGS-847, STEAMENTRY-27: back by key, what opened the page has the focus again; by touch nothing takes it', () => {
        const fromHelp = backFrom(byKey, help);
        expect(document.activeElement).toBe(fromHelp.i());
        const fromAdd = backFrom(byKey, add);
        expect(document.activeElement).toBe(fromAdd.button('Add a device'));
        const touched = backFrom(byTouch, help);
        expect(document.activeElement).not.toBe(touched.i());
    });
});

describe('Add a device (PAIRING-141)', () => {
    it('PAIRING-11, PAIRING-141: a press makes a code and opens its page: the address by IP as a QR code and in words, the name to try, then the eight digits', () => {
        const r = share();
        r.click(r.button('Add a device'));
        expect(r.api.add).toHaveBeenCalledOnce();
        expect(window.location.hash).toBe('#settings/share/add');
        const steps = [...r.container.querySelectorAll('.add-step')].map(s =>
            s.textContent?.replace(/\s+/g, ' '),
        );
        expect(steps).toEqual([
            '1Scan this with your phone’s camerahttp://192.168.1.250:4310Doesn’t open? Try http://chimeraos.local:4310',
            '2Type this code when it asksFollow the steps on your phone first12345678Works once, for 15 minutes',
        ]);
        expect(
            r.container.querySelector('[aria-label="QR code for http://192.168.1.250:4310/"]'),
        ).not.toBeNull();
        expect(r.container.querySelectorAll('.code-group')).toHaveLength(2);
        expect(r.container.querySelectorAll('.code-box')).toHaveLength(8);
        expect(r.container.querySelector('.code-boxes')?.getAttribute('aria-label')).toBe(
            'Code 1234 5678',
        );
    });

    it('PAIRING-12, PAIRING-101, PAIRING-141: neither the QR code nor an address holds a code, and the https link is not on the page', () => {
        const r = share();
        r.click(r.button('Add a device'));
        const html = r.container.innerHTML;
        expect(html).not.toContain('#pair');
        expect(html).not.toContain('https://');
        expect(r.container.querySelectorAll('[aria-label^="QR code for"]')).toHaveLength(1);
        expect(html).not.toMatch(/http:\/\/[^"<\s]*(1234|AAAA)/);
    });

    it('PAIRING-05, PAIRING-141: where the PC has no address of its own the QR code is the name, and nothing is said to try instead', () => {
        const r = share({ network: { ...ON, addressLink: null } });
        r.click(r.button('Add a device'));
        expect(r.container.querySelector('.share-qr')?.getAttribute('aria-label')).toBe(
            'QR code for http://chimeraos.local:4310/',
        );
        expect(r.said()).not.toContain('Doesn’t open?');
    });

    it('PAIRING-141, PAIRING-115: Done, a step back and leaving Settings each take the digits off the page', async () => {
        const done = share();
        done.click(done.button('Add a device'));
        done.click(done.button('Done'));
        await vi.waitFor(() => expect(window.location.hash).toBe('#settings/share'));
        await act(async () => {});
        expect(done.api.closeCode).toHaveBeenCalledOnce();
        expect(done.said()).not.toContain('5678');
        expect(window.location.hash).toBe('#settings/share');
        expect(done.button('Add a device')).toBeDefined();

        const back = share();
        back.click(back.button('Add a device'));
        act(() => {
            window.location.hash = '#settings/share';
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
        expect(back.api.closeCode).toHaveBeenCalledOnce();
        expect(back.button('Add a device')).toBeDefined();

        const left = share();
        left.click(left.button('Add a device'));
        expect(left.api.closeCode).not.toHaveBeenCalled();
        left.unmount();
        expect(left.api.closeCode).toHaveBeenCalledOnce();
    });

    it('PAIRING-141: its address alone makes no code: it is Share', () => {
        window.location.hash = '#settings/share/add';
        const r = share();
        expect(r.api.add).not.toHaveBeenCalled();
        expect(r.container.querySelector('.add-view')).toBeNull();
        expect(r.button('Add a device')).toBeDefined();
        expect(window.location.hash).toBe('#settings/share');
    });

    it('PAIRING-141: a device that may not add others is shown no code, though one is still held', () => {
        const r = share({ api: { code: CODE, view: PAIRED } });
        expect(r.container.querySelector('.add-view')).toBeNull();
        expect(window.location.hash).toBe('#settings/share');
    });

    it('PAIRING-142: after five wrong tries the digits give way to words and Make a new code', () => {
        const r = share({ api: { code: CODE, view: waiting(CODE.id, true) } });
        expect(r.said()).not.toContain('5678');
        expect(r.container.querySelector('.code-boxes')).toBeNull();
        expect(r.said()).toContain('That code stopped working after five wrong tries.');
        r.click(r.button('Make a new code'));
        expect(r.api.renew).toHaveBeenCalledOnce();
        const fine = share({ api: { code: CODE, view: waiting(CODE.id, false) } });
        expect(fine.container.querySelectorAll('.code-box')).toHaveLength(8);
        expect(fine.button('Make a new code')).toBeUndefined();
    });

    it('PAIRING-141: a refusal while the page is open is said on it', () => {
        const r = share({ api: { code: CODE, view: waiting(CODE.id), error: 'no more codes' } });
        expect(r.container.querySelector('.add-view')).not.toBeNull();
        expect(r.alerts()).toEqual(['no more codes']);
    });
});

describe('a code still waiting (PAIRING-143)', () => {
    it('PAIRING-13, PAIRING-143: is one quiet row under the devices, with its minutes left and Cancel', () => {
        const r = share({ api: { view: waiting('c9') } });
        const row = r.container.querySelector('[aria-label="Codes waiting"] li');
        expect(row?.textContent).toBe('A code is waiting · 3 min leftCancel');
        expect(r.container.querySelector('.share-page')?.lastElementChild).toBe(row?.parentElement);
        r.click(row?.querySelector('button') ?? undefined);
        expect(r.api.cancel).toHaveBeenCalledExactlyOnceWith('c9');
    });
});

describe('who may do what here', () => {
    it('PAIRING-60, PAIRING-64: the primary device adds and removes devices, and the list marks it', () => {
        const r = share({ api: { view: PRIMARY } });
        expect(r.button('Add a device')).toBeDefined();
        const rows = r.container.querySelectorAll('[aria-labelledby="your-devices"] > li');
        expect(rows).toHaveLength(2);
        expect(rows[0]?.textContent).toContain('Primary device');
        expect(rows[1]?.textContent).not.toContain('Primary device');
    });

    it('PAIRING-27, PAIRING-64, PAIRING-137, SETTINGS-843: a paired device is told where to add one, and has its own row, to name itself', () => {
        const r = share({ network: { ...ON, here: false }, api: { view: PAIRED } });
        expect(r.said()).toContain(ADD_ELSEWHERE);
        expect(r.button('Add a device')).toBeUndefined();
        expect(r.said()).toContain('This device');
        expect(r.said()).not.toContain('Your devices');
        r.click(r.container.querySelector<HTMLButtonElement>('.device-row') ?? undefined);
        expect(
            [...r.container.querySelectorAll('.device-actions button')].map(b => b.textContent),
        ).toEqual(['Rename']);
        r.click(r.button('Rename'));
        r.click(r.button('Save'));
        /* the page sends no id: the PC knows which device asks */
        expect(r.api.rename).toHaveBeenCalledExactlyOnceWith(null, '');
    });

    it('PAIRING-17: an unpaired device is told where to add it, and has no row', () => {
        const r = share({ api: { view: { asker: 'unpaired', hasMain: true } } });
        expect(r.said()).toContain(UNPAIRED_NOTE);
        expect(r.button('Add a device')).toBeUndefined();
        expect(r.container.querySelector('.device-row')).toBeNull();
    });

    it('PAIRING-64: with no primary device yet, a device is told so, not to use it', () => {
        for (const view of [
            { asker: 'unpaired', hasMain: false },
            { asker: 'paired', name: 'x', hasMain: false },
        ] as const) {
            const r = share({ api: { view } });
            expect(r.said()).toContain(NO_MAIN_NOTE);
            expect(r.said()).not.toContain(ADD_ELSEWHERE);
        }
    });

    it('SETTINGS-843: offers nothing to manage until the PC says who this page is', () => {
        const r = share({ api: { view: undefined } });
        expect(r.button('Add a device')).toBeUndefined();
        expect(r.said()).toBe(`${NETWORK_SWITCH_LABEL}${PUBLIC_WIFI}`);
    });
});
