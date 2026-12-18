import { describe, expect, it } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { mayChangeOf } from '../hooks/usePairing.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { PAIRED_NOTE, PairingSection, UNPAIRED_NOTE } from './PairingSection.js';

const CODE = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 300,
};
const ON_PC: PairingView = {
    asker: 'pc',
    devices: [
        { id: 'd1', name: 'iPad · Safari', lastSeen: Date.UTC(2026, 11, 18, 9), connected: false },
        { id: 'd2', name: 'Android · Chrome', lastSeen: Date.UTC(2026, 11, 18), connected: true },
    ],
    pending: [{ id: 'c9', expiresInS: 130 }],
};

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

    it('PAIRING-11: offers Add a device and asks the PC for a code', () => {
        const api = pairingApi();
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Add a device'));
        expect(api.add).toHaveBeenCalled();
    });

    it('PAIRING-13, 14: lists each device by name and when it was last seen, with Remove', () => {
        const api = pairingApi({ view: ON_PC });
        const r = render(<PairingSection api={api} />);
        const rows = [...r.container.querySelectorAll('[aria-label="Devices"] li')];
        expect(rows.map(row => row.querySelector('.pairing-name')?.textContent)).toEqual([
            'iPad · Safari',
            'Android · Chrome',
        ]);
        expect(rows[0]?.querySelector('.pairing-seen')?.textContent).toMatch(/^Last seen .*2026/);
        expect(rows[1]?.querySelector('.pairing-seen')?.textContent).toBe('Connected now');
        const remove = rows[0]?.querySelector('button');
        if (!remove) throw new Error('no Remove');
        r.click(remove);
        expect(api.remove).toHaveBeenCalledWith('d1');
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

    it('PAIRING-18: Reset pairing… asks first, and Keep them changes nothing', () => {
        const api = pairingApi({ view: ON_PC });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Reset pairing…'));
        expect(r.text()).toContain('Remove every paired device and pending code?');
        r.click(r.button('Keep them'));
        expect(api.reset).not.toHaveBeenCalled();
        r.click(r.button('Reset pairing…'));
        r.click(r.button('Remove them all'));
        expect(api.reset).toHaveBeenCalledTimes(1);
    });
});

describe('PairingSection on another device', () => {
    it('PAIRING-17: an unpaired device is told where to add it, and offered nothing to manage', () => {
        const r = render(<PairingSection api={pairingApi({ view: { asker: 'unpaired' } })} />);
        expect(r.text()).toBe(UNPAIRED_NOTE);
        expect(r.container.querySelector('button')).toBeNull();
    });

    it('PAIRING-27: a paired device is told it is paired, and offered nothing to manage', () => {
        const r = render(
            <PairingSection
                api={pairingApi({ view: { asker: 'paired', name: 'iPad · Safari' } })}
            />,
        );
        expect(r.text()).toBe(PAIRED_NOTE);
        expect(r.container.querySelector('button')).toBeNull();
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
        [{ asker: 'unpaired' }, false],
        [{ asker: 'paired', name: 'x' }, true],
        [{ asker: 'pc', devices: [], pending: [] }, true],
    ];
    it.each(rows)('PAIRING-16: %j may change: %s', (view, may) => {
        expect(mayChangeOf(view)).toBe(may);
    });
});
