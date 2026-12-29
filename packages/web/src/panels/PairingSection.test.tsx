import { act } from 'react';
import { describe, expect, it } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { mayChangeOf } from '../hooks/usePairing.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import {
    NOT_MAIN_NOTE,
    NO_MAIN_NOTE,
    PAIRED_NOTE,
    PairingSection,
    UNPAIRED_NOTE,
} from './PairingSection.js';

const CODE = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '1234 5678',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 300,
};
const ON_PC: PairingView = {
    asker: 'pc',
    devices: [
        {
            id: 'd1',
            name: 'iPad · Safari',
            lastSeen: Date.UTC(2026, 11, 18, 9),
            connected: false,
            main: false,
        },
        {
            id: 'd2',
            name: 'Android · Chrome',
            lastSeen: Date.UTC(2026, 11, 18),
            connected: true,
            main: false,
        },
    ],
    pending: [{ id: 'c9', expiresInS: 130 }],
    main: 'pc',
};

const devicesIn = (r: ReturnType<typeof render>) => [
    ...r.container.querySelectorAll('[aria-labelledby="your-devices"] > li'),
];
const flat = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ');

describe('PairingSection on the PC', () => {
    it('PAIRING-11: Add a device shows the code link as a QR code, the landing link first, and how long it lasts', () => {
        const api = pairingApi({ code: CODE });
        const r = render(<PairingSection api={api} />);
        expect(r.container.querySelector(`[aria-label="QR code for ${CODE.link}"]`)).not.toBeNull();
        expect(flat(r.container.textContent)).toContain(
            `Set up the new device first: open ${CODE.landingLink} on it and follow the steps, installing GameSlate's certificate, even where it's offered rather than asked. Then scan this code.`,
        );
        expect(r.text()).toContain('It works once, for 5 minutes.');
        /* the landing link never carries the code */
        expect(r.text()).not.toContain(`${CODE.landingLink}#pair`);
        r.click(r.button('Done'));
        expect(api.closeCode).toHaveBeenCalled();
    });

    it('PAIRING-115: Add a device shows the short code, four and four, under the QR code, and it is in no link', () => {
        const r = render(<PairingSection api={pairingApi({ code: CODE })} />);
        const digits = r.container.querySelector('.pairing-short-code');
        expect(digits?.textContent).toBe('1234 5678');
        expect(flat(digits?.parentElement?.textContent)).toBe('Or type this code: 1234 5678');
        const qr = r.container.querySelector(`[aria-label="QR code for ${CODE.link}"]`);
        expect(qr?.compareDocumentPosition(digits as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(CODE.link + CODE.landingLink).not.toMatch(/1234\s?5678/);
    });

    it('PAIRING-115: once wrong tries used up the typed half, the digits are gone and the page says to make a new code', () => {
        const view: PairingView = {
            asker: 'pc',
            devices: [],
            pending: [{ id: CODE.id, expiresInS: 200, typedUsedUp: true }],
            main: 'pc',
        };
        const r = render(<PairingSection api={pairingApi({ code: CODE, view })} />);
        expect(r.container.querySelector('.pairing-short-code')).toBeNull();
        expect(r.text()).not.toContain('1234');
        expect(flat(r.text())).toContain(
            'The typed code no longer works: make a new code to type one.',
        );
        /* the link's half is untouched */
        expect(r.container.querySelector(`[aria-label="QR code for ${CODE.link}"]`)).not.toBeNull();
    });

    it('PAIRING-115: a code whose typed half is not used up keeps its digits', () => {
        const view: PairingView = {
            asker: 'pc',
            devices: [],
            pending: [{ id: CODE.id, expiresInS: 200, typedUsedUp: false }],
            main: 'pc',
        };
        const r = render(<PairingSection api={pairingApi({ code: CODE, view })} />);
        expect(r.container.querySelector('.pairing-short-code')?.textContent).toBe('1234 5678');
    });

    it('PAIRING-115: closing Settings without Done drops the code, so reopening does not show its digits', () => {
        const api = pairingApi({ code: CODE });
        const r = render(<PairingSection api={api} />);
        expect(api.closeCode).not.toHaveBeenCalled();
        r.unmount();
        expect(api.closeCode).toHaveBeenCalledTimes(1);
    });

    it('PAIRING-11: offers Add a device and asks the PC for a code', () => {
        const api = pairingApi();
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Add a device'));
        expect(api.add).toHaveBeenCalled();
    });

    it('PAIRING-13, 14: lists each device by name and when it was last seen, with Remove', () => {
        const api = pairingApi({ view: ON_PC });
        const r = render(<PairingSection api={api} />);
        const rows = devicesIn(r);
        /* the PC's own browser is the primary device here, so its row comes first */
        expect(rows.map(row => row.querySelector('.settings-row-title')?.textContent)).toEqual([
            'This PC',
            'iPad · Safari',
            'Android · Chrome',
        ]);
        expect(rows[1]?.querySelector('.device-seen')?.textContent).toMatch(/^Last seen .*2026/);
        expect(rows[2]?.querySelector('.device-seen')?.textContent).toBe('Connected now');
        r.click(rows[1]?.querySelector('button') ?? undefined);
        /* it asks first (SETTINGS-742, DeviceList.test.tsx): a press alone removes nothing */
        r.click(r.button('Remove'));
        expect(api.remove).not.toHaveBeenCalled();
    });

    it('PAIRING-13: lists each pending code with its minutes left and Cancel', () => {
        const api = pairingApi({ view: ON_PC });
        const r = render(<PairingSection api={api} />);
        const row = r.container.querySelector('[aria-label="Pending codes"] li');
        expect(row?.textContent).toContain('3 min left');
        const cancel = row?.querySelector('button');
        if (!cancel) throw new Error('no Cancel');
        r.click(cancel);
        expect(api.cancel).toHaveBeenCalledWith('c9');
    });

    it('PAIRING-18, 62: Factory reset… asks first in a dialog, and No changes nothing', () => {
        const api = pairingApi({ view: ON_PC });
        const r = render(<PairingSection api={api} />);
        /* attached, so the focus can be read */
        document.body.append(r.container);
        expect(r.text()).not.toContain('Reset pairing');
        r.click(r.button('Factory reset…'));
        const dialog = r.container.querySelector('[role="alertdialog"]');
        expect(dialog?.getAttribute('aria-label')).toBe('Factory reset');
        expect(dialog?.textContent).toContain(
            'Factory reset GameSlate? Every device is removed, including the primary one. The next device to open GameSlate becomes the primary device.',
        );
        /* No is the default: it has the focus */
        expect(document.activeElement?.textContent).toBe('No');
        r.click(r.button('No'));
        expect(api.reset).not.toHaveBeenCalled();
        expect(r.container.querySelector('[role="alertdialog"]')).toBeNull();
        r.click(r.button('Factory reset…'));
        r.click(r.button('Yes'));
        expect(api.reset).toHaveBeenCalledTimes(1);
        r.container.remove();
    });

    it('PAIRING-62: a dialog dismissed with Escape resets nothing', () => {
        const api = pairingApi({ view: ON_PC });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Factory reset…'));
        const dialog = r.container.querySelector('[role="alertdialog"]');
        if (!dialog) throw new Error('no dialog');
        act(() => {
            dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        expect(r.container.querySelector('[role="alertdialog"]')).toBeNull();
        expect(api.reset).not.toHaveBeenCalled();
    });

    it("PAIRING-62: the PC's own browser as the only primary device can still be reset", () => {
        const api = pairingApi({ view: { asker: 'pc', main: 'pc', devices: [], pending: [] } });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Factory reset…'));
        r.click(r.button('Yes'));
        expect(api.reset).toHaveBeenCalledTimes(1);
    });

    it('PAIRING-62: nothing to reset, no primary device, no button', () => {
        const api = pairingApi({ view: { asker: 'pc', main: 'none', devices: [], pending: [] } });
        const r = render(<PairingSection api={api} />);
        expect(r.container.textContent).not.toContain('Factory reset');
    });
});

describe('the primary device (PAIRING-60, 64)', () => {
    const MAIN_PHONE: PairingView = {
        asker: 'primary',
        name: 'iPhone · Safari',
        devices: [
            { id: 'd1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: true },
            { id: 'd2', name: 'Android · Chrome', lastSeen: 0, connected: false, main: false },
        ],
        pending: [],
    };

    it('PAIRING-60: the primary device is offered Add a device and the Devices list, which marks it', () => {
        const api = pairingApi({ view: MAIN_PHONE });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Add a device'));
        expect(api.add).toHaveBeenCalled();
        expect(devicesIn(r)).toHaveLength(2);
        expect(devicesIn(r)[0]?.textContent).toContain('Primary device');
    });

    it('PAIRING-64: the Devices list marks the primary device, which has no Remove: another device has one', () => {
        const r = render(<PairingSection api={pairingApi({ view: MAIN_PHONE })} />);
        const [main, other] = devicesIn(r);
        expect(main?.textContent).toContain('Primary device');
        expect(other?.textContent).not.toContain('Primary device');
        r.click(main?.querySelector('button') ?? undefined);
        expect(r.button('Remove')).toBeUndefined();
        r.click(other?.querySelector('button') ?? undefined);
        expect(r.button('Remove')).not.toBeUndefined();
    });

    it("PAIRING-64: the PC's own page says when it is the primary device", () => {
        const r = render(<PairingSection api={pairingApi()} />);
        expect(r.text()).toContain('This PCPrimary device');
        const none = render(
            <PairingSection
                api={pairingApi({ view: { asker: 'pc', devices: [], pending: [], main: 'none' } })}
            />,
        );
        expect(none.text()).not.toContain('Primary device');
    });

    it('PAIRING-64: the PC’s own page names a device that is the primary device', () => {
        const r = render(
            <PairingSection
                api={pairingApi({
                    view: {
                        asker: 'pc',
                        devices: [
                            {
                                id: 'd1',
                                name: 'iPhone · Safari',
                                lastSeen: 0,
                                connected: true,
                                main: true,
                            },
                        ],
                        pending: [],
                        main: 'device',
                    },
                })}
            />,
        );
        expect(r.text()).toContain('Connected nowPrimary device');
    });

    it('PAIRING-64: a device says there is no primary device when there is none, not that it is not it', () => {
        for (const asker of [
            { asker: 'unpaired', hasMain: false },
            { asker: 'paired', name: 'x', hasMain: false },
        ] as const) {
            const r = render(<PairingSection api={pairingApi({ view: asker })} />);
            expect(r.text()).toContain(NO_MAIN_NOTE);
            expect(r.text()).not.toContain(NOT_MAIN_NOTE);
        }
    });

    it('PAIRING-64: another device says it is not the primary one', () => {
        const paired = render(
            <PairingSection
                api={pairingApi({ view: { asker: 'paired', name: 'x', hasMain: true } })}
            />,
        );
        expect(paired.text()).toContain(NOT_MAIN_NOTE);
        const main = render(<PairingSection api={pairingApi({ view: MAIN_PHONE })} />);
        expect(main.text()).not.toContain(NOT_MAIN_NOTE);
    });
});

describe('PairingSection on another device', () => {
    it('PAIRING-17: an unpaired device is told where to add it, and offered nothing to manage', () => {
        const r = render(
            <PairingSection api={pairingApi({ view: { asker: 'unpaired', hasMain: true } })} />,
        );
        expect(r.text()).toBe(`${UNPAIRED_NOTE}${NOT_MAIN_NOTE}`);
        expect(r.container.querySelector('button')).toBeNull();
    });

    it('PAIRING-27, 137: a paired device is told it is paired, may name itself, and is offered nothing else to manage', () => {
        const api = pairingApi({ view: { asker: 'paired', name: 'iPad · Safari', hasMain: true } });
        const r = render(<PairingSection api={api} />);
        expect(r.text()).toContain(`${PAIRED_NOTE}`);
        expect(r.text()).toContain(`${NOT_MAIN_NOTE}`);
        r.click(r.container.querySelector<HTMLButtonElement>('.device-row') ?? undefined);
        expect([...r.container.querySelectorAll('button')].map(b => b.textContent)).toEqual([
            'iPad · SafariConnected now',
            'Rename',
        ]);
        r.click(r.button('Rename'));
        r.click(r.button('Save'));
        /* the page sends no id: the PC knows which device asks */
        expect(api.rename).toHaveBeenCalledExactlyOnceWith(null, '');
    });

    it('says nothing until the PC answers, then its reason when it fails', () => {
        expect(render(<PairingSection api={pairingApi({ view: undefined })} />).text()).toBe('');
        const failed = render(
            <PairingSection api={pairingApi({ view: undefined, error: 'HTTP 500' })} />,
        );
        expect(failed.text()).toBe('HTTP 500');
    });
});

describe('mayChangeOf', () => {
    const rows: [PairingView | undefined, boolean | undefined][] = [
        [undefined, undefined],
        [{ asker: 'unpaired', hasMain: true }, false],
        [{ asker: 'paired', name: 'x', hasMain: true }, true],
        [{ asker: 'primary', name: 'x', devices: [], pending: [] }, true],
        [{ asker: 'pc', devices: [], pending: [], main: 'pc' }, true],
    ];
    it.each(rows)('PAIRING-16: %j may change: %s', (view, may) => {
        expect(mayChangeOf(view)).toBe(may);
    });
});
