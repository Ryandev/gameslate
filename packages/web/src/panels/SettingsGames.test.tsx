import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { hashOfGame } from '../settings/settings-route.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

/* Settings' home list and breadcrumbs around Games and a game (SETTINGS-220, 221, 226) */

const game = (id: string, title: string) => ({
    id,
    title,
    sources: [{ label: 'Game folder', folder: `/games/${id}`, blocked: false }],
    blocked: false,
    unoffered: [],
    maps: { state: 'none' },
    build: { folder: null, missing: false, declined: false, ended: null },
});

const withGames = (): PluginsApi =>
    ({
        data: {
            plugins: [
                {
                    id: 'n64',
                    name: 'Nintendo 64',
                    version: '0.159.33',
                    untested: false,
                    updateNotices: [],
                    notices: false,
                    author: null,
                    installed: null,
                    features: {
                        live: { available: true, on: true },
                        assets: { available: true, on: false },
                    },
                    mayRead: [],
                    credits: { items: [] },
                    files: { accepted: true, lines: [], grants: [], problem: null },
                    games: [game('ys', 'Yoshi’s Story'), game('mk', 'Mario Kart 64')],
                },
            ],
            job: null,
            hidden: [],
            known: [],
            refused: [],
            installError: null,
            foldersError: null,
            reading: [],
            blocks: { problem: null, games: [], folders: [] },
        },
        error: null,
        startJob: vi.fn(async () => {}),
        cancelJob: vi.fn(async () => {}),
    }) as never;

function settings(over: Partial<SettingsPageProps> = {}) {
    const props: SettingsPageProps = {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: false,
        gameId: 'ys',
        gameTitle: 'Yoshi’s Story',
        connectedClients: 1,
        stayAwakeOn: false,
        onToggleStayAwake: () => undefined,
        llmSettings: settingsForKind('anthropic', 'pc.local'),
        onChangeLlmSettings: () => undefined,
        aiUsage: emptyUsage(new Date()),
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        plugins: withGames(),
        pairing: pairingApi(),
        spoilers: {
            gameTitle: 'Yoshi’s Story',
            level: 'left',
            revealed: 0,
            onLevel: () => undefined,
            onHideRevealed: () => undefined,
        },
        ...over,
    };
    return render(<SettingsPage {...props} />);
}

const crumbs = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.settings-crumbs li')].map(li => li.textContent);

const title = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.settings-page-title')?.textContent ?? null;

beforeEach(() => {
    localStorage.clear();
    window.location.hash = '';
});
afterEach(() => {
    vi.unstubAllGlobals();
    window.location.hash = '';
});

describe('Games in Settings', () => {
    it('SETTINGS-221: the list has a Games row, first under Your PC, with the number of games', () => {
        const r = settings();
        const groups = [...r.container.querySelectorAll('.settings-group')];
        const pc = groups.find(
            g => g.querySelector('.settings-group-title')?.textContent === 'Your PC',
        );
        const first = pc?.querySelector('.settings-row');
        expect(first?.querySelector('.settings-row-title')?.textContent).toBe('Games');
        expect(first?.querySelector('.settings-state')?.textContent).toBe('2');
    });

    it('SETTINGS-221: with the PC not answered yet the row has no value', () => {
        const plugins = { ...withGames(), data: null };
        const r = settings({ plugins });
        const row = r.container.querySelector('[data-page="games"]');
        expect(row?.querySelector('.settings-state')).toBeNull();
    });

    it('SETTINGS-220: the row opens Games at #settings/games, with breadcrumbs Settings › Games', () => {
        const r = settings();
        r.click(r.container.querySelector<HTMLElement>('[data-page="games"]') ?? undefined);
        expect(window.location.hash).toBe('#settings/games');
        expect(title(r)).toBe('Games');
        expect(crumbs(r)).toEqual(['Settings', 'Games']);
        expect(r.text()).toContain('2 games GameSlate can follow.');
    });

    it('SETTINGS-220: a game’s address opens its page and keeps its id in the address', () => {
        window.location.hash = hashOfGame('ys');
        const r = settings();
        expect(title(r)).toBe('Yoshi’s Story');
        expect(window.location.hash).toBe(hashOfGame('ys'));
        expect(r.text()).toContain('Maps are built as you play');
    });

    it('SETTINGS-226: a game’s page has breadcrumbs Settings › Games › the game; Games leads back', () => {
        window.location.hash = hashOfGame('ys');
        const r = settings();
        expect(crumbs(r)).toEqual(['Settings', 'Games', 'Yoshi’s Story']);
        const games = [...r.container.querySelectorAll<HTMLAnchorElement>('.settings-crumbs a')][1];
        r.click(games);
        expect(window.location.hash).toBe('#settings/games');
        expect(title(r)).toBe('Games');
        expect(crumbs(r)).toEqual(['Settings', 'Games']);
    });

    it('SETTINGS-220: a tapped game row opens its page and adds a history step', () => {
        window.location.hash = '#settings/games';
        const r = settings();
        r.click(r.container.querySelector<HTMLButtonElement>('.games-group-head') ?? undefined);
        const link = [...r.container.querySelectorAll('a')].find(a =>
            a.textContent?.includes('Mario Kart 64'),
        );
        r.click(link);
        expect(window.location.hash).toBe(hashOfGame('mk'));
        expect(title(r)).toBe('Mario Kart 64');
    });

    it('SETTINGS-220: an address naming no listed game shows the list and the address says so', async () => {
        window.location.hash = hashOfGame('nope');
        const r = settings();
        await act(async () => {});
        expect(title(r)).toBe('Games');
        expect(window.location.hash).toBe('#settings/games');
    });

    it('SETTINGS-234: an address holding markup draws none of it', async () => {
        window.location.hash = '#settings/games/<img src=x onerror=1>';
        const r = settings();
        await act(async () => {});
        expect(r.container.querySelector('img')).toBeNull();
        expect(r.text()).not.toContain('onerror');
    });

    it('SETTINGS-232: Provided by opens Settings → Plugins', () => {
        window.location.hash = hashOfGame('ys');
        const r = settings();
        const by = [...r.container.querySelectorAll('a')].find(a =>
            a.textContent?.includes('Provided by'),
        );
        r.click(by);
        expect(window.location.hash).toBe('#settings/plugins');
        expect(title(r)).toBe('Plugins');
    });
});
