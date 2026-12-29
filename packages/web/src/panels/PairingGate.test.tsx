import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull } from '@gameslate/sdk';
import type * as SecurePage from '../connection/secure-page.js';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { render } from '../testing/render.js';

/*
 * PAIRING-72 (docs/specs/only-paired.md), the door's own behaviour: what it says while the PC
 * hasn't answered, what it does with a link's code, what an unpaired answer deletes, and what it
 * lets the app do.
 */

vi.mock('../connection/secure-page.js', async importOriginal => ({
    ...(await importOriginal<typeof SecurePage>()),
    pageOriginNow: () => 'https://gameslate.local:4310',
}));
const reload = vi.hoisted(() => ({ count: 0 }));
vi.mock('../connection/reload-document.js', () => ({
    reloadDocument: () => {
        reload.count++;
    },
}));

const { PairingGate, CONNECTING_LINE } = await import('./PairingGate.js');

const UNPAIRED = { asker: 'unpaired', hasMain: true };
const RESET = { asker: 'unpaired', hasMain: false };
const CODE = 'A'.repeat(22);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = () => act(async () => {});
const after = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

/** A request that never answers, but gives up when its signal says so, as the real one does. */
const hangs = (init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new TypeError('aborted')));
    });

function stubPc(view: () => unknown, pair?: (init?: RequestInit) => Promise<Response>) {
    const calls: string[] = [];
    const bodies: unknown[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (url === '/api/pairing/pair') {
                bodies.push(JSON.parse(typeof init?.body === 'string' ? init.body : 'null'));
                return pair ? pair(init) : Promise.resolve(json({ error: 'No.' }, 400));
            }
            if (url === '/api/problems/page') return Promise.resolve(json({}));
            return Promise.resolve(json(view()));
        }),
    );
    return { calls, bodies };
}

/** What the app is shown, as the door hands it over. */
let given: { mayClaim: boolean; leave: (hasMain: boolean) => void } | null = null;
const door = () =>
    render(
        <PairingGate>
            {d => {
                given = { mayClaim: d.mayClaim, leave: d.onUnpaired };
                return (
                    <div data-testid="the-app">
                        last game: {localStorage.getItem(STORAGE_KEYS.lastGameId) ?? 'none'}
                    </div>
                );
            }}
        </PairingGate>,
    );
const hash = (h: string) => window.history.replaceState(null, '', `/${h}`);
const app = (r: { container: HTMLElement }) => r.container.querySelector('[data-testid="the-app"]');

beforeEach(() => {
    reload.count = 0;
    given = null;
    localStorage.clear();
    sessionStorage.clear();
    hash('');
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    hash('');
});

describe('PAIRING-72: while the PC has not answered', () => {
    it('PAIRING-72: a PC that never answers shows one line, then lets the app in to say the PC is off', async () => {
        stubPc(() => null);
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => hangs(init)),
        );
        const r = door();
        await settle();
        expect(r.text()).toBe('Connecting to your PC…');
        expect(CONNECTING_LINE).toBe('Connecting to your PC…');
        expect(app(r)).toBeNull();
        await after(5000);
        expect(app(r)).not.toBeNull();
        expect(given?.mayClaim).toBe(false);
    });

    it('PAIRING-72: a code sent to a PC that never answers is given up on, and says the PC could not be reached', async () => {
        stubPc(() => UNPAIRED, hangs);
        const r = door();
        await settle();
        const input = r.container.querySelector('input');
        guardNotNull(input, 'the page has no field');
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
        await after(5000);
        expect(r.text()).toContain("The PC couldn't be reached");
    });
});

