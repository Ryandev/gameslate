import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InstallOffer } from '@gameslate/sdk';
import { InstallOfferSlot } from './InstallOfferSlot.js';
import { InstallOfferBanner } from './InstallOfferBanner.js';
import type { InstallOfferApi } from '../hooks/useInstallOffer.js';
import { render } from '../testing/render.js';

const offer: InstallOffer = {
    plugin: {
        id: 'n64',
        name: 'Nintendo 64',
        version: '0.159.1',
        games: [{ id: 'mk64', title: 'Mario Kart 64' }],
        permissions: [{ key: 'memory:mk64:a', label: "Read Mario Kart 64's memory while it runs" }],
        files: [],
        sha256: 'c'.repeat(64),
        blocked: null,
    },
    game: { id: 'mk64', title: 'Mario Kart 64' },
};

const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));
const clickAsync = async (el: HTMLElement | undefined) => {
    el?.click();
    await settle();
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

const apiOf = (over: Partial<InstallOfferApi> = {}): InstallOfferApi => ({
    offer,
    notNow: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
    ...over,
});

describe('the offer to install a known plugin', () => {
    it('SETTINGS-101: asks in the plugin and game names, with Install and Not now', () => {
        const r = render(<InstallOfferBanner api={apiOf()} />);
        expect(r.text()).toContain('Install the Nintendo 64 plugin to track Mario Kart 64?');
        expect(r.button('Install')).toBeDefined();
        expect(r.button('Not now')).toBeDefined();
    });

    it('SETTINGS-101: shows nothing with no offer', () => {
        expect(render(<InstallOfferBanner api={apiOf({ offer: null })} />).text()).toBe('');
    });

    it('SETTINGS-101, 90: Install lists what the plugin may read and installs nothing until confirmed', async () => {
        const api = apiOf();
        const r = render(<InstallOfferBanner api={api} />);
        await clickAsync(r.button('Install'));
        expect(r.text()).toContain("Read Mario Kart 64's memory while it runs");
        expect(api.install).not.toHaveBeenCalled();
        await clickAsync(r.button('Cancel'));
        expect(api.install).not.toHaveBeenCalled();
        await clickAsync(r.button('Install'));
        await clickAsync(r.button('Install Nintendo 64'));
        expect(api.install).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-101: Not now is sent and asks nothing more', async () => {
        const api = apiOf();
        const r = render(<InstallOfferBanner api={api} />);
        await clickAsync(r.button('Not now'));
        expect(api.notNow).toHaveBeenCalledTimes(1);
        expect(api.install).not.toHaveBeenCalled();
    });

    it('SETTINGS-101: an install the daemon refuses says why in the offer', async () => {
        const api = apiOf({ install: vi.fn(() => Promise.reject(new Error('already installed'))) });
        const r = render(<InstallOfferBanner api={api} />);
        await clickAsync(r.button('Install'));
        await clickAsync(r.button('Install Nintendo 64'));
        expect(r.text()).toContain('already installed');
    });
});

describe('the offer card', () => {
    const other: InstallOffer = {
        plugin: { ...offer.plugin, id: 'ps1', name: 'PlayStation', sha256: 'd'.repeat(64) },
        game: { id: 'ff7', title: 'Final Fantasy VII' },
    };

    it('SETTINGS-101: another plugin offered in the same place starts at its own question', async () => {
        const r = render(<InstallOfferBanner api={apiOf()} />);
        await clickAsync(r.button('Install'));
        expect(r.button('Install Nintendo 64')).toBeDefined();
        r.rerender(<InstallOfferBanner api={apiOf({ offer: other })} />);
        expect(r.text()).toContain('Install the PlayStation plugin to track Final Fantasy VII?');
        expect(r.button('Install PlayStation')).toBeUndefined();
        expect(r.button('Install')).toBeDefined();
    });

    it('SETTINGS-101: it is a status, not an alert, as the other toasts are', () => {
        const r = render(<InstallOfferBanner api={apiOf()} />);
        expect(r.container.querySelector('[role="alert"]')).toBeNull();
        expect(r.container.querySelector('[role="status"]')).not.toBeNull();
    });

    it('SETTINGS-101: a plugin with 29 permissions lists them in a scrolling area that is capped in height', async () => {
        const many = Array.from({ length: 29 }, (_, i) => ({
            key: `memory:g${i}`,
            label: `Read G${i}'s memory while it runs`,
        }));
        const r = render(
            <InstallOfferBanner
                api={apiOf({ offer: { ...offer, plugin: { ...offer.plugin, permissions: many } } })}
            />,
        );
        await clickAsync(r.button('Install'));
        const detail = r.container.querySelector('.install-offer-detail');
        expect(detail?.querySelectorAll('li')).toHaveLength(29);
        expect(
            r.container.querySelector('.install-offer-detail ~ .plugin-job-line'),
        ).not.toBeNull();
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].find(
            ([, sel]) => sel?.trim() === '.maps-build-toast.install-offer .install-offer-detail',
        );
        expect(rule?.[2]).toMatch(/max-height:\s*\d+vh/);
        expect(rule?.[2]).toMatch(/overflow-y:\s*auto/);
    });
});

describe('the offer slot', () => {
    const stub = (calls: string[]) =>
        vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
            calls.push(
                `${init?.method ?? 'GET'} ${url} ${typeof init?.body === 'string' ? init.body : ''}`,
            );
            return Promise.resolve(
                new Response(JSON.stringify(url.endsWith('/offer') ? { offer } : { ok: true })),
            );
        });

    it('SETTINGS-124: a screen that may not change plugins asks for no offer and shows none', async () => {
        const calls: string[] = [];
        stub(calls);
        const r = render(<InstallOfferSlot mayChange={false} />);
        await settle();
        expect(calls).toEqual([]);
        expect(r.text()).toBe('');
    });

    it('SETTINGS-101, 122: a screen that may asks, and Install sends the id, the hash shown and the keys shown, never a URL', async () => {
        const calls: string[] = [];
        stub(calls);
        const r = render(<InstallOfferSlot mayChange />);
        await settle();
        expect(r.text()).toContain('Install the Nintendo 64 plugin to track Mario Kart 64?');
        await clickAsync(r.button('Install'));
        await clickAsync(r.button('Install Nintendo 64'));
        const posted = calls.find(c => c.startsWith('POST /api/plugins/install-known'));
        expect(JSON.parse(posted?.replace(/^POST \S+ /, '') ?? '{}')).toEqual({
            pluginId: 'n64',
            sha256: 'c'.repeat(64),
            wants: ['memory:mk64:a'],
        });
        expect(calls.some(c => c.includes('http'))).toBe(false);
    });
});
