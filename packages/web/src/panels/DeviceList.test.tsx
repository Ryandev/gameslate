import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManagingView } from '../hooks/usePairing.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { DeviceList, lastSeenWords } from './DeviceList.js';

/* Your devices: rows that open, numbered names, and Remove asking first (SETTINGS-740 to 742, 844;
 * #983 items 4 to 6). */

const device = (id: string, name: string, main = false, givenName?: string) => ({
    id,
    name,
    ...(givenName === undefined ? {} : { givenName }),
    lastSeen: Date.UTC(2026, 11, 20, 16, 57),
    connected: false,
    main,
});
const view = (
    devices: ReturnType<typeof device>[],
    main: 'none' | 'pc' | 'device' = devices.some(d => d.main) ? 'device' : 'none',
): ManagingView => ({ asker: 'pc', devices, pending: [], main });
const TWO_MACS = view([
    device('m1', 'Mac · Safari', true),
    device('m2', 'Mac · Safari'),
    device('p1', 'iPhone · Safari'),
]);

type Rendered = ReturnType<typeof render>;
const list = (shown: ManagingView = TWO_MACS, over: Parameters<typeof pairingApi>[0] = {}) => {
    const api = pairingApi({ view: shown, ...over });
    const r = render(<DeviceList view={shown} api={api} />);
    document.body.append(r.container);
    return { api, r };
};
const rowsOf = (r: Rendered) => [
    ...r.container.querySelectorAll('[aria-labelledby="your-devices"] > li'),
];
const titles = (r: Rendered) =>
    rowsOf(r).map(row => row.querySelector('.settings-row-title')?.textContent);
const toggle = (r: Rendered, i: number) =>
    rowsOf(r)[i]?.querySelector<HTMLButtonElement>('.device-row') ?? undefined;
const actions = (r: Rendered, i: number) =>
    [...(rowsOf(r)[i]?.querySelectorAll('.device-actions button') ?? [])].map(b => b.textContent);
const pressIn = (r: Rendered, i: number, label: string) =>
    r.click(
        [
            ...(rowsOf(r)[i]?.querySelectorAll<HTMLButtonElement>('.device-actions button') ?? []),
        ].find(b => b.textContent === label),
    );
/** Opens a row and presses one of its buttons. */
const openAnd = (r: Rendered, i: number, label: string) => {
    r.click(toggle(r, i));
    pressIn(r, i, label);
};
const popup = () => document.querySelector('.settings-popup');
const popupTitle = () => document.querySelector('.settings-popup h2')?.textContent;
const popupButtons = () =>
    [...document.querySelectorAll('.settings-popup button')].map(b => b.textContent);
const press = (label: string) =>
    act(() => {
        [...document.querySelectorAll<HTMLButtonElement>('.settings-popup button')]
            .find(b => b.textContent === label)
            ?.click();
    });

afterEach(() => document.body.replaceChildren());

