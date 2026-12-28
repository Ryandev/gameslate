import { act } from 'react';
import { describe, expect, it } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { PairingSection } from './PairingSection.js';

/* PAIRING-79: Make main on the PC's own Devices list. */

const device = (id: string, over: { main?: boolean; seen?: number } = {}) => ({
    id,
    name: 'iPad · Safari',
    lastSeen: over.seen ?? Date.UTC(2026, 11, 18, 9),
    connected: false,
    main: over.main ?? false,
});
const VIEW: PairingView = {
    asker: 'pc',
    devices: [device('old', { main: true }), device('new', { seen: Date.UTC(2026, 11, 20, 18) })],
    pending: [],
    main: 'device',
};
const flat = (t: string) => t.replace(/\s+/g, ' ');

describe('Make main (PAIRING-79)', () => {
    it('PAIRING-79: every device but the main one has Make main, and the main device has none', () => {
        const r = render(<PairingSection api={pairingApi({ view: VIEW })} />);
        const rows = [...r.container.querySelectorAll('[aria-label="Devices"] li')];
        expect(rows.map(row => row.textContent?.includes('Make main'))).toEqual([false, true]);
    });

    it("PAIRING-79: the main device's own page, which isn't the PC's, offers no Make main", () => {
        const view: PairingView = {
            asker: 'primary',
            name: 'iPad · Safari',
            devices: VIEW.asker === 'pc' ? VIEW.devices : [],
            pending: [],
        };
        const r = render(<PairingSection api={pairingApi({ view })} />);
        expect(r.text()).not.toContain('Make main');
    });

    it('PAIRING-79: asks first, naming the device and when it was last seen and that the old one stays paired, with No the default', () => {
        const api = pairingApi({ view: VIEW });
        const r = render(<PairingSection api={api} />);
        /* attached, so the focus can be read */
        document.body.append(r.container);
        r.click(r.button('Make main'));
        const dialog = r.container.querySelector('[role="alertdialog"]');
        expect(flat(dialog?.textContent ?? '')).toMatch(
            /^Make iPad · Safari \(last seen .*2026.*\) the main device\? iPad · Safari stays paired but is no longer the main device\./,
        );
        expect(api.makeMain).not.toHaveBeenCalled();
        expect(document.activeElement?.textContent).toBe('No');
        expect(r.button('Yes')).toBeDefined();
    });

    it('PAIRING-79: No sends nothing and closes the question', () => {
        const api = pairingApi({ view: VIEW });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Make main'));
        r.click(r.button('No'));
        expect(api.makeMain).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(r.container.querySelector('[role="alertdialog"]')).toBeNull();
    });

    it('PAIRING-79: Yes asks the PC for that device, then offers Remove for the old main device, and Remove removes it', async () => {
        const api = pairingApi({ view: VIEW });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Make main'));
        await act(() => {
            r.button('Yes')?.click();
            return Promise.resolve();
        });
        expect(api.makeMain).toHaveBeenCalledWith('new');
        const offer = r.container.querySelector('[role="alertdialog"]');
        expect(flat(offer?.textContent ?? '')).toContain('Remove iPad · Safari');
        r.click(r.button('Remove iPad · Safari'));
        expect(api.remove).toHaveBeenCalledWith('old');
    });

    it('PAIRING-79: a refused Make main offers no Remove', async () => {
        const api = pairingApi({ view: VIEW, makeMain: () => Promise.resolve(false) });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Make main'));
        await act(() => {
            r.button('Yes')?.click();
            return Promise.resolve();
        });
        expect(r.container.querySelector('[role="alertdialog"]')).toBeNull();
        expect(r.button('Remove iPad · Safari')).toBeUndefined();
    });

    it("PAIRING-79: with the PC's own browser as the main device the question says it stops being it, and no Remove follows", async () => {
        const api = pairingApi({
            view: { ...VIEW, main: 'pc', devices: [device('new')] },
        });
        const r = render(<PairingSection api={api} />);
        r.click(r.button('Make main'));
        expect(flat(r.text())).toContain("The PC's own browser stops being the main device.");
        await act(() => {
            r.button('Yes')?.click();
            return Promise.resolve();
        });
        expect(r.container.querySelector('[role="alertdialog"]')).toBeNull();
    });
});
