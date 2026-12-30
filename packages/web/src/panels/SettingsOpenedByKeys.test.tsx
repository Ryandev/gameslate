import { act, useRef } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { guardNotNull, type PairingCode } from '@gameslate/sdk';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextControl, useArrowFocus } from '../gamepad/arrowFocus.js';
import { NETWORK_ON } from '../testing/shareNetwork.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { AddDevice } from './AddDevice.js';
import { useSettingsInput } from './useSettingsInput.js';
import { SettingsPage } from './SettingsPage.js';

/* STEAMENTRY-14, 15, 16 (#1073): what the page puts in focus when it opens or a code comes up, and
 * where Down goes. jsdom has no layout, so the arrow order is held on boxes laid out as the page
 * draws them, and the sizes by `tools/ui-check-add-device.mjs` in the browsers. */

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
        shortCode: '1234 5678',
        expiresInS: 600,
    };
    const withCode = (usedUp = false) => {
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        roots.push(root);
        const show = (made: PairingCode) =>
            act(() =>
                root.render(
                    <AddDevice
                        code={made}
                        pending={[{ id: made.id, expiresInS: 600, typedUsedUp: usedUp }]}
                        network={NETWORK_ON}
                        renewing={false}
                        onRenew={() => undefined}
                        onDone={() => undefined}
                    />,
                ),
            );
        show(code);
        return { container: host, show };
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

    it('with the digits used up, Make a new code is in focus, and Done again once there is one', () => {
        keys();
        const r = withCode(true);
        expect(document.activeElement?.textContent).toBe('Make a new code');
        r.show({ ...code, id: 'c2' });
        expect(document.activeElement?.textContent).toBe('Make a new code');
    });

    it('STEAMENTRY-15, STEAMENTRY-27, SETTINGS-834: the css keeps the QR at 180 px or more, and draws the digits larger on a TV', () => {
        const css = readFileSync(
            path.join(import.meta.dirname, 'settings-share.css'),
            'utf8',
        ).replace(/\/\*[\s\S]*?\*\//g, '');
        const px = (what: RegExp) => [...css.matchAll(what)].map(m => Number(m[1]));
        const qr = px(/\.add-step \.share-qr\s*\{\s*width: (\d+)px/g);
        expect(qr).toHaveLength(3);
        expect(Math.min(...qr)).toBeGreaterThanOrEqual(180);
        const [small, tv] = px(/\.add-step \.code-box\s*\{[^}]*font-size: (\d+)px/g);
        expect(tv).toBeGreaterThan(small ?? Infinity);
        expect(css).toMatch(/@media \(min-width: 1600px\) and \(min-height: 900px\)/);
    });
});

describe('STEAMENTRY-16: Down goes to the next row, never sideways', () => {
    const box = (el: HTMLElement, [left, top, width]: [number, number, number], height = 44) => {
        el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
        return el;
    };
    const NAMES = ['One', 'Two', 'Under', 'Far'] as const;
    function Page() {
        const page = useRef<HTMLDivElement>(null);
        useArrowFocus(page);
        return (
            <div ref={page}>
                {NAMES.map(n => (
                    <button key={n} type="button">
                        {n}
                    </button>
                ))}
            </div>
        );
    }
    /* two on a row, one under them at the left, and one the page's width two rows lower */
    function layOut() {
        const r = render(<Page />);
        document.body.append(r.container);
        const b = (name: (typeof NAMES)[number]) => {
            const el = r.button(name);
            guardNotNull(el, `no ${name}`);
            return el;
        };
        box(b('One'), [40, 100, 200]);
        box(b('Two'), [256, 100, 200]);
        box(b('Under'), [40, 160, 160]);
        box(b('Far'), [40, 400, 700]);
        return { b, list: NAMES.map(b) };
    }

    it('lands on the control of the next row, to its left, not on the wider one below that', () => {
        const { b, list } = layOut();
        b('Two').focus();
        act(() => {
            b('Two').dispatchEvent(
                new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
            );
        });
        expect(document.activeElement).toBe(b('Under'));
        expect(nextControl(list, b('Under'), 'down')).toBe(b('Far'));
        expect(nextControl(list, b('Far'), 'up')).toBe(b('Under'));
    });

    it('Up and Down never move sideways: a control beside, a few px taller, is not below', () => {
        const { b, list } = layOut();
        /* tops aligned at 100: a 44 px button beside a 50 px one, centres 3 px apart */
        box(b('Two'), [256, 100, 200], 50);
        expect(nextControl(list, b('One'), 'down')).toBe(b('Under'));
        /* with nothing else below, the one beside is still better than none */
        expect(nextControl([b('One'), b('Two')], b('One'), 'down')).toBe(b('Two'));
    });

    it('beside each other on a row, the nearest across is still the one beside', () => {
        const { b, list } = layOut();
        expect(nextControl(list, b('One'), 'right')).toBe(b('Two'));
        expect(nextControl(list, b('One'), 'down')).toBe(b('Under'));
    });

    it('STEAMENTRY-27: on Share, Down from the switch is the i under it, then Add a device', () => {
        const { b, list } = layOut();
        box(b('One'), [16, 100, 358], 56);
        box(b('Two'), [220, 160, 44]);
        box(b('Under'), [16, 224, 358], 52);
        box(b('Far'), [16, 330, 358], 64);
        expect(nextControl(list, b('One'), 'down')).toBe(b('Two'));
        expect(nextControl(list, b('Two'), 'down')).toBe(b('Under'));
        expect(nextControl(list, b('Under'), 'up')).toBe(b('Two'));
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
        const onDone = vi.fn();
        function Held() {
            const page = useRef<HTMLDivElement>(null);
            useSettingsInput(page, { place: 'share', later: [], go: () => undefined });
            return (
                <div ref={page}>
                    <AddDevice
                        code={{
                            id: 'c1',
                            link: 'https://pc.local:1/p/abc',
                            landingLink: 'https://pc.local:1/',
                            shortCode: '1234 5678',
                            expiresInS: 600,
                        }}
                        pending={[]}
                        network={NETWORK_ON}
                        renewing={false}
                        onRenew={() => undefined}
                        onDone={onDone}
                    />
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
        expect(onDone).not.toHaveBeenCalled();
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