describe('the devices', () => {
    it('SETTINGS-740: a row has the name, when it was last seen on a line below, and the pill for the primary device', () => {
        const { r } = list();
        const [main, other] = rowsOf(r);
        expect(main?.querySelector('.settings-row-title')?.textContent).toBe('Mac · Safari');
        expect(main?.querySelector('.device-pill')?.textContent).toBe('Primary device');
        const seen = main?.querySelector('.plugin-row-text > .device-seen');
        expect(seen?.textContent).toMatch(/^Last seen .*2026/);
        expect(seen?.previousElementSibling?.classList.contains('settings-row-title')).toBe(true);
        expect(other?.querySelector('.device-pill')).toBeNull();
        expect(main?.querySelector('.device-kind')).toBeNull();
    });

    it('SETTINGS-743: the buttons are under the row and wrap, and the pill and the chevron keep their width beside the text', () => {
        const { r } = list();
        r.click(toggle(r, 1));
        expect(toggle(r, 1)?.querySelector('.device-actions')).toBeNull();
        const css = readFileSync(path.resolve(__dirname, 'settings-share.css'), 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );
        const rule = (selector: string) =>
            [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
                .filter(([, sel]) => (sel ?? '').split(',').some(s => s.trim() === selector))
                .map(m => m[2])
                .join('\n');
        expect(rule('.device-actions')).toMatch(/flex-wrap:\s*wrap/);
        expect(rule('.device-pill')).toMatch(/flex:\s*none/);
        expect(rule('.device-row > svg')).toMatch(/flex:\s*none/);
        expect(rule('.device-row .plugin-row-text')).toMatch(/flex:\s*1;/);
        expect(rule('.device-row .settings-row-title')).toMatch(/overflow-wrap:\s*anywhere/);
    });

    it('SETTINGS-844: a row opens on a press and closes on the next', () => {
        const { r } = list();
        expect(toggle(r, 1)?.getAttribute('aria-expanded')).toBe('false');
        expect(actions(r, 1)).toEqual([]);
        r.click(toggle(r, 1));
        expect(toggle(r, 1)?.getAttribute('aria-expanded')).toBe('true');
        expect(actions(r, 1)).toEqual(['Rename', 'Make primary', 'Remove']);
        expect(actions(r, 0)).toEqual([]);
        r.click(toggle(r, 1));
        expect(actions(r, 1)).toEqual([]);
    });

    it('SETTINGS-844: the primary device has Rename alone, and its own page offers no Make primary', () => {
        const { r } = list();
        r.click(toggle(r, 0));
        expect(actions(r, 0)).toEqual(['Rename']);
        const phone = list({
            asker: 'primary',
            name: 'Mac · Safari',
            devices: TWO_MACS.devices,
            pending: [],
        });
        phone.r.click(toggle(phone.r, 1));
        expect(actions(phone.r, 1)).toEqual(['Rename', 'Remove']);
    });

    it('SETTINGS-844: with the PC’s own browser as the primary device the list starts with This PC, which opens nothing', () => {
        const { r } = list(view([device('m2', 'Mac · Safari')], 'pc'));
        expect(titles(r)).toEqual(['This PC', 'Mac · Safari']);
        expect(rowsOf(r)[0]?.querySelector('.device-pill')?.textContent).toBe('Primary device');
        expect(rowsOf(r)[0]?.querySelector('button')).toBeNull();
        /* and with no device yet it is there alone */
        expect(titles(list(view([], 'pc')).r)).toEqual(['This PC']);
    });

    it('SETTINGS-844: with nothing paired and no primary device there is no list', () => {
        expect(list(view([])).r.container.textContent).toBe('');
    });

    it('PAIRING-139: a typed name is the title, with the guess under it, and both in every question', () => {
        const named = view([
            device('m1', 'Mac · Safari', true, 'Desk'),
            device('p1', 'iPhone · Safari', false, 'The PC'),
        ]);
        const { r } = list(named);
        expect(titles(r)).toEqual(['Desk', 'The PC']);
        expect(rowsOf(r)[1]?.querySelector('.device-kind')?.textContent).toBe('iPhone · Safari');
        openAnd(r, 1, 'Remove');
        expect(popupTitle()).toBe('Remove The PC (iPhone · Safari)?');
        press('Cancel');
        pressIn(r, 1, 'Make primary');
        expect(popupTitle()).toBe('Make The PC (iPhone · Safari) the primary device?');
        expect(popup()?.textContent).toContain('Desk (Mac · Safari) stays paired.');
    });

    it('PAIRING-139: a typed name is text, whatever it holds, and turns no other words round', () => {
        const { r } = list(
            view([device('p1', 'iPhone · Safari', false, '<img src=x onerror=a()>')]),
        );
        expect(titles(r)).toEqual(['<img src=x onerror=a()>']);
        expect(r.container.querySelector('img')).toBeNull();
        expect(rowsOf(r)[0]?.querySelector('bdi.settings-row-title')).not.toBeNull();
    });

    it('SETTINGS-741: devices of one name are numbered in order, typed or guessed; a unique name is left alone', () => {
        expect(titles(list().r)).toEqual(['Mac · Safari', 'Mac · Safari 2', 'iPhone · Safari']);
        const three = view(['a', 'b', 'c'].map(id => device(id, 'Device')));
        expect(titles(list(three).r)).toEqual(['Device', 'Device 2', 'Device 3']);
        const typed = view([
            device('a', 'iPad · Safari', false, 'Kids'),
            device('b', 'Mac · Safari', false, 'Kids'),
        ]);
        const { r } = list(typed);
        expect(titles(r)).toEqual(['Kids', 'Kids 2']);
        openAnd(r, 1, 'Remove');
        expect(popupTitle()).toBe('Remove Kids 2 (Mac · Safari)?');
    });

    it.each([
        ['now', { connected: true, at: [2026, 11, 29, 9, 0] }, /^Connected now$/],
        ['earlier today', { connected: false, at: [2026, 11, 29, 0, 5] }, /^Last seen today, .*05/],
        [
            'late yesterday',
            { connected: false, at: [2026, 11, 28, 23, 59] },
            /^Last seen yesterday, .*59/,
        ],
        [
            'two days ago',
            { connected: false, at: [2026, 11, 27, 23, 59] },
            /^Last seen .*27.*2026, .*59/,
        ],
    ] as const)('SETTINGS-844: a device seen %s says so', (_when, d, words) => {
        const [y, mo, day, h, m] = d.at;
        const seen = { connected: d.connected, lastSeen: new Date(y, mo, day, h, m).getTime() };
        expect(lastSeenWords(seen, new Date(2026, 11, 29, 10, 0))).toMatch(words);
    });
});

describe('Rename (SETTINGS-845)', () => {
    const NAMED = view([device('p1', 'iPhone · Safari', false, 'Old name')]);
    const field = (r: Rendered) =>
        r.container.querySelector<HTMLInputElement>('.device-rename input');
    const type = (r: Rendered, text: string) =>
        act(() => {
            const at = field(r);
            if (at === null) throw new Error('no field');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                at,
                text,
            );
            at.dispatchEvent(new Event('input', { bubbles: true }));
        });
    const settle = () => act(() => Promise.resolve());

    it('SETTINGS-845: the field takes the buttons’ place, holds the typed name, hints the guess and has the focus', () => {
        const { r } = list(NAMED);
        openAnd(r, 0, 'Rename');
        expect(actions(r, 0)).toEqual(['Cancel', 'Save']);
        expect(field(r)?.value).toBe('Old name');
        expect(field(r)?.placeholder).toBe('iPhone · Safari');
        expect(document.activeElement).toBe(field(r));
        expect(field(r)?.labels?.[0]?.textContent).toBe('Name');
    });

    it('SETTINGS-845: a device with no typed name starts empty', () => {
        const { r } = list();
        openAnd(r, 2, 'Rename');
        expect(field(r)?.value).toBe('');
    });

    it('SETTINGS-845: Save sends the device and the name, then Rename has the focus back', async () => {
        const { api, r } = list(NAMED);
        openAnd(r, 0, 'Rename');
        type(r, 'Joshua’s iPhone');
        pressIn(r, 0, 'Save');
        await settle();
        expect(api.rename).toHaveBeenCalledExactlyOnceWith('p1', 'Joshua’s iPhone');
        expect(field(r)).toBeNull();
        expect(document.activeElement?.textContent).toBe('Rename');
    });

    it('SETTINGS-845: Enter saves, but not the held Enter that opened the field', async () => {
        const { api, r } = list(NAMED);
        openAnd(r, 0, 'Rename');
        const enter = (repeat: boolean) => {
            const ev = new KeyboardEvent('keydown', {
                key: 'Enter',
                repeat,
                bubbles: true,
                cancelable: true,
            });
            act(() => void field(r)?.dispatchEvent(ev));
            return ev.defaultPrevented;
        };
        /* a browser submits the form for each Enter the field lets through */
        expect(enter(true)).toBe(true);
        expect(enter(false)).toBe(false);
        act(() => field(r)?.form?.requestSubmit());
        await settle();
        expect(api.rename).toHaveBeenCalledExactlyOnceWith('p1', 'Old name');
    });

    it('SETTINGS-845: a refusal is said under the field in the PC’s words, and what was typed stays', async () => {
        const said = 'A name is 1 to 40 characters, with no line breaks or hidden characters.';
        const { r } = list(NAMED, { rename: vi.fn(() => Promise.resolve(said)) });
        openAnd(r, 0, 'Rename');
        type(r, 'x'.repeat(41));
        pressIn(r, 0, 'Save');
        await settle();
        const alert = r.container.querySelector('.device-rename [role="alert"]');
        expect(alert?.textContent).toBe(said);
        expect(field(r)?.value).toBe('x'.repeat(41));
        expect(field(r)?.getAttribute('aria-describedby')).toBe(alert?.id);
    });

    it('SETTINGS-845: while the PC answers a second Save sends nothing', async () => {
        const { api, r } = list(NAMED, { rename: vi.fn(() => new Promise<null>(() => {})) });
        openAnd(r, 0, 'Rename');
        pressIn(r, 0, 'Save');
        act(() => field(r)?.form?.requestSubmit());
        await settle();
        expect(api.rename).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-845: Cancel sends nothing, forgets what was typed and gives Rename the focus', () => {
        const { api, r } = list(NAMED);
        openAnd(r, 0, 'Rename');
        type(r, 'Not this');
        pressIn(r, 0, 'Cancel');
        expect(api.rename).not.toHaveBeenCalled();
        expect(document.activeElement?.textContent).toBe('Rename');
        pressIn(r, 0, 'Rename');
        expect(field(r)?.value).toBe('Old name');
    });

    describe('Cancel while the PC still answers a Save', () => {
        const cancelledSave = () => {
            const answers: ((said: string | null) => void)[] = [];
            const rename = vi.fn(() => new Promise<string | null>(done => answers.push(done)));
            const { r } = list(NAMED, { rename });
            openAnd(r, 0, 'Rename');
            pressIn(r, 0, 'Save');
            pressIn(r, 0, 'Cancel');
            const answer = async (said: string | null) => {
                act(() => answers[0]?.(said));
                await settle();
            };
            return { r, answer };
        };

        it('SETTINGS-845: its answer closes no field opened since, and loses nothing typed there', async () => {
            const { r, answer } = cancelledSave();
            pressIn(r, 0, 'Rename');
            type(r, 'Second try');
            await answer(null);
            expect(field(r)?.value).toBe('Second try');
        });

        it('SETTINGS-845: a refusal is still said, on the row, until the next Rename', async () => {
            const { r, answer } = cancelledSave();
            await answer('That device isn’t paired any more.');
            const said = () => rowsOf(r)[0]?.querySelector('[role="alert"]')?.textContent;
            expect(said()).toBe('That device isn’t paired any more.');
            r.click(toggle(r, 0));
            expect(said()).toBe('That device isn’t paired any more.');
            openAnd(r, 0, 'Rename');
            expect(said()).toBeUndefined();
        });
    });

    it('SETTINGS-845: a list read again under the field changes nothing that was typed', () => {
        const { api, r } = list(NAMED);
        openAnd(r, 0, 'Rename');
        type(r, 'Half ty');
        r.rerender(<DeviceList view={{ ...NAMED, devices: [...NAMED.devices] }} api={api} />);
        expect(field(r)?.value).toBe('Half ty');
    });
});

