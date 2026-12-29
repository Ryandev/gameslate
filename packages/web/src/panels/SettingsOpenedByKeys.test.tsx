import { act, useRef } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { guardNotNull, type PairingCode } from '@gameslate/sdk';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextControl, useArrowFocus } from '../gamepad/arrowFocus.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { PairingSection } from './PairingSection.js';
import { useSettingsInput } from './useSettingsInput.js';
import { SettingsPage } from './SettingsPage.js';

/* STEAMENTRY-14, 15, 16 (#1073): what the page puts in focus when it opens or a code comes up, and
 * where Down goes. jsdom has no layout, so the arrow order is held on boxes laid out as the page
 * draws them, and the sizes by `tools/ui-check-pair-code.mjs` in the browsers. */

const input = (type: string) =>
    act(() => {
        window.dispatchEvent(new Event(type, { bubbles: true }));
    });
const keys = () =>
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
const touch = () => input('pointerdown');

beforeEach(() => {
    window.location.hash = '';
    delete document.documentElement.dataset.input;
});
afterEach(() => {
    document.body.replaceChildren();
});

function settings() {
    const r = render(<SettingsPage {...settingsProps()} />);
    document.body.append(r.container);
    return r;
}

describe('STEAMENTRY-14: a page opened by a key has its first control in focus', () => {
    const open = (r: ReturnType<typeof settings>) =>
        r.click(r.container.querySelector<HTMLElement>('[data-page="spoilers"]') ?? undefined);
    const body = (r: ReturnType<typeof settings>) =>
        r.container.querySelector('.settings-card-body');

    it('by a key: the first control of the page body, not the crumbs, is in focus', () => {
        const r = settings();
        keys();
        open(r);
        const at = document.activeElement;
        expect(body(r)?.contains(at)).toBe(true);
        expect(at).toBe(body(r)?.querySelector('a[href], button:not([disabled]), input, summary'));
    });

    it("by the controller's A (data-input): the same", () => {
        const r = settings();
        touch();
        document.documentElement.dataset.input = 'pad';
        open(r);
        expect(body(r)?.contains(document.activeElement)).toBe(true);
    });

    it('by a touch or a click: nothing is put in focus', () => {
        const r = settings();
        touch();
        open(r);
        expect(body(r)?.contains(document.activeElement)).toBe(false);
    });
});

describe('STEAMENTRY-14: Enter on a real row, a page whose body is still loading', () => {
    let release: (() => void) | null = null;
    beforeEach(() => {
        release = null;
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                String(url).includes('/api/storage')
                    ? new Promise<Response>(resolve => {
                          release = () =>
                              resolve(
                                  new Response(
                                      JSON.stringify({
                                          totalBytes: 10,
                                          maps: [{ gameId: 'mm', bytes: 10 }],
                                      }),
                                      { status: 200 },
                                  ),
                              );
                      })
                    : Promise.resolve(new Response('{}', { status: 404 })),
            ),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('a body with nothing to press yet has the way back in focus, and the first control takes it when it comes', async () => {
        const r = settings();
        keys();
        const row = r.container.querySelector<HTMLElement>('[data-page="storage"]');
        row?.focus();
        act(
            () =>
                void row?.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
                ),
        );
        act(() => row?.click());
        /* STEAMENTRY-18: something is in focus while it loads: the page's way back */
        const crumb = r.container.querySelector('.settings-crumbs a');
        expect(crumb).not.toBeNull();
        expect(document.activeElement).toBe(crumb);
        await act(async () => {
            release?.();
            await new Promise(done => setTimeout(done, 0));
        });
        const body = r.container.querySelector('.settings-card-body');
        const first = body?.querySelector('button, a[href], input, summary');
        expect(first).not.toBeNull();
        expect(document.activeElement).toBe(first);
    });
});

