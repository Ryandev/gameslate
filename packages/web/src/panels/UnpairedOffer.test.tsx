import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull } from '@mabelguide/sdk';
import { ASKED_KEY, LOOK_LIMIT_MS } from '../banners/hostSwitch.js';
import type * as HostSwitch from '../banners/hostSwitch.js';
import type * as SecurePage from '../connection/secure-page.js';
import { render } from '../testing/render.js';
import { CONNECTING_LINE } from './PairingGate.js';

/*
 * PAIRING-100, PAIRING-101 (docs/specs/only-paired.md): the unpaired page's recommendation to open
 * at the PC's .local name, which it looks for by itself, through the real door.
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
function stubPc(opts: {
    nameReachable: boolean;
    pingHeld?: Promise<void>;
    pairAnswer?: () => Promise<Response>;
}) {
    const calls: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (url === '/api/hostnames')
                return Promise.resolve(json({ names: ['n64mini.local'] }));
            if (url.endsWith('/api/ping') && opts.pingHeld)
                return opts.pingHeld.then(() => json({ ok: true }));
            if (url.endsWith('/api/ping'))
                return opts.nameReachable
                    ? Promise.resolve(json({ ok: true }))
                    : Promise.reject(new TypeError('Failed to fetch'));
            if (url === '/api/pairing/pair' && opts.pairAnswer) return opts.pairAnswer();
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
const door = () =>
    render(<PairingGate>{() => <div data-testid="the-app" />}</PairingGate>, { attached: true });
const offerOf = (c: HTMLElement) => c.querySelector('.name-offer');
const OPEN = '.name-offer .unpaired-go';
const STAY = '.name-offer-stay';
const fieldOf = (c: HTMLElement) => {
    const field = c.querySelector('input');
    guardNotNull(field, 'no field');
    return field;
};
function type(c: HTMLElement, digits: string) {
    const field = fieldOf(c);
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            field,
            digits,
        );
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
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

describe('PAIRING-100: the name recommended on the unpaired page', () => {
    it('PAIRING-100, SHELL-21, SHELL-22: with no press, a name this device can open is recommended above the code, its button first', async () => {
        openedAt('https://192.168.1.20:4310/');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        const offer = offerOf(r.container);
        expect(offer?.previousElementSibling?.tagName).toBe('HEADER');
        expect(offer?.nextElementSibling?.tagName).toBe('FORM');
        expect([...(offer?.querySelectorAll('button') ?? [])].map(b => b.textContent)).toEqual([
            'Open n64mini.local',
            'Stay here and pair',
        ]);
        expect(offer?.textContent).toContain('It keeps working if the PC’s address changes.');
        expect(calls).toEqual([
            'GET /api/pairing',
            'GET /api/hostnames',
            'GET https://n64mini.local:4310/api/ping',
        ]);
        /* found is not chosen */
        expect(opened.urls).toEqual([]);
        expect(localStorage.getItem(ASKED_KEY)).toBeNull();
    });

    it('PAIRING-100: while it looks the page is not drawn yet, so nothing on it can move', async () => {
        openedAt('https://192.168.1.20:4310/');
        let release: () => void = () => {};
        stubPc({ nameReachable: true, pingHeld: new Promise<void>(done => (release = done)) });
        const r = door();
        await settle();
        expect(r.text()).toBe(CONNECTING_LINE);
        release();
        await settle();
        expect(offerOf(r.container)).not.toBeNull();
        fieldOf(r.container);
    });

    it('PAIRING-100: a name with no answer in the limit is not mentioned, then or later', async () => {
        openedAt('https://192.168.1.20:4310/');
        let release: () => void = () => {};
        stubPc({ nameReachable: true, pingHeld: new Promise<void>(done => (release = done)) });
        const r = door();
        await settle();
        await act(() => vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS));
        fieldOf(r.container);
        type(r.container, '1234');
        release();
        await settle();
        expect(r.text()).not.toContain('.local');
        expect(fieldOf(r.container).value).toBe('1234');
    });

    it('PAIRING-100: a name that cannot be opened is not mentioned, and the page is drawn at once', async () => {
        openedAt('https://192.168.1.20:4310/');
        stubPc({ nameReachable: false });
        const r = door();
        await settle();
        fieldOf(r.container);
        expect(r.text()).not.toContain('.local');
        expect(opened.urls).toEqual([]);
    });

    it.each([
        ['at the .local name', 'https://n64mini.local:4310/', {}],
        ['once the player stayed at this address', 'https://192.168.1.20:4310/', { asked: true }],
        ['on plain http, where no code can be typed', 'http://192.168.1.20:4310/', {}],
    ])('PAIRING-100: not looked for %s', async (_why, href, extra: { asked?: boolean }) => {
        openedAt(href);
        if (extra.asked) localStorage.setItem(ASKED_KEY, '1');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        expect(offerOf(r.container)).toBeNull();
        expect(r.text()).toContain('Pair this device');
        expect(calls).toEqual(['GET /api/pairing']);
    });

    it('PAIRING-100: a reset while it looks is said at once, with no offer after it', async () => {
        openedAt('https://192.168.1.20:4310/');
        let view = UNPAIRED;
        const held = new Promise<Response>(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => (url === '/api/pairing' ? Promise.resolve(json(view)) : held)),
        );
        const r = door();
        await settle();
        expect(r.text()).toBe(CONNECTING_LINE);
        view = { asker: 'unpaired', hasMain: false };
        /* the next time the page asks who it is */
        await act(() => vi.advanceTimersByTimeAsync(3000));
        expect(r.text()).toContain('Mabel was reset');
        expect(offerOf(r.container)).toBeNull();
    });

    it('PAIRING-100: staying takes the offer away, keeps what was typed, puts the focus on the code and is remembered', async () => {
        openedAt('https://192.168.1.20:4310/');
        stubPc({ nameReachable: true });
        const r = door();
        await settle();
        type(r.container, '1234');
        click(r.container, STAY);
        expect(offerOf(r.container)).toBeNull();
        expect(fieldOf(r.container).value).toBe('1234');
        expect(document.activeElement).toBe(fieldOf(r.container));
        expect(localStorage.getItem(ASKED_KEY)).toBe('1');
        expect(opened.urls).toEqual([]);
    });
});