describe('PAIRING-72: a link’s code', () => {
    it('PAIRING-72: with no main device, or a PC that does not answer, the code stays in the address for the app to spend and refuse', async () => {
        hash(`#pair=${CODE}`);
        const pc = stubPc(() => RESET);
        const noMain = door();
        await settle();
        expect(app(noMain)).not.toBeNull();
        expect(window.location.hash).toBe(`#pair=${CODE}`);
        expect(pc.calls).toEqual(['GET /api/pairing']);
        expect(given?.mayClaim).toBe(true);
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
        );
        const off = door();
        await settle();
        expect(app(off)).not.toBeNull();
        expect(window.location.hash).toBe(`#pair=${CODE}`);
    });

    it('PAIRING-72: a code on an unpaired device is taken after the door has asked, and spent', async () => {
        hash(`#pair=${CODE}`);
        const pc = stubPc(() => UNPAIRED);
        door();
        await settle();
        /* the third is the refusal asking whether the device is paired already (PAIRING-81) */
        expect(pc.calls).toEqual([
            'GET /api/pairing',
            'POST /api/pairing/pair',
            'GET /api/pairing',
        ]);
        expect(pc.bodies).toEqual([{ code: CODE, touch: false }]);
        expect(window.location.hash).toBe('');
    });

    it('PAIRING-72: a link opened while the door was still asking is spent too', async () => {
        let answer: (r: Response) => void = () => {};
        const pc = stubPc(() => UNPAIRED);
        const answered = vi.fn((url: string, init?: RequestInit) =>
            url === '/api/pairing' && init?.method === undefined
                ? new Promise<Response>(resolve => {
                      answer = resolve;
                  })
                : Promise.resolve(json({ error: 'No.' }, 400)),
        );
        vi.stubGlobal('fetch', answered);
        door();
        await settle();
        hash(`#pair=${CODE}`);
        answer(json(UNPAIRED));
        await settle();
        expect(answered.mock.calls.map(c => c[0])).toContain('/api/pairing/pair');
        expect(pc.bodies).toEqual([]);
        expect(window.location.hash).toBe('');
    });

    it('PAIRING-72: a #carry= fragment is taken off the address of an unpaired page, and stored nowhere', async () => {
        hash('#carry=%7B%7D');
        stubPc(() => UNPAIRED);
        door();
        await settle();
        expect(window.location.hash).toBe('');
        expect(localStorage.length).toBe(0);
    });
});

describe('PAIRING-72: what an unpaired answer deletes', () => {
    const PLAYER = [STORAGE_KEYS.lastGameId, STORAGE_KEYS.customPins, 'gameslate.chat.zelda'];
    const DEVICE = [STORAGE_KEYS.mapOptions, 'gameslate.aiUsage'];
    const seed = () => {
        for (const k of [...PLAYER, ...DEVICE]) localStorage.setItem(k, 'zelda');
    };

    it('PAIRING-72: Remove under an open page deletes the player’s data and keeps the device’s own, and a reload with the PC off shows no game', async () => {
        seed();
        stubPc(() => ({ asker: 'paired', name: 'iPad', hasMain: true }));
        const r = door();
        await settle();
        expect(r.text()).toContain('last game: zelda');
        /* the app finds its socket closed and the PC says unpaired */
        act(() => given?.leave(true));
        await settle();
        expect(app(r)).toBeNull();
        expect(PLAYER.filter(k => localStorage.getItem(k) !== null)).toEqual([]);
        expect(DEVICE.filter(k => localStorage.getItem(k) === null)).toEqual([]);
        /* the page is opened again with the PC off */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
        );
        const again = door();
        await settle();
        expect(again.text()).toContain('last game: none');
    });

    it('PAIRING-72: a page that opens already unpaired deletes them too', async () => {
        seed();
        stubPc(() => UNPAIRED);
        door();
        await settle();
        expect(PLAYER.filter(k => localStorage.getItem(k) !== null)).toEqual([]);
    });

    it('PAIRING-72: a page that opens with no main device, to claim, deletes nothing', async () => {
        seed();
        stubPc(() => RESET);
        door();
        await settle();
        expect(PLAYER.filter(k => localStorage.getItem(k) === null)).toEqual([]);
    });
});

describe('PAIRING-72: the page’s failure reports', () => {
    const failure = () =>
        window.dispatchEvent(
            new ErrorEvent('error', { filename: 'http://localhost/a.js', lineno: 1, colno: 1 }),
        );

    it('PAIRING-72: start once the app is let in, and never on the unpaired page', async () => {
        const unpaired = stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        failure();
        expect(unpaired.calls).not.toContain('POST /api/problems/page');
        r.unmount();
        const open = stubPc(() => RESET);
        door();
        await settle();
        failure();
        expect(open.calls).toContain('POST /api/problems/page');
    });
});

describe('PAIRING-72: the page after a reset', () => {
    it('PAIRING-72: says only that GameSlate was reset, with its Reload button, which reloads', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        stubPc(() => RESET);
        await after(3000);
        expect(r.text()).toBe(
            'GameSlate was reset. Reload this page to make this device the main device.Reload',
        );
        expect(r.container.querySelector('ol')).toBeNull();
        r.container.querySelector('button')?.click();
        expect(reload.count).toBe(1);
    });

    it('PAIRING-72: the page with a main device says, in these words, how to get a code and how to turn sharing off', async () => {
        stubPc(() => UNPAIRED);
        const r = door();
        await settle();
        expect(r.text()).toContain("This device isn't paired. Type the code from the PC:");
        expect(r.text()).toContain(
            'To get a code: on the PC, choose Settings → Share with another device → Add a device, then scan its code or type the short code here.',
        );
        expect(r.text()).toContain(
            'To turn sharing off, use GameSlate on the PC or a paired device (Settings → Share with another device).',
        );
    });
});
