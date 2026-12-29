import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { PairingSection } from './PairingSection.js';

/* The paired devices' list: settings rows, numbered names, and Remove asking first
 * (SETTINGS-740 to 742, #983 items 4 to 6). */

const device = (id: string, name: string, main = false) => ({
    id,
    name,
    lastSeen: Date.UTC(2026, 11, 28, 16, 57),
    connected: false,
    main,
});
const view = (devices: ReturnType<typeof device>[]): PairingView => ({
    asker: 'pc',
    devices,
    pending: [],
    main: devices.some(d => d.main) ? 'device' : 'none',
});
const TWO_MACS = view([
    device('m1', 'Mac · Safari', true),
    device('m2', 'Mac · Safari'),
    device('p1', 'iPhone · Safari'),
]);

const rowsOf = (r: ReturnType<typeof render>) => [
    ...r.container.querySelectorAll('[aria-label="Devices"] li'),
];
const popup = () => document.querySelector('.settings-popup');
const popupButtons = () =>
    [...document.querySelectorAll('.settings-popup button')].map(b => b.textContent);
const press = (label: string) =>
    act(() => {
        [...document.querySelectorAll<HTMLButtonElement>('.settings-popup button')]
            .find(b => b.textContent === label)
            ?.click();
    });

afterEach(() => document.body.replaceChildren());

