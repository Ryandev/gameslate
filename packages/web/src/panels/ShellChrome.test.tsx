import { describe, expect, it } from 'vitest';
import type { PanelId } from '../appConfig.js';
import { render } from '../testing/render.js';
import { MapPlaceholder, mapBuildFor, TopBar, type MapBuild, type Page } from './ShellChrome.js';

describe('MapPlaceholder', () => {
    const text = (mapBuild: MapBuild) =>
        render(
            <MapPlaceholder
                locationTitle="Forest"
                locationLabel="Forest"
                hasGame
                mapStatus="ready"
                mapBuild={mapBuild}
                nudgeCard={null}
                onNudge={() => undefined}
            />,
        ).text();

    /* Review fix: games whose maps are built on the PC said "No floorplan is registered" before
     * the player had built any, as if the game had no map */
    it('says the maps are not built yet, and where to build them', () => {
        expect(text('not-built')).toMatch(/none are built yet.*cog.*Build maps/);
        expect(text('not-built')).not.toMatch(/registered/);
    });

    it('says no map was built for this place once some are', () => {
        expect(text('built')).toContain('No map of "Forest" was built from your game files.');
    });

    /* review fix: a pack not loaded, or local assets that couldn't be fetched, aren't "none" */
    it("claims nothing when it can't tell", () => {
        expect(text('unknown')).toContain('No map of "Forest" is loaded.');
    });

    it('says no floorplan is registered for a game that builds none', () => {
        expect(text('not-offered')).toContain('No floorplan is registered for "Forest".');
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
        current: Page,
        opts: {
            logo?: { src: string; alt: string } | null;
            tabIconSrc?: (panel: PanelId) => string | null;
            titles?: Partial<Record<PanelId, string>>;
        } = {},
    ) => {
        const picked: string[] = [];
        const r = render(
            <TopBar
                enabledPanels={PANELS}
                logo={opts.logo ?? null}
                tabIconSrc={opts.tabIconSrc ?? (() => null)}
                titles={opts.titles ?? {}}
                current={current}
                onSelect={p => picked.push(p)}
                onOpenSettings={() => picked.push('cog')}
            />,
        );
        return { r, picked, b: r.container };
    };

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

    it("SHELL-03: names every tab in the theme's words or the app's, the shown one marked", () => {
        const { b } = bar('inventory', { titles: { inventory: 'Items', reference: 'Quest' } });
        const tabs = [...b.querySelectorAll('.fm-tab')];
        expect(tabs.map(t => t.getAttribute('aria-label'))).toEqual([
            'Map',
            'Items',
            'Missions',
            'Quest',
            'Chat',
        ]);
        /* each tab carries its name; the stylesheet shows it on the active tab, or all where wide */
        expect(tabs.map(t => t.querySelector('.fm-tab-name')?.textContent)).toHaveLength(5);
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
});