describe('PAIRING-101: a code is spent where it is, and the move carries none', () => {
    it('PAIRING-101: with a code in the link the code is spent at once, here, and no name is looked for', async () => {
        openedAt('https://192.168.1.20:4310/#pair=12345678');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        expect(calls.filter(c => c.startsWith('POST'))).toEqual(['POST /api/pairing/pair']);
        expect(calls).not.toContain('GET /api/hostnames');
        expect(offerOf(r.container)).toBeNull();
        expect(opened.urls).toEqual([]);
    });

    it('PAIRING-101: the move carries the path and query alone: no setting, and no half-typed code', async () => {
        openedAt('https://192.168.1.20:4310/?x=1');
        localStorage.setItem('mabel.activePanel', 'map');
        const calls = stubPc({ nameReachable: true });
        const r = door();
        await settle();
        type(r.container, '1234567');
        click(r.container, OPEN);
        await settle();
        expect(opened.urls).toEqual(['https://n64mini.local:4310/?x=1']);
        expect(calls.filter(c => c.startsWith('POST'))).toEqual([]);
    });

    it('PAIRING-101: a link’s code opened while it looks ends the look: no offer follows', async () => {
        openedAt('https://192.168.1.20:4310/');
        let release: () => void = () => {};
        const calls = stubPc({
            nameReachable: true,
            pingHeld: new Promise<void>(done => (release = done)),
            pairAnswer: () => Promise.resolve(json({ error: 'no' }, 403)),
        });
        const r = door();
        await settle();
        window.location.hash = '#pair=12345678';
        act(() => void window.dispatchEvent(new Event('hashchange')));
        await settle();
        expect(calls).toContain('POST /api/pairing/pair');
        fieldOf(r.container);
        release();
        await settle();
        expect(offerOf(r.container)).toBeNull();
        expect(opened.urls).toEqual([]);
    });

    it('PAIRING-101: while a typed code is on its way the name can’t be opened, and the page doesn’t move', async () => {
        openedAt('https://192.168.1.20:4310/');
        let refuse: () => void = () => {};
        stubPc({
            nameReachable: true,
            pairAnswer: () =>
                new Promise(done => (refuse = () => done(json({ error: 'no' }, 403)))),
        });
        const r = door();
        await settle();
        type(r.container, '12345678');
        act(() => {
            r.container
                .querySelector('form')
                ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        expect(offerOf(r.container)).not.toBeNull();
        click(r.container, OPEN);
        expect(opened.urls).toEqual([]);
        refuse();
        await settle();
        /* refused: both ways are open again */
        click(r.container, OPEN);
        expect(opened.urls).toEqual(['https://n64mini.local:4310/']);
    });
});