describe('the Devices list', () => {
    it('SETTINGS-740: a device is a settings row: name, the Primary device pill, last seen on a line below, buttons', () => {
        const r = render(<PairingSection api={pairingApi({ view: TWO_MACS })} />);
        const [main, other] = rowsOf(r);
        expect(main?.classList.contains('settings-row')).toBe(true);
        expect(r.container.querySelector('[aria-label="Devices"]')?.parentElement?.className).toBe(
            'settings-group',
        );
        expect(main?.querySelector('.settings-row-title')?.textContent).toBe('Mac · Safari');
        expect(main?.querySelector('.device-pill')?.textContent).toBe('Primary device');
        /* the line is its own element after the title, so nothing runs on from the name */
        const seen = main?.querySelector('.plugin-row-text > .pairing-seen');
        expect(seen?.textContent).toMatch(/^Last seen .*2026/);
        expect(seen?.previousElementSibling?.classList.contains('device-title')).toBe(true);
        expect(other?.querySelector('.device-pill')).toBeNull();
    });

    it('SETTINGS-740: Remove and Make primary are Settings buttons, Remove in the danger look', () => {
        const r = render(<PairingSection api={pairingApi({ view: TWO_MACS })} />);
        const other = rowsOf(r)[1];
        const buttons = [...(other?.querySelectorAll('button') ?? [])];
        expect(buttons.map(b => b.textContent)).toEqual(['Remove', 'Make primary']);
        expect(buttons.every(b => b.classList.contains('settings-btn'))).toBe(true);
        expect(buttons[0]?.classList.contains('settings-btn-danger')).toBe(true);
    });

    it('SETTINGS-743: the row’s text keeps a width of its own and the buttons wrap under it, at any width', () => {
        const css = readFileSync(path.resolve(__dirname, 'settings-plugins.css'), 'utf8').replace(
            /\/\*[\s\S]*?\*\//g,
            '',
        );
        const rule = (selector: string) =>
            [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
                .filter(([, sel]) => (sel ?? '').split(',').some(s => s.trim() === selector))
                .map(m => m[2])
                .join('\n');
        expect(rule('.device-row')).toMatch(/flex-wrap:\s*wrap/);
        expect(rule('.device-row .plugin-row-text')).toMatch(/flex:\s*1 1 200px/);
        expect(rule('.device-row .plugin-row-text')).toMatch(/min-width:\s*min\(200px/);
        expect(rule('.device-buttons')).toMatch(/flex-wrap:\s*wrap/);
        /* the rule is the row's own: Plugins' rows, which share the text class, keep theirs */
        expect(rule('.plugin-row-text')).toMatch(/flex:\s*1;/);
        /* no screen-size rule stands in for the wrapping */
        expect(css).not.toMatch(/@media[^{]*\{[^}]*\.device-/);
    });

    it('SETTINGS-741: two devices with one name are numbered in order; a unique name is left alone', () => {
        const r = render(<PairingSection api={pairingApi({ view: TWO_MACS })} />);
        expect(rowsOf(r).map(row => row.querySelector('.settings-row-title')?.textContent)).toEqual(
            ['Mac · Safari', 'Mac · Safari 2', 'iPhone · Safari'],
        );
        /* the line naming the primary device uses the same names */
        expect(r.text()).toContain('The primary device is Mac · Safari.');
    });

    it('SETTINGS-741: three of a name are numbered 2 and 3 after the first', () => {
        const r = render(
            <PairingSection
                api={pairingApi({
                    view: view([
                        device('a', 'Device'),
                        device('b', 'Device'),
                        device('c', 'Device'),
                    ]),
                })}
            />,
        );
        expect(rowsOf(r).map(row => row.querySelector('.settings-row-title')?.textContent)).toEqual(
            ['Device', 'Device 2', 'Device 3'],
        );
    });

    it('SETTINGS-741: the numbered name is the one the questions use', () => {
        const r = render(<PairingSection api={pairingApi({ view: TWO_MACS })} />);
        document.body.append(r.container);
        r.click(rowsOf(r)[1]?.querySelector('button') ?? undefined);
        expect(document.querySelector('.settings-popup h2')?.textContent).toBe(
            'Remove Mac · Safari 2?',
        );
    });
});

describe('Remove asks first', () => {
    it('SETTINGS-742: Remove opens a popup naming the device, Cancel left and Remove right, and removes nothing yet', () => {
        const api = pairingApi({ view: TWO_MACS });
        const r = render(<PairingSection api={api} />);
        document.body.append(r.container);
        r.click(rowsOf(r)[2]?.querySelector('button') ?? undefined);
        expect(popup()).not.toBeNull();
        expect(document.querySelector('.settings-popup h2')?.textContent).toBe(
            'Remove iPhone · Safari?',
        );
        expect(popupButtons()).toEqual(['Cancel', 'Remove']);
        expect(api.remove).not.toHaveBeenCalled();
    });

    it('SETTINGS-742: Remove in the popup removes that device, and closes it', () => {
        const api = pairingApi({ view: TWO_MACS });
        const r = render(<PairingSection api={api} />);
        document.body.append(r.container);
        r.click(rowsOf(r)[2]?.querySelector('button') ?? undefined);
        press('Remove');
        expect(api.remove).toHaveBeenCalledTimes(1);
        expect(api.remove).toHaveBeenCalledWith('p1');
        expect(popup()).toBeNull();
    });

    it('SETTINGS-741: an open Remove popup keeps naming its device by id when the list reorders under it', () => {
        const api = pairingApi({ view: TWO_MACS });
        const r = render(<PairingSection api={api} />);
        document.body.append(r.container);
        r.click(rowsOf(r)[1]?.querySelector('button') ?? undefined);
        const title = () => document.querySelector('.settings-popup h2')?.textContent;
        expect(title()).toBe('Remove Mac · Safari 2?');
        /* the other Mac was seen since: the list now draws m2 first */
        const [m1, m2, p1] = TWO_MACS.asker === 'pc' ? TWO_MACS.devices : [];
        const swapped = view([m2, m1, p1].flatMap(d => (d === undefined ? [] : [d])));
        r.rerender(<PairingSection api={{ ...api, view: swapped }} />);
        expect(rowsOf(r).map(row => row.querySelector('.settings-row-title')?.textContent)).toEqual(
            ['Mac · Safari 2', 'Mac · Safari', 'iPhone · Safari'],
        );
        expect(title()).toBe('Remove Mac · Safari 2?');
        press('Remove');
        expect(api.remove).toHaveBeenCalledWith('m2');
    });

    it('SETTINGS-742: Cancel, Escape and a tap outside remove nothing', () => {
        const api = pairingApi({ view: TWO_MACS });
        const r = render(<PairingSection api={api} />);
        document.body.append(r.container);
        const open = () => r.click(rowsOf(r)[2]?.querySelector('button') ?? undefined);
        open();
        press('Cancel');
        expect(popup()).toBeNull();
        open();
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        expect(popup()).toBeNull();
        open();
        act(() => document.querySelector<HTMLElement>('.settings-popup-backdrop')?.click());
        expect(popup()).toBeNull();
        expect(api.remove).not.toHaveBeenCalled();
    });
});