describe('Remove asks first', () => {
    it('SETTINGS-742: Remove opens a popup naming the device, Cancel left and Remove right, and removes nothing yet', () => {
        const { api, r } = list();
        openAnd(r, 2, 'Remove');
        expect(popupTitle()).toBe('Remove iPhone · Safari?');
        expect(popupButtons()).toEqual(['Cancel', 'Remove']);
        expect(api.remove).not.toHaveBeenCalled();
    });

    it('SETTINGS-742: Remove in the popup removes that device, and closes it', () => {
        const { api, r } = list();
        openAnd(r, 2, 'Remove');
        press('Remove');
        expect(api.remove).toHaveBeenCalledExactlyOnceWith('p1');
        expect(popup()).toBeNull();
    });

    it('SETTINGS-741: an open Remove popup keeps naming its device by id when the list reorders under it', () => {
        const { api, r } = list();
        openAnd(r, 1, 'Remove');
        expect(popupTitle()).toBe('Remove Mac · Safari 2?');
        /* the other Mac was seen since: the list now draws m2 first */
        const [m1, m2, p1] = TWO_MACS.devices;
        const swapped = { ...TWO_MACS, devices: [m2, m1, p1].flatMap(d => (d ? [d] : [])) };
        r.rerender(<DeviceList view={swapped} api={api} />);
        expect(titles(r)).toEqual(['Mac · Safari 2', 'Mac · Safari', 'iPhone · Safari']);
        expect(popupTitle()).toBe('Remove Mac · Safari 2?');
        press('Remove');
        expect(api.remove).toHaveBeenCalledWith('m2');
    });

    it('SETTINGS-742: Cancel, Escape and a tap outside remove nothing', () => {
        const { api, r } = list();
        openAnd(r, 2, 'Remove');
        press('Cancel');
        expect(popup()).toBeNull();
        pressIn(r, 2, 'Remove');
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        expect(popup()).toBeNull();
        pressIn(r, 2, 'Remove');
        act(() => document.querySelector<HTMLElement>('.settings-popup-backdrop')?.click());
        expect(popup()).toBeNull();
        expect(api.remove).not.toHaveBeenCalled();
    });
});
