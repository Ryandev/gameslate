import type { GamePhase, JobStatus } from '@gameslate/sdk';
import type { Guide } from '../guides/guides.js';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import type { Busy } from '../settings/busy.js';
import type { BusySaid } from '../hooks/useBusy.js';
import type { PanelId } from '../settings/appConfig.js';
import { render } from '../testing/render.js';
import {
    MapPlaceholder,
    mapBuildFor,
    pageTitle,
    TopBar,
    type MapBuild,
    type Page,
} from './ShellChrome.js';

describe('MapPlaceholder', () => {
    const show = (
        mapBuild: MapBuild,
        phase: GamePhase = 'in_stage',
        mapsJob: JobStatus | null = null,
    ) =>
        render(
            <MapPlaceholder
                locationTitle="Forest"
                locationLabel="Forest"
                hasGame
                phase={phase}
                mapStatus="ready"
                mapBuild={mapBuild}
                mapsJob={mapsJob}
                nudgeCard={null}
                onNudge={() => undefined}
            />,
        );
    const text = (mapBuild: MapBuild, phase: GamePhase = 'in_stage') =>
        show(mapBuild, phase).text();
    const job = (over: Partial<JobStatus>): JobStatus => ({
        id: 1,
        gameId: 'g',
        folder: 'f',
        state: 'running',
        total: 40,
        done: 12,
        built: 12,
        upToDate: 0,
        failed: 0,
        notes: [],
        failures: [],
        ...over,
    });

    it("MAP-45, MAP-53: while the PC builds the maps and this level is not built it says \"Building this level's map…\", before the title screen's words, and carries no count: the count is the notification area's", () => {
        const t = show('not-built', 'title', job({}));
        expect(t.text()).toContain("Building this level's map…");
        expect(t.text()).not.toMatch(/none are built yet|title screen|12 of 40|parts built/);
        expect(t.container.querySelector('[role=progressbar]')).toBeNull();
        expect(t.container.querySelector('[data-testid=map-build-progress]')).toBeNull();
        expect(t.container.querySelector('[aria-busy=true]')).not.toBeNull();
    });

    it('MAP-320: a gentle build says the level builds slowly while the player plays, with no count', () => {
        const t = show('not-built', 'in_stage', job({ gentle: true }));
        expect(t.text()).toContain("Building this level's map slowly while you play…");
        expect(t.text()).not.toMatch(/12 of 40/);
        expect(t.container.querySelector('[aria-busy=true]')).not.toBeNull();
    });

    it('MAP-45: before the build has listed its parts there is no bar, only that it is getting ready; a failed build says why', () => {
        const ready = show('not-built', 'in_stage', job({ total: 0, done: 0 }));
        expect(ready.text()).toContain("Getting the game's files ready…");
        /* not building yet: the card does not say so before the run has listed its parts */
        expect(ready.text()).not.toContain('Building');
        expect(ready.container.querySelector('[role=progressbar]')).toBeNull();
        const failed = show('not-built', 'in_stage', job({ state: 'failed', error: 'no WAD' }));
        expect(failed.text()).toContain('The map could not be built: no WAD');
        expect(failed.container.querySelector('[role=progressbar]')).toBeNull();
        const noReason = show('not-built', 'in_stage', job({ state: 'failed', failed: 3 }));
        expect(noReason.text()).toContain('The map could not be built: 3 of 40 parts failed');
    });

    it.each([
        ['the registry still loads', true, 'loading', 'Loading map…'],
        ['the registry failed', true, 'failed', "Couldn't load this game's map data"],
        ['no game is live', false, 'ready', 'Waiting for an active game session'],
    ] as const)(
        'MAP-45: while %s, the card says so and shows no build count under it',
        (_w, hasGame, mapStatus, said) => {
            const t = render(
                <MapPlaceholder
                    locationTitle="Forest"
                    locationLabel="Forest"
                    hasGame={hasGame}
                    phase="in_stage"
                    mapStatus={mapStatus}
                    mapBuild="not-built"
                    mapsJob={job({})}
                    nudgeCard={null}
                    onNudge={() => undefined}
                />,
            );
            expect(t.text()).toContain(said);
            expect(t.container.querySelector('[role=progressbar]')).toBeNull();
            expect(t.container.querySelector('[aria-busy=true]')).toBeNull();
        },
    );

    /* Review fix: games whose maps are built on the PC said "No floorplan is registered" before
     * the player had built any, as if the game had no map */
    it('FIRSTRUN-25: says the maps are not built yet, and points only at a button that is on the page', () => {
        const words = (buildButton: 'below' | 'elsewhere' | 'none') => {
            const t = render(
                <MapPlaceholder
                    locationTitle="Forest"
                    locationLabel="Forest"
                    hasGame
                    phase="in_stage"
                    mapStatus="ready"
                    mapBuild="not-built"
                    mapsJob={null}
                    nudgeCard={null}
                    onNudge={() => undefined}
                    buildButton={buildButton}
                />,
            );
            return t.container.querySelector('p')?.textContent ?? '';
        };
        expect(words('below')).toMatch(/none are built yet: press "Build maps" below\.$/);
        expect(words('below')).not.toMatch(/cog/);
        expect(words('none')).toMatch(/none are built yet\.$/);
        expect(words('none')).not.toMatch(/cog|Build maps/);
        expect(words('elsewhere')).toBe('Answer on the PC or a paired device.');
        expect(text('not-built')).not.toMatch(/registered|cog/);
    });

    it('says no map was built for this place once some are', () => {
        expect(text('built')).toContain('No map of "Forest" was built from your game files.');
    });

    /* review fix: a pack not loaded, or local assets that couldn't be fetched, aren't "none" */
    it("claims nothing when it can't tell", () => {
        expect(text('unknown')).toContain('No map of "Forest" is loaded.');
    });

    /* MAP-35: on 2026-12-19 SotN's title screen (place "Menus") said "No map of "Menus" was built
     * from your game files", which read as a failed build */
    it.each([
        ['title', "On the game's title screen: the map shows once you're playing."],
        ['menu', "In the game's menus: the map shows once you're playing."],
        ['cutscene', "The game is loading or playing a scene: the map shows once you're playing."],
        ['loading', "The game is loading or playing a scene: the map shows once you're playing."],
    ] as const)(
        'MAP-35, MAP-576: in the %s phase it says the map comes with play, not that one is missing',
        (phase, said) => {
            for (const build of ['built', 'not-offered', 'unknown'] as const) {
                expect(text(build, phase)).toContain(said);
                expect(text(build, phase)).not.toMatch(/No map of|No floorplan/);
            }
        },
    );

    it('says no floorplan is registered for a game that builds none', () => {
        expect(text('not-offered')).toContain('No floorplan is registered for "Forest".');
    });
});