describe('STEAMENTRY-15: the code just made', () => {
    const code: PairingCode = {
        id: 'c1',
        link: 'https://pc.local:1/p/abc',
        landingLink: 'https://pc.local:1/',
        shortCode: '1234',
        expiresInS: 600,
    };
    const withCode = () => {
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        roots.push(root);
        act(() => root.render(<PairingSection api={pairingApi({ code })} />));
        return { container: host };
    };
    const roots: Root[] = [];
    afterEach(() => {
        act(() => roots.splice(0).forEach(r => r.unmount()));
    });
    const done = (host: HTMLElement) =>
        [...host.querySelectorAll('button')].find(b => b.textContent === 'Done');

    it('by a key or a controller, Done is in focus', () => {
        keys();
        const r = withCode();
        expect(document.activeElement).toBe(done(r.container));
    });

    it('by a touch, nothing is put in focus', () => {
        touch();
        withCode();
        expect(document.activeElement).toBe(document.body);
    });

    it('the QR, its words and Done are one block, scrolled into view when it appears', () => {
        const scrolled: Element[] = [];
        Element.prototype.scrollIntoView = function (this: Element) {
            scrolled.push(this);
        };
        touch();
        const r = withCode();
        expect(scrolled).toEqual([r.container.querySelector('.pairing-code')]);
        expect(r.container.querySelector('.pairing-code .share-qr')).not.toBeNull();
        expect(r.container.querySelector('.pairing-code .pairing-short-code')).not.toBeNull();
    });

    it('the css sizes the QR by the height as well as the width, with a floor of 180 px, in the one column of Settings', () => {
        const css = readFileSync(
            path.join(import.meta.dirname, 'settings-shell.css'),
            'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).toMatch(
            /\.settings-own \.pairing-code \.share-qr\s*\{\s*width: clamp\(180px, min\(60vw, 30vh\), 280px\)/,
        );
        /* the block ends clear of the window's bottom edge, however it is scrolled into view */
        expect(css).toMatch(
            /\.settings-own \.pairing-code\s*\{[^}]*padding-bottom: 12px[^}]*scroll-margin-bottom: 12px/,
        );
    });
});

