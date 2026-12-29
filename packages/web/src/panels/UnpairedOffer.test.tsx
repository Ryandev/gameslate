import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull } from '@gameslate/sdk';
import { ASKED_KEY } from '../banners/hostSwitch.js';
import type * as HostSwitch from '../banners/hostSwitch.js';
import type * as SecurePage from '../connection/secure-page.js';
import { render } from '../testing/render.js';

/*
 * PAIRING-100, PAIRING-101 (docs/specs/only-paired.md): the unpaired page's offer to open at the
 * PC's .local name, and a link's code going along with the move, through the real door.
 */

const secure = vi.hoisted(() => ({ origin: 'https://192.168.1.20:4310' }));
vi.mock('../connection/secure-page.js', async importOriginal => ({
    ...(await importOriginal<typeof SecurePage>()),
    pageOriginNow: () => secure.origin,
}));
vi.mock('../connection/reload-document.js', () => ({ reloadDocument: () => {} }));
const opened = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock('../banners/hostSwitch.js', async importOriginal => ({
    ...(await importOriginal<typeof HostSwitch>()),
    openReplacing: (url: string) => void opened.urls.push(url),
}));

const { PairingGate } = await import('./PairingGate.js');

const UNPAIRED = { asker: 'unpaired', hasMain: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = () => act(async () => {});

/** A PC that is unpaired to this device, gives its names, and answers (or not) at its name. */
function stubPc(opts: { nameReachable: boolean; names?: string[]; pingHeld?: Promise<void> }) {
    const calls: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (url === '/api/hostnames')
                return Promise.resolve(json({ names: opts.names ?? ['n64mini.local'] }));
            if (url.endsWith('/api/ping') && opts.pingHeld)
                return opts.pingHeld.then(() => json({ ok: true }));
            if (url.endsWith('/api/ping'))
                return opts.nameReachable
                    ? Promise.resolve(json({ ok: true }))
                    : Promise.reject(new TypeError('Failed to fetch'));
            if (url === '/api/pairing/pair')
                return Promise.resolve(json({ asker: 'paired', name: 'iPad', hasMain: true }));
            return Promise.resolve(json(UNPAIRED));
        }),
    );
    return calls;
}

let real: Location;
/** The page as opened at `href`, its fragment as the browser holds it. */
function openedAt(href: string) {
    const url = new URL(href);
    Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
            ...real,
            protocol: url.protocol,
            hostname: url.hostname,
            port: url.port,
            pathname: url.pathname,
            search: url.search,
            hash: url.hash,
        },
    });
    secure.origin = url.origin;
}
const door = () => render(<PairingGate>{() => <div data-testid="the-app" />}</PairingGate>);
const offerOf = (c: HTMLElement) => c.querySelector('.host-switch-toast');
const click = (c: HTMLElement, selector: string) =>
    act(() => {
        const el = c.querySelector<HTMLElement>(selector);
        guardNotNull(el, `no ${selector}`);
        el.click();
    });

