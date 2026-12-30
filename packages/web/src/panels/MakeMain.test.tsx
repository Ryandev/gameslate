import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    managesDevices,
    type MakeMainResult,
    type ManagingView,
    type PairingApi,
} from '../hooks/usePairing.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { OFFER_ARMS_MS } from './MakeMainDialog.js';
import { DeviceList } from './DeviceList.js';

/* PAIRING-79: Make primary on the PC's own Devices list. */

const device = (id: string, over: { main?: boolean; seen?: number } = {}) => ({
    id,
    name: 'iPad · Safari',
    lastSeen: over.seen ?? Date.UTC(2026, 11, 18, 9),
    connected: false,
    main: over.main ?? false,
});
const VIEW: ManagingView = {
    asker: 'pc',
    devices: [
        device('a-old', { main: true }),
        device('b-new', { seen: Date.UTC(2026, 11, 20, 18) }),
    ],
    pending: [],
    main: 'device',
};
const viewOf = (api: PairingApi): ManagingView => {
    if (!managesDevices(api.view)) throw new Error('not a page that manages devices');
    return api.view;
};
/** Opens every device's row: its buttons are under it (SETTINGS-844). */
const openRows = (r: ReturnType<typeof render>) => {
    for (const row of r.container.querySelectorAll<HTMLButtonElement>('button.device-row'))
        r.click(row);
};
const flat = (t: string) => t.replace(/\s+/g, ' ');
const dialog = (r: ReturnType<typeof render>) =>
    r.container.ownerDocument.querySelector('[role="dialog"]');
const press = (label: string) =>
    act(() => {
        [...document.querySelectorAll<HTMLButtonElement>('.settings-popup button')]
            .find(b => b.textContent === label)
            ?.click();
        return Promise.resolve();
    });

afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
});

/** The PC's answer to a move: the old primary device was `old`. */
const movedFrom = (old: { id: string; name: string } | null): MakeMainResult => ({
    kind: 'made',
    before: old,
});
const OLD_MAIN = { id: 'a-old', name: 'iPad · Safari' };

/** The page with Make primary pressed and Make primary confirmed, so the offer is up. */
async function toTheOffer(
    api = pairingApi({ view: VIEW, makeMain: vi.fn(() => Promise.resolve(movedFrom(OLD_MAIN))) }),
) {
    const r = render(<DeviceList view={viewOf(api)} api={api} />);
    document.body.append(r.container);
    openRows(r);
    r.click(r.button('Make primary'));
    await press('Make primary');
    return { api, r };
}