describe('STEAMENTRY-16: Down from Copy link', () => {
    const box = (el: HTMLElement, [left, top, width]: [number, number, number], height = 44) => {
        el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
        return el;
    };
    function Page() {
        const page = useRef<HTMLDivElement>(null);
        useArrowFocus(page);
        return (
            <div ref={page}>
                <button type="button">Show QR code</button>
                <button type="button">Copy link</button>
                <PairingSection
                    api={pairingApi({
                        view: {
                            asker: 'pc',
                            main: 'pc',
                            pending: [],
                            devices: [],
                        },
                    })}
                />
            </div>
        );
    }
    /* as the page draws them at 1280 x 800: the two buttons on a row, Add a device under them at the
     * left, Factory reset… a full-width link two rows lower */
    function layOut(r: ReturnType<typeof render>) {
        const b = (name: string) => {
            const el = [...r.container.querySelectorAll<HTMLElement>('button')].find(x =>
                x.textContent?.includes(name),
            );
            guardNotNull(el, `no ${name}`);
            return el;
        };
        box(b('Show QR code'), [40, 100, 200]);
        box(b('Copy link'), [256, 100, 200]);
        box(b('Add a device'), [40, 160, 160]);
        box(b('Factory reset…'), [40, 400, 700]);
    }

    it('lands on Add a device, to its left on the next row, not on Factory reset…', () => {
        const r = render(<Page />);
        document.body.append(r.container);
        layOut(r);
        const copy = r.button('Copy link') as HTMLButtonElement;
        copy.focus();
        act(() => {
            copy.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
            );
        });
        expect(document.activeElement).toBe(r.button('Add a device'));
        const list = [...r.container.querySelectorAll<HTMLElement>('button')];
        expect(nextControl(list, r.button('Add a device') ?? null, 'down')).toBe(
            r.button('Factory reset…'),
        );
        expect(nextControl(list, r.button('Factory reset…') ?? null, 'up')).toBe(
            r.button('Add a device'),
        );
    });

    it('Up and Down never move sideways: a control beside, a few px taller, is not below', () => {
        const r = render(<Page />);
        document.body.append(r.container);
        layOut(r);
        const row = [...r.container.querySelectorAll<HTMLElement>('button')];
        const [show, copy] = [r.button('Show QR code'), r.button('Copy link')];
        /* tops aligned at 100: a 44 px button beside a 50 px one, centres 3 px apart */
        box(copy as HTMLElement, [256, 100, 200], 50);
        expect(nextControl(row, show ?? null, 'down')).toBe(r.button('Add a device'));
        /* with nothing else below, the one beside is still better than none */
        const two = [show, copy].filter((b): b is HTMLButtonElement => b !== undefined);
        expect(nextControl(two, show ?? null, 'down')).toBe(copy);
    });

    it('beside each other on a row, the nearest across is still the one beside', () => {
        const r = render(<Page />);
        document.body.append(r.container);
        layOut(r);
        const list = [...r.container.querySelectorAll<HTMLElement>('button')];
        expect(nextControl(list, r.button('Show QR code') ?? null, 'right')).toBe(
            r.button('Copy link'),
        );
        expect(nextControl(list, r.button('Show QR code') ?? null, 'down')).toBe(
            r.button('Add a device'),
        );
    });

    it('Factory reset… is on a row of its own under Add a device, so Down from a row above reaches Add a device at every width', () => {
        const css = readFileSync(
            path.join(import.meta.dirname, 'settings-shell.css'),
            'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).toMatch(
            /\.settings-own \.pairing-pc > \.text-link-btn\s*\{[^}]*display: block/,
        );
    });

    it('with the phone layout, Add a device and Factory reset… on rows of their own, Down from Copy link is Add a device', () => {
        const r = render(<Page />);
        document.body.append(r.container);
        const b = (name: string) => {
            const el = [...r.container.querySelectorAll<HTMLElement>('button')].find(x =>
                x.textContent?.includes(name),
            );
            guardNotNull(el, `no ${name}`);
            return el;
        };
        /* 390 wide: Show QR code and Copy link on a row, Add a device alone at the left, Factory
         * reset… alone on the row below (the whole width of its text, centred in its own row) */
        box(b('Show QR code'), [16, 100, 150]);
        box(b('Copy link'), [172, 100, 120]);
        box(b('Add a device'), [16, 150, 140]);
        box(b('Factory reset…'), [16, 200, 358]);
        const list = [...r.container.querySelectorAll<HTMLElement>('button')];
        expect(nextControl(list, b('Copy link'), 'down')).toBe(b('Add a device'));
        expect(nextControl(list, b('Add a device'), 'down')).toBe(b('Factory reset…'));
    });

    it('Factory reset… is in the link colour of the cards, not the page trim', () => {
        const css = readFileSync(
            path.join(import.meta.dirname, 'settings-shell.css'),
            'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).toMatch(
            /\.settings-own \.pairing-pc \.text-link-btn\s*\{\s*color: var\(--accent-text\)/,
        );
    });
});