describe('pageTitle', () => {
    it('SETTINGS-300: Settings is titled in the mock-up’s words', () => {
        expect(pageTitle('settings', {})).toBe('GameSlate settings');
    });
});

describe('mapBuildFor', () => {
    it.each([
        [undefined, 'built', 'unknown'],
        [{ buildsAssets: false }, 'built', 'not-offered'],
        [{ buildsAssets: true }, 'not-built', 'not-built'],
        [{ buildsAssets: true }, 'built', 'built'],
        [{ buildsAssets: true }, 'unknown', 'unknown'],
    ] as const)('pack %o, extraction %s: %s', (pack, extraction, expected) => {
        expect(mapBuildFor(pack, extraction)).toBe(expected);
    });
});

describe('TopBar', () => {
    const PANELS: readonly PanelId[] = ['map', 'inventory', 'missions', 'reference', 'chat'];
    const bar = (
        current: Page | null,
        opts: {
            logo?: { src: string; alt: string } | null;
            tabIconSrc?: (panel: PanelId) => string | null;
            titles?: Partial<Record<PanelId, string>>;
            guides?: Guide[];
            disabled?: boolean;
            needsCount?: number;
            busy?: Busy | null;
            said?: BusySaid;
        } = {},
    ) => {
        const picked: string[] = [];
        const r = render(
            <TopBar
                enabledPanels={PANELS}
                logo={opts.logo ?? null}
                tabIconSrc={opts.tabIconSrc ?? (() => null)}
                titles={opts.titles ?? {}}
                guides={opts.guides ?? []}
                onAddGuide={() => picked.push('add-guide')}
                current={current}
                tabsDisabled={opts.disabled ?? false}
                onSelect={p => picked.push(p)}
                onOpenSettings={() => picked.push('cog')}
                needsCount={opts.needsCount ?? 0}
                busy={opts.busy ?? null}
                said={opts.said ?? ''}
            />,
        );
        return { r, picked, b: r.container };
    };

    it('SETTINGS-200: the cog carries the number of things waiting, and with none there is no badge, not a 0', () => {
        const cogOf = (needsCount: number) =>
            bar('map', { needsCount }).b.querySelector('[data-panel-tab=settings]');
        expect(cogOf(2)?.querySelector('.fm-cog-badge')?.textContent).toBe('2');
        expect(cogOf(0)?.querySelector('.fm-cog-badge')).toBeNull();
        expect(cogOf(0)?.textContent).not.toContain('0');
    });

    it('SETTINGS-201: the number is a word to a screen reader, and the cog is just Settings with nothing waiting', () => {
        const cogOf = (needsCount: number) =>
            bar('map', { needsCount }).b.querySelector('[data-panel-tab=settings]');
        expect(cogOf(1)?.getAttribute('aria-label')).toBe('Settings, 1 waiting on you');
        expect(cogOf(3)?.getAttribute('aria-label')).toBe('Settings, 3 waiting on you');
        expect(cogOf(0)?.getAttribute('aria-label')).toBe('Settings');
        expect(cogOf(3)?.querySelector('.fm-cog-badge')?.getAttribute('aria-hidden')).toBe('true');
    });

    const busyOf = (fraction: number | null): Busy => ({
        job: {
            id: 1,
            gameId: 'g',
            folder: 'f',
            state: 'running',
            total: 10,
            done: 4,
            built: 4,
            upToDate: 0,
            failed: 0,
            notes: [],
            failures: [],
        },
        gameTitle: 'Game',
        pluginId: 'p',
        fraction,
    });
    const cogBar = (busy: Busy | null, needsCount = 0) =>
        bar('map', { busy, needsCount }).b.querySelector('.fm-topbar-cog');

    it('NOTICE-01: a running job puts a bar inside the cog as full as it is done; no job, no bar', () => {
        const cog = cogBar(busyOf(0.4));
        const fill = cog?.querySelector<HTMLElement>('.fm-cog-bar > span');
        expect(fill?.style.width).toBe('40%');
        expect(cog?.classList.contains('is-busy')).toBe(true);
        /* the demo's checks read the count from the bar (tools/ui-check-demo-islands.mjs) */
        const bar = cog?.querySelector('.fm-cog-bar');
        expect(bar?.getAttribute('data-done')).toBe('4');
        expect(bar?.getAttribute('data-total')).toBe('10');
        expect(cogBar(null)?.querySelector('.fm-cog-bar')).toBeNull();
        expect(cogBar(null)?.classList.contains('is-busy')).toBe(false);
    });

    it("NOTICE-01: the bar is the button's own and says nothing itself (the Settings row is the progressbar)", () => {
        const cog = cogBar(busyOf(0.4));
        expect(cog?.querySelector('.fm-cog-bar')?.getAttribute('aria-hidden')).toBe('true');
        expect(cog?.querySelector('[role=progressbar]')).toBeNull();
        expect(cog?.textContent).toBe('');
    });

    it('NOTICE-04: before the parts are counted the bar is marked unknown, which slides, or stripes under reduced motion', () => {
        expect(cogBar(busyOf(null))?.querySelector('.fm-cog-bar')?.classList).toContain(
            'is-unknown',
        );
        expect(cogBar(busyOf(0.4))?.querySelector('.fm-cog-bar')?.classList).not.toContain(
            'is-unknown',
        );
        const css = fs.readFileSync('packages/web/src/styles.css', 'utf8');
        const reduced = css.slice(css.indexOf('/* NOTICE-04'));
        expect(reduced).toMatch(/prefers-reduced-motion: reduce\) \{[^@]*\.fm-cog-bar\.is-unknown/);
    });

    it('NOTICE-04, DEMO-37: a bar with no count yet carries no count, as the old toast showed none (the demo page starts its build at 0 parts, and its check reads any count as the map built)', () => {
        const bar = cogBar(busyOf(null))?.querySelector('.fm-cog-bar');
        expect(bar).not.toBeNull();
        expect(bar?.hasAttribute('data-testid')).toBe(false);
        expect(bar?.hasAttribute('data-done')).toBe(false);
        expect(bar?.hasAttribute('data-total')).toBe(false);
    });

    it('NOTICE-03: the number reads 9+ above nine, and is never in the bar', () => {
        expect(cogBar(busyOf(0.4), 9)?.querySelector('.fm-cog-badge')?.textContent).toBe('9');
        expect(cogBar(busyOf(0.4), 10)?.querySelector('.fm-cog-badge')?.textContent).toBe('9+');
        expect(cogBar(busyOf(0.4), 3)?.querySelector('.fm-cog-bar .fm-cog-badge')).toBeNull();
    });

    it('NOTICE-10: the cog is named busy beside how many wait, and a hidden status says the start and the end', () => {
        expect(cogBar(busyOf(0.4), 2)?.getAttribute('aria-label')).toBe(
            'Settings, busy, 2 waiting on you',
        );
        expect(cogBar(busyOf(0.4))?.getAttribute('aria-label')).toBe('Settings, busy');
        const { b } = bar('map', { busy: busyOf(0.4), said: 'GameSlate is busy' });
        const status = b.querySelector('[role=status]');
        expect(status?.textContent).toBe('GameSlate is busy');
        expect(status?.classList).toContain('visually-hidden');
        expect(b.querySelector('.fm-topbar-cog')?.contains(status ?? null)).toBe(false);
    });

    it("SHELL-02: lays out the logo, the tabs and the cog, and keeps the logo's place without one", () => {
        const { b } = bar('map', { logo: { src: '/icons/game_logo.webp', alt: 'The Game' } });
        const parts = [...(b.querySelector('.fm-topbar')?.children ?? [])].map(e => e.className);
        expect(parts).toEqual(['fm-topbar-logo', 'fm-panel-tabs', 'fm-topbar-end']);
        expect(b.querySelector('.fm-topbar-logo img')?.getAttribute('alt')).toBe('The Game');
        /* the empty place keeps the tabs centred */
        expect(bar('map').b.querySelector('.fm-topbar-logo')?.children).toHaveLength(0);
    });

    it("SHELL-05: draws the game's icon on a tab its theme names, and falls back to the app's on the rest", () => {
        const { b } = bar('map', {
            tabIconSrc: panel => (panel === 'map' ? '/icons/dungeon_map.webp' : null),
        });
        const tabs = [...b.querySelectorAll('.fm-tab')];
        expect(tabs[0]?.querySelector('img.fm-tab-icon')?.getAttribute('src')).toBe(
            '/icons/dungeon_map.webp',
        );
        expect(tabs[1]?.querySelector('img')).toBeNull();
        expect(tabs[1]?.querySelector('svg')).not.toBeNull();
    });

    it("SHELL-03: a tab is its icon alone, named to a screen reader in the theme's words or the app's", () => {
        const { b } = bar('inventory', { titles: { inventory: 'Items', reference: 'Quest' } });
        const tabs = [...b.querySelectorAll('.fm-tab')];
        expect(tabs.map(t => t.getAttribute('aria-label'))).toEqual([
            'Map',
            'Items',
            'Missions',
            'Quest',
            'Chat',
        ]);
        /* no name in the bar: the page's own title strip says it (SHELL-08) */
        expect(tabs.map(t => t.textContent)).toEqual(['', '', '', '', '']);
        expect(tabs.map(t => t.getAttribute('aria-current'))).toEqual([
            null,
            'page',
            null,
            null,
            null,
        ]);
    });

    it('SHELL-06: goes to a tapped panel, and the cog opens Settings, marked while it shows', () => {
        const { r, picked, b } = bar('map');
        r.click(b.querySelectorAll<HTMLElement>('.fm-tab')[2]);
        r.click(b.querySelector<HTMLElement>('.fm-topbar-cog') ?? undefined);
        expect(picked).toEqual(['missions', 'cog']);
        /* SHELL-06: a plain cog, named only to a screen reader */
        expect(b.querySelector('.fm-topbar-cog')?.textContent).toBe('');
        expect(b.querySelector('.fm-topbar-cog')?.getAttribute('aria-label')).toBe('Settings');
        const onSettings = bar('settings').b;
        expect(onSettings.querySelector('.fm-topbar-cog')?.getAttribute('aria-current')).toBe(
            'page',
        );
        expect(onSettings.querySelector('.fm-tab.active')).toBeNull();
    });

    it('SHELL-08: holds only navigation: options live in each page', () => {
        expect(bar('map').b.querySelector('[aria-label$="panel options"]')).toBeNull();
    });
    const IGN: Guide = {
        id: 'g1',
        name: 'IGN',
        url: 'https://www.ign.com/g',
        frame: 'allowed',
        icon: true,
    };
    const NL: Guide = {
        id: 'g2',
        name: 'nintendo life',
        url: 'https://www.nintendolife.com/g',
        frame: 'refused',
        icon: false,
    };

    it('GUIDES-11: a guide’s tab follows the panels, and the + sits beside the cog outside the scrolling row, named for the guide', () => {
        const { b } = bar('map', { guides: [IGN, NL] });
        const tabs = [...b.querySelectorAll('.fm-panel-tabs button')].map(
            e => e.getAttribute('data-panel-tab') ?? 'add',
        );
        expect(tabs.slice(-2)).toEqual(['guide:g1', 'guide:g2']);
        expect(tabs).not.toContain('add');
        const end = [...(b.querySelectorAll('.fm-topbar-end > button') ?? [])].map(
            e => e.getAttribute('data-panel-tab') ?? 'add',
        );
        expect(end).toEqual(['add', 'settings']);
        expect(b.querySelector('[data-panel-tab="guide:g2"]')?.getAttribute('aria-label')).toBe(
            'nintendo life',
        );
        expect(b.querySelector('[data-add-guide]')?.getAttribute('aria-label')).toBe('Add a guide');
    });

    it('GUIDES-11: shows the site’s icon from the PC, or the name’s first letter on a tile', () => {
        const { b } = bar('map', { guides: [IGN, NL] });
        expect(b.querySelector('[data-panel-tab="guide:g1"] img')?.getAttribute('src')).toBe(
            '/api/guides/icon/g1',
        );
        expect(b.querySelector('[data-panel-tab="guide:g1"] .fm-guide-letter')).toBeNull();
        expect(b.querySelector('[data-panel-tab="guide:g2"] img')).toBeNull();
        expect(b.querySelector('[data-panel-tab="guide:g2"] .fm-guide-letter')?.textContent).toBe(
            'N',
        );
    });

    it('GUIDES-11: a tap on a guide’s tab selects its page, the + asks to add, and the open one is current', () => {
        const { r, b, picked } = bar('guide:g2', { guides: [IGN, NL] });
        r.click(b.querySelector<HTMLElement>('[data-panel-tab="guide:g1"]') ?? undefined);
        r.click(b.querySelector<HTMLElement>('[data-add-guide]') ?? undefined);
        expect(picked).toEqual(['guide:g1', 'add-guide']);
        expect(b.querySelector('[data-panel-tab="guide:g2"]')?.getAttribute('aria-current')).toBe(
            'page',
        );
        expect(
            b.querySelector('[data-panel-tab="guide:g1"]')?.getAttribute('aria-current'),
        ).toBeNull();
        expect(b.querySelector('[data-panel-tab="map"]')?.getAttribute('aria-current')).toBeNull();
    });

    it('SHELL-24: with no game live every tab but Settings is aria-disabled, unfocusable and does nothing, still named', () => {
        const { r, b, picked } = bar(null, { guides: [IGN], disabled: true });
        const tabs = [...b.querySelectorAll<HTMLElement>('.fm-tab, [data-add-guide]')];
        /* the five panels, the guide and the + */
        expect(tabs).toHaveLength(7);
        for (const t of tabs) {
            expect(t.getAttribute('aria-disabled')).toBe('true');
            expect(t.tabIndex).toBe(-1);
            expect(t.getAttribute('aria-label')).toBeTruthy();
            r.click(t);
        }
        expect(picked).toEqual([]);
        expect(b.querySelector('.fm-tab.active, [aria-current]')).toBeNull();
        /* Settings stays a live button */
        const cog = b.querySelector<HTMLElement>('.fm-topbar-cog');
        expect(cog?.hasAttribute('aria-disabled')).toBe(false);
        r.click(cog ?? undefined);
        expect(picked).toEqual(['cog']);
    });

    it('SHELL-24: with a game live no tab is disabled', () => {
        const { b } = bar('map', { guides: [IGN] });
        expect(b.querySelector('[aria-disabled]')).toBeNull();
    });
});