describe('Make primary (PAIRING-79)', () => {
    it('PAIRING-79: every device but the primary one has Make primary, and the primary device has none', () => {
        const r = render(<DeviceList view={VIEW} api={pairingApi({ view: VIEW })} />);
        openRows(r);
        const rows = [...r.container.querySelectorAll('[aria-labelledby="your-devices"] > li')];
        expect(rows.map(row => row.textContent?.includes('Make primary'))).toEqual([false, true]);
    });

    it("PAIRING-79: the primary device's own page, which isn't the PC's, offers no Make primary", () => {
        const view: ManagingView = {
            asker: 'primary',
            name: 'iPad · Safari',
            devices: VIEW.asker === 'pc' ? VIEW.devices : [],
            pending: [],
        };
        const r = render(<DeviceList view={view} api={pairingApi({ view })} />);
        openRows(r);
        expect(r.text()).toContain('Rename');
        expect(r.text()).not.toContain('Make primary');
    });

    it('PAIRING-79: asks first in a Settings popup, naming the device, when it was last seen and that the old one stays paired, with Cancel the focus', () => {
        const api = pairingApi({ view: VIEW });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        const text = flat(dialog(r)?.textContent ?? '');
        /* both devices are named alike, so the second is numbered (SETTINGS-741) */
        expect(text).toContain('Make iPad · Safari 2 the primary device?');
        expect(text).toMatch(/Last seen .*2026/);
        expect(text).toContain('iPad · Safari is no longer the primary device.');
        expect(text).toContain('iPad · Safari stays paired.');
        expect(api.makeMain).not.toHaveBeenCalled();
        expect(document.activeElement?.textContent).toBe('Cancel');
    });

    it('PAIRING-79 / SETTINGS-585: Cancel is on the left and the action on the right, in both boxes', async () => {
        const { r } = await toTheOffer();
        const order = () =>
            [...document.querySelectorAll('.settings-popup button')].map(b => b.textContent);
        expect(order()).toEqual(['Cancel', 'Remove']);
        r.click(r.button('Cancel'));
        r.click(r.button('Make primary'));
        expect(order()).toEqual(['Cancel', 'Make primary']);
    });

    it('PAIRING-79: Cancel sends nothing and closes the question', () => {
        const api = pairingApi({ view: VIEW });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        r.click(r.button('Cancel'));
        expect(api.makeMain).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(dialog(r)).toBeNull();
    });

    it('PAIRING-79: Escape closes the question alone, not the page behind it', () => {
        const api = pairingApi({ view: VIEW });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        const behind = vi.fn();
        window.addEventListener('keydown', behind);
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        window.removeEventListener('keydown', behind);
        expect(dialog(r)).toBeNull();
        expect(behind).not.toHaveBeenCalled();
    });

    it('PAIRING-79: Make primary asks the PC for that device, then offers Remove for the old primary device, and Remove removes it', async () => {
        vi.useFakeTimers();
        const { api, r } = await toTheOffer();
        expect(api.makeMain).toHaveBeenCalledWith('b-new');
        expect(flat(dialog(r)?.textContent ?? '')).toContain('Remove the old primary device?');
        await act(() => vi.advanceTimersByTimeAsync(OFFER_ARMS_MS));
        await press('Remove');
        expect(api.remove).toHaveBeenCalledWith('a-old');
        expect(dialog(r)).toBeNull();
    });

    it("PAIRING-79: the offer's Remove takes no press until it has been up a moment, so a double-click on Make primary removes nothing", async () => {
        vi.useFakeTimers();
        const { api, r } = await toTheOffer();
        await press('Remove');
        expect(api.remove).not.toHaveBeenCalled();
        expect(dialog(r)).not.toBeNull();
        await act(() => vi.advanceTimersByTimeAsync(OFFER_ARMS_MS));
        await press('Remove');
        expect(api.remove).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-741: the offer names the old primary device by its id in the list as it is now, after the list reorders under it', async () => {
        const dev = (id: string, main: boolean, seen: number) => ({
            ...device(id),
            main,
            lastSeen: seen,
        });
        const before: ManagingView = {
            asker: 'pc',
            devices: [dev('b-old', true, 5_000_000), dev('a-new', false, 1_000_000)],
            pending: [],
            main: 'device',
        };
        const after: ManagingView = {
            asker: 'pc',
            /* the old primary device reconnected and moved up, and another iPad paired meanwhile */
            devices: [
                dev('a-new', true, 9_000_000),
                dev('b-old', false, 8_000_000),
                dev('a-0', false, 7_000_000),
            ],
            pending: [],
            main: 'device',
        };
        /* the PC names the old primary device by its id: the list says the rest */
        const api = pairingApi({
            view: before,
            makeMain: vi.fn(() =>
                Promise.resolve(movedFrom({ id: 'b-old', name: 'iPad · Safari' })),
            ),
        });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        await press('Make primary');
        expect(flat(dialog(r)?.textContent ?? '')).toContain('iPad · Safari 2 (last seen');
        r.rerender(<DeviceList view={after} api={api} />);
        const text = flat(dialog(r)?.textContent ?? '');
        expect(text).toContain('Remove the old primary device?');
        /* the words are the list's for that id now, not the copy taken at the press */
        expect(text).toContain('iPad · Safari 3 (last seen');
        expect(text).not.toContain('iPad · Safari 2 (last seen');
    });

    it("PAIRING-79: a refusal is said in the open box, in the PC's words, with no offer, and is gone when asked again", async () => {
        const api = pairingApi({
            view: VIEW,
            makeMain: vi.fn(() =>
                Promise.resolve<MakeMainResult>({
                    kind: 'refused',
                    said: "That device isn't paired any more.",
                }),
            ),
        });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        await press('Make primary');
        expect(dialog(r)?.querySelector('[role="alert"]')?.textContent).toBe(
            "That device isn't paired any more.",
        );
        expect(flat(dialog(r)?.textContent ?? '')).not.toContain('Remove the old primary device?');
        r.click(r.button('Cancel'));
        r.click(r.button('Make primary'));
        expect(dialog(r)?.querySelector('[role="alert"]')).toBeNull();
    });

    it('PAIRING-79: while the PC answers, Make primary is disabled and Cancel changes nothing', async () => {
        let answer: (result: MakeMainResult) => void = () => {};
        const api = pairingApi({
            view: VIEW,
            makeMain: vi.fn(() => new Promise<MakeMainResult>(resolve => (answer = resolve))),
        });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        await press('Make primary');
        await press('Make primary');
        expect(api.makeMain).toHaveBeenCalledTimes(1);
        await press('Cancel');
        expect(dialog(r)).not.toBeNull();
        await act(() => {
            answer(movedFrom(OLD_MAIN));
            return Promise.resolve();
        });
        expect(flat(dialog(r)?.textContent ?? '')).toContain('Remove the old primary device?');
    });

    it("PAIRING-111: the offer names the device the PC says was the primary device, not the one this page's list showed, and Remove removes that one", async () => {
        vi.useFakeTimers();
        /* the page's list says 'old' is main; a move made in a terminal had made 'other' the primary
         * device before this press, so the PC answers that 'other' was */
        const api = pairingApi({
            view: VIEW,
            makeMain: vi.fn(() =>
                Promise.resolve(movedFrom({ id: 'other', name: 'Pixel · Chrome' })),
            ),
        });
        const { r } = await toTheOffer(api);
        expect(flat(dialog(r)?.textContent ?? '')).toContain('Pixel · Chrome');
        expect(flat(dialog(r)?.textContent ?? '')).not.toContain('iPad · Safari (last seen');
        await act(() => vi.advanceTimersByTimeAsync(OFFER_ARMS_MS));
        await press('Remove');
        expect(api.remove).toHaveBeenCalledWith('other');
    });

    it('PAIRING-111: when the PC says there was no old primary device, no Remove is offered, whatever the page’s list held', async () => {
        const api = pairingApi({
            view: VIEW,
            makeMain: vi.fn(() => Promise.resolve(movedFrom(null))),
        });
        const { r } = await toTheOffer(api);
        expect(dialog(r)).toBeNull();
    });

    it("PAIRING-79: with the PC's own browser as the primary device the question says it stops being it, and no Remove follows", async () => {
        const api = pairingApi({
            view: { ...VIEW, main: 'pc', devices: [device('b-new')] },
        });
        const r = render(<DeviceList view={viewOf(api)} api={api} />);
        document.body.append(r.container);
        openRows(r);
        r.click(r.button('Make primary'));
        expect(flat(r.text())).toContain("The PC's own browser stops being the primary device.");
        await press('Make primary');
        expect(dialog(r)).toBeNull();
    });
});