describe('STEAMENTRY-17: a held Enter presses nothing the page has just put in focus', () => {
    const enter = (to: Element, repeat: boolean) => {
        const ev = new KeyboardEvent('keydown', {
            key: 'Enter',
            repeat,
            bubbles: true,
            cancelable: true,
        });
        act(() => void to.dispatchEvent(ev));
        return ev;
    };

    it('on a page opened by a key: the repeats do not click its first control, the first press does', () => {
        const r = settings();
        keys();
        r.click(r.container.querySelector<HTMLElement>('[data-page="about"]') ?? undefined);
        const first = document.activeElement;
        expect(first?.closest('.settings-card-body')).not.toBeNull();
        expect(enter(first as Element, true).defaultPrevented).toBe(true);
        expect(enter(first as Element, false).defaultPrevented).toBe(false);
    });

    it('on a page that opens on a choice row: the repeats pick nothing, the first press does', () => {
        const onChangeLlmSettings = vi.fn();
        const r = render(
            <SettingsPage {...settingsProps()} onChangeLlmSettings={onChangeLlmSettings} />,
        );
        document.body.append(r.container);
        keys();
        r.click(r.container.querySelector<HTMLElement>('[data-page="ai"]') ?? undefined);
        const row = document.activeElement;
        guardNotNull(row, 'nothing is in focus');
        expect(row.matches('.choice-row input[type="radio"]')).toBe(true);
        for (let i = 0; i < 3; i++) enter(row, true);
        expect(onChangeLlmSettings).not.toHaveBeenCalled();
        enter(row, false);
        expect(onChangeLlmSettings).toHaveBeenCalledOnce();
    });

    it('on a code just made: the repeats do not press Done', () => {
        const api = pairingApi({
            code: {
                id: 'c1',
                link: 'https://pc.local:1/p/abc',
                landingLink: 'https://pc.local:1/',
                shortCode: '1234',
                expiresInS: 600,
            },
        });
        function Held() {
            const page = useRef<HTMLDivElement>(null);
            useSettingsInput(page, { place: 'share', later: [], go: () => undefined });
            return (
                <div ref={page}>
                    <PairingSection api={api} />
                </div>
            );
        }
        const r = render(<Held />);
        document.body.append(r.container);
        keys();
        const done = [...r.container.querySelectorAll('button')].find(
            b => b.textContent === 'Done',
        );
        done?.focus();
        expect(done).toBeDefined();
        expect(enter(done as Element, true).defaultPrevented).toBe(true);
        expect(api.closeCode).not.toHaveBeenCalled();
    });

    it('in a text field of Settings a held key goes through: it types', () => {
        function Field() {
            const page = useRef<HTMLDivElement>(null);
            useSettingsInput(page, { place: 'ai', later: [], go: () => undefined });
            return (
                <div ref={page}>
                    <input type="text" />
                    <textarea />
                </div>
            );
        }
        const r = render(<Field />);
        document.body.append(r.container);
        for (const el of r.container.querySelectorAll('input, textarea')) {
            expect(enter(el, true).defaultPrevented).toBe(false);
        }
    });

    it('outside Settings a repeat is left alone', () => {
        const outside = document.createElement('button');
        document.body.append(outside);
        settings();
        expect(enter(outside, true).defaultPrevented).toBe(false);
    });
});

describe('STEAMENTRY-18: a page inside a page has its first control in focus too', () => {
    const game = {
        gameId: 'oot',
        title: 'Ocarina of Time',
        plugin: { id: 'soh', name: 'Ship of Harkinian' },
        status: 'allowed',
        problem: null,
        filesAgain: false,
        switches: {
            read: { on: true, usable: true },
            live: { on: true, usable: true },
            folders: [],
        },
    };
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    String(url).startsWith('/api/permissions')
                        ? new Response(JSON.stringify({ problem: null, games: [game] }))
                        : new Response('{}', { status: 404 }),
                ),
            ),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        window.location.hash = '';
    });
    const settle = () =>
        act(async () => {
            await new Promise(done => setTimeout(done, 10));
        });

    it("from the Permissions list, by a key, a game's own page takes the focus on its first control", async () => {
        window.location.hash = '#settings/permissions';
        const r = settings();
        keys();
        await settle();
        const go = [...r.container.querySelectorAll<HTMLElement>('a.settings-row')].find(a =>
            a.textContent?.includes('Ocarina of Time'),
        );
        go?.focus();
        act(() => go?.click());
        await settle();
        expect(window.location.hash).toBe('#settings/permissions/oot');
        const body = r.container.querySelector('.settings-card-body');
        expect(body?.contains(document.activeElement)).toBe(true);
    });

    it("a game's page opened by its address, in the Steam entry, has it too", async () => {
        window.history.replaceState(null, '', '/?steam');
        window.location.hash = '#settings/permissions/oot';
        const r = settings();
        await settle();
        const body = r.container.querySelector('.settings-card-body');
        expect(body?.contains(document.activeElement)).toBe(true);
        window.history.replaceState(null, '', '/');
    });
});
