import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import { STAYED_KEY } from '../banners/hostSwitch.js';
import type * as SecurePage from '../connection/secure-page.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { NETWORK_ON } from '../testing/shareNetwork.js';

/* PAIRING-146 (docs/specs/only-paired.md): the row at the end of Settings → Share, on a device
 * paired at the PC's IP address */

const page = vi.hoisted(() => ({ origin: '' }));
vi.mock('../connection/secure-page.js', async importOriginal => ({
    ...(await importOriginal<typeof SecurePage>()),
    pageOriginNow: () => page.origin,
}));
const { SharePage } = await import('./SharePage.js');

const PAIRED: PairingView = { asker: 'paired', name: 'iPad · Safari', hasMain: true };
const PRIMARY: PairingView = { asker: 'primary', name: 'iPad', devices: [], pending: [] };
const PC: PairingView = { asker: 'pc', devices: [], pending: [], main: 'pc' };
const json = (body: unknown) => new Response(JSON.stringify(body));

const real = window.location;
let calls: string[] = [];
async function share(view: PairingView, href: string, reachable = true) {
    const url = new URL(href);
    Object.defineProperty(window, 'location', { configurable: true, value: url });
    page.origin = url.origin;
    vi.stubGlobal(
        'fetch',
        vi.fn((asked: string) => {
            calls.push(asked);
            if (asked === '/api/hostnames')
                return Promise.resolve(json({ httpsName: 'n64mini.local' }));
            return reachable
                ? Promise.resolve(json({ ok: true }))
                : Promise.reject(new TypeError('Failed to fetch'));
        }),
    );
    const r = render(
        <SharePage
            disc={null}
            network={{ view: NETWORK_ON, error: null }}
            setNetwork={() => {}}
            step={null}
            goStep={() => {}}
            pairing={pairingApi({ view })}
        />,
    );
    await act(async () => {});
    return r;
}
beforeEach(() => {
    calls = [];
    localStorage.clear();
});
afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: real });
    vi.unstubAllGlobals();
    localStorage.clear();
});

const rowOf = (c: HTMLElement) => c.querySelector('.share-page > ul:last-child a');

describe('PAIRING-146: the way to the name, once paired at the IP address', () => {
    it('PAIRING-146: is the last thing on Share, says what it costs, and carries nothing', async () => {
        /* whoever stayed on the pairing page is who it is for */
        localStorage.setItem(STAYED_KEY, '1');
        const r = await share(PAIRED, 'https://192.168.1.20:4310/#settings/share');
        const row = rowOf(r.container);
        expect(row?.textContent).toBe(
            'Open n64mini.localIt keeps working if the PC’s address changes. You pair this device once more there.',
        );
        expect(row?.getAttribute('href')).toBe('https://n64mini.local:4310/');
    });

    it('PAIRING-146: tells the primary device that it would have to be made primary again', async () => {
        const r = await share(PRIMARY, 'https://192.168.1.20:4310/');
        expect(rowOf(r.container)?.textContent).toContain(
            'make this the primary device again on the PC',
        );
    });

    it('PAIRING-146: is not there when the name can’t be opened', async () => {
        const r = await share(PAIRED, 'https://192.168.1.20:4310/', false);
        expect(calls).toContain('https://n64mini.local:4310/api/ping');
        expect(r.text()).not.toContain('.local');
    });

    it.each<[string, PairingView, string]>([
        ['at the name', PAIRED, 'https://n64mini.local:4310/'],
        ['on the PC’s own page', PC, 'http://localhost:4310/'],
        [
            'for a device that isn’t paired',
            { asker: 'unpaired', hasMain: true },
            'https://192.168.1.20:4310/',
        ],
    ])('PAIRING-146: asks nothing %s', async (_where, view, href) => {
        const r = await share(view, href);
        expect(calls).toEqual([]);
        expect(r.text()).not.toContain('.local');
    });
});
