import { describe, expect, it } from 'vitest';
import type { PanelId } from '../appConfig.js';
import { render } from '../testing/render.js';
import {
    AllPanelsHidden,
    MapPlaceholder,
    mapBuildFor,
    TopBar,
    type MapBuild,
} from './ShellChrome.js';

const NONE_ON = { map: false, inventory: false, missions: false, reference: false, chat: false };

describe('AllPanelsHidden', () => {
    const shown = (available: (p: PanelId) => boolean) =>
        render(
            <AllPanelsHidden
                panels={NONE_ON}
                panelAvailable={available}
                onChangePanels={() => undefined}
                onOpenSettings={() => undefined}
            />,
        );

    it('offers back only the panels the game has', () => {
        const page = shown(p => p !== 'map' && p !== 'reference');
        expect(page.button('Show Map')).toBeUndefined();
        expect(page.button('Show Reference')).toBeUndefined();
        expect(page.button('Show Inventory')).toBeDefined();
        expect(page.button('Show Chat')).toBeDefined();
    });

    it('offers the map and Reference when the game has them', () => {
        const page = shown(() => true);
        expect(page.button('Show Map')).toBeDefined();
        expect(page.button('Show Reference')).toBeDefined();
    });
});

describe('MapPlaceholder', () => {
    const text = (mapBuild: MapBuild) =>
        render(
            <MapPlaceholder
                isSinglePanel={false}
                onOpenSettings={() => undefined}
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
        currentPanel: PanelId,
        logo: { src: string; alt: string } | null = null,
        tabIconSrc: (panel: PanelId) => string | null = () => null,
        plateTitles: Partial<Record<PanelId, string>> | null = null,
    ) =>
        render(
            <TopBar
                enabledPanels={PANELS}
                logo={logo}
                tabIconSrc={tabIconSrc}
                plateTitles={plateTitles}
                currentPanel={currentPanel}
                onSelect={() => undefined}
                locationTitle="Forest"
                lastPlayed={false}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                onOpenSettings={() => undefined}
            />,
        ).container;
    const rightSlots = (currentPanel: PanelId) =>
        [...bar(currentPanel).querySelectorAll('.fm-topbar-right > *')].map(el => el.className);

    it("draws the game's icon on a tab its theme names, and the line icon on the rest", () => {
        const b = bar('map', null, panel => (panel === 'map' ? '/icons/dungeon_map.webp' : null));
        const tabs = [...b.querySelectorAll('.fm-tab')];
        expect(tabs[0]?.querySelector('img.fm-tab-icon')?.getAttribute('src')).toBe(
            '/icons/dungeon_map.webp',
        );
        expect(tabs[1]?.querySelector('img')).toBeNull();
        expect(tabs[1]?.querySelector('svg')).not.toBeNull();
    });

    describe("a theme's plate navigation", () => {
        const plates = (currentPanel: PanelId) => {
            const picked: PanelId[] = [];
            const r = render(
                <TopBar
                    enabledPanels={PANELS}
                    logo={{ src: '/icons/game_logo.webp', alt: 'Logo' }}
                    tabIconSrc={() => null}
                    plateTitles={{ inventory: 'Items', reference: 'Quest' }}
                    currentPanel={currentPanel}
                    onSelect={p => picked.push(p)}
                    locationTitle="Forest"
                    lastPlayed={false}
                    openPanelOptions={null}
                    setOpenPanelOptions={() => undefined}
                    onOpenSettings={() => undefined}
                />,
            );
            const side = [...r.container.querySelectorAll<HTMLElement>('.fm-side-plate')];
            return { r, picked, side };
        };

        it("titles the panel shown, in the theme's words or the app's, with no tabs", () => {
            const { r } = plates('inventory');
            expect(r.container.querySelector('.fm-title-plate')?.textContent).toBe('Items');
            expect(r.container.querySelector('.fm-tab')).toBeNull();
            /* two rows, plates and dots: the bar's fixed one-row height cut the plates off */
            expect(r.container.querySelector('.fm-topbar')?.classList.contains('has-plates')).toBe(
                true,
            );
            expect(r.container.querySelector('.fm-logo')).toBeNull();
            expect(
                plates('missions').r.container.querySelector('.fm-title-plate')?.textContent,
            ).toBe('Missions');
        });

        it('turns to the panels either side, wrapping round at the ends', () => {
            const { r, picked, side } = plates('map');
            expect(side.map(b => b.getAttribute('aria-label'))).toEqual([
                'Previous: Chat',
                'Next: Items',
            ]);
            r.click(side[0]);
            r.click(side[1]);
            expect(picked).toEqual(['chat', 'inventory']);
        });

        it('has a dot per panel, the shown one marked, each one a way there', () => {
            const { r, picked } = plates('reference');
            const dots = [...r.container.querySelectorAll<HTMLElement>('.fm-plate-dot')];
            expect(dots).toHaveLength(5);
            expect(dots.map(d => d.classList.contains('on'))).toEqual([
                false,
                false,
                false,
                true,
                false,
            ]);
            r.click(dots[2]);
            expect(picked).toEqual(['missions']);
        });
    });

    it("shows the game's logo between the tabs and the settings, and nothing without one", () => {
        const withLogo = bar('map', {
            src: '/local-assets/g/icons/game_logo.webp',
            alt: 'The Game',
        });
        const img = withLogo.querySelector(
            'nav + img.fm-logo + .fm-topbar-right',
        )?.previousElementSibling;
        expect(img?.getAttribute('alt')).toBe('The Game');
        expect(bar('map').querySelector('.fm-logo')).toBeNull();
    });

    /* review fix (ui-polish-notes item 5): the options button vanished on Ref, so the tab bar's
     * right edge moved when switching tabs */
    it('keeps the same slots on every tab, the options slot empty where a panel has none', () => {
        const onMap = rightSlots('map').length;
        for (const panel of PANELS) expect(rightSlots(panel)).toHaveLength(onMap);
        expect(rightSlots('reference').some(c => c.includes('topbar-slot-empty'))).toBe(true);
    });

    it('offers panel options only where the panel has them', () => {
        expect(bar('map').querySelector('[aria-label="map panel options"]')).not.toBeNull();
        expect(bar('reference').querySelector('[aria-label$="panel options"]')).toBeNull();
    });
});