beforeEach(() => {
    real = window.location;
    localStorage.clear();
    opened.urls = [];
    vi.useFakeTimers();
});
afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: real });
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('PAIRING-100: the offer on the unpaired page', () => {
    it('PAIRING-100: at an IP address, the offer is above the code field, before any code is typed', async () => {
        openedAt('https://192.168.1.20:4310/');
        stubPc({ nameReachable: true });
        const r = door();
        await settle();
        const main = r.container.querySelector('main');
        expect(offerOf(r.container)?.previousElementSibling?.tagName).toBe('HEADER');
        expect(offerOf(r.container)?.nextElementSibling?.tagName).toBe('FORM');
        expect(offerOf(r.container)?.textContent).toContain('n64mini.local');
        expect(main?.querySelector('form input')).not.toBeNull();
    });

    it.each([
        ['at the .local name', 'https://n64mini.local:4310/', {}],
        ['once it was answered at this address', 'https://192.168.1.20:4310/', { asked: true }],
        ['on plain http, where no code can be typed', 'http://192.168.1.20:4310/', {}],
    ])('PAIRING-100: no offer %s', async (_why, href, extra: { asked?: boolean }) => {
        openedAt(href);
        if (extra.asked) localStorage.setItem(ASKED_KEY, '1');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        expect(offerOf(r.container)).toBeNull();
        expect(calls).toEqual(['GET /api/pairing']);
    });

    it('PAIRING-100: none on the page that says GameSlate was reset', async () => {
        openedAt('https://192.168.1.20:4310/');
        stubPc({ nameReachable: true });
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(json({ asker: 'unpaired', hasMain: false }))),
        );
        const r = door();
        await settle();
        expect(offerOf(r.container)).toBeNull();
    });

    it('PAIRING-100: Check opens the name, at the same path, with nothing of the settings in the address', async () => {
        openedAt('https://192.168.1.20:4310/');
        localStorage.setItem('gameslate.activePanel', 'map');
        stubPc({ nameReachable: true });
        const r = door();
        await settle();
        click(r.container, '.host-switch-check');
        await settle();
        expect(opened.urls).toEqual(['https://n64mini.local:4310/']);
        expect(localStorage.getItem(ASKED_KEY)).toBe('1');
    });

    it('PAIRING-100: a name that cannot be reached is said, and the page stays', async () => {
        openedAt('https://192.168.1.20:4310/');
        stubPc({ nameReachable: false });
        const r = door();
        await settle();
        click(r.container, '.host-switch-check');
        await settle();
        expect(opened.urls).toEqual([]);
        expect(offerOf(r.container)?.textContent).toContain("n64mini.local isn't reachable");
        expect(r.container.querySelector('form input')).not.toBeNull();
    });

    it('PAIRING-100: the × dismisses it, and it is not made again at this address', async () => {
        openedAt('https://192.168.1.20:4310/');
        stubPc({ nameReachable: true });
        const r = door();
        await settle();
        click(r.container, '.host-switch-close');
        expect(offerOf(r.container)).toBeNull();
        expect(localStorage.getItem(ASKED_KEY)).toBe('1');
        expect(opened.urls).toEqual([]);
    });
});

describe('PAIRING-101: a link’s code is spent where it is opened', () => {
    it('PAIRING-101: with a code in the link the code is spent at once, here, and no offer is made', async () => {
        openedAt('https://192.168.1.20:4310/#pair=12345678');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        expect(calls.filter(c => c.startsWith('POST'))).toEqual(['POST /api/pairing/pair']);
        expect(calls).not.toContain('GET /api/hostnames');
        expect(offerOf(r.container)).toBeNull();
        expect(opened.urls).toEqual([]);
    });

    it('PAIRING-101: the move Check makes carries no code and nothing after the path', async () => {
        openedAt('https://192.168.1.20:4310/?x=1');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        click(r.container, '.host-switch-check');
        await settle();
        expect(opened.urls).toEqual(['https://n64mini.local:4310/?x=1']);
        expect(calls.filter(c => c.startsWith('POST'))).toEqual([]);
    });

    it('PAIRING-101: a code typed and sent while the offer looks takes the offer away, and no move follows', async () => {
        openedAt('https://192.168.1.20:4310/');
        let release: () => void = () => {};
        const held = new Promise<void>(resolve => (release = resolve));
        stubPc({ nameReachable: true, pingHeld: held });
        const r = door();
        await settle();
        click(r.container, '.host-switch-check');
        await settle();
        const input = r.container.querySelector('input');
        guardNotNull(input, 'no field');
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                input,
                '12345678',
            );
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        act(() => {
            r.container
                .querySelector('form')
                ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        await settle();
        expect(offerOf(r.container)).toBeNull();
        release();
        await settle();
        expect(opened.urls).toEqual([]);
    });
});
