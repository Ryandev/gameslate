import type { MapTrail } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showAreaPin } from '../hooks/useViewedArea.js';
import { oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import type { TrailState } from '../session/sentTrails.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';
import { wayfinding } from './wayfinding.js';

/* ITEMS-105: a castle with a hall for each of its sizes, a pin of the same id in each, through the
 * real Map panel: what points at the second hall's pin never lights the first's, which its pack hides */

const small = pin('council', {
    label: 'Small hall',
    world: [20, 0, 50],
    hiddenWhen: { flag: 'large' },
});
const large = pin('council', { label: 'Large hall', world: [70, 0, 50] });
const castle = (() => {
    const halls = [small, large].map((lm, nth) => oneLayerMap([lm], `hall_${nth + 1}`));
    return { ...oneLayerMap([]), layers: halls.flatMap(hall => hall.layers) };
})();
const now = state({ locationId: 'castle', flags: { large: true }, position: null });

function mapWith(over: Partial<MapPanelProps>) {
    const gameState = over.gameState ?? now;
    const page = render(
        underSpoilers(
            <MapPanel
                {...mapPanelProps({
                    locationId: 'castle',
                    mapConfig: castle,
                    gameState: now,
                    ...over,
                })}
            />,
            scopeAt('found', { state: gameState }),
        ),
    );
    const names = (selector: string) =>
        [...page.container.querySelectorAll(selector)].map(el => el.textContent?.trim());
    return { page, names };
}

function pinsOn(over: Partial<MapPanelProps>) {
    const { names } = mapWith(over);
    return { drawn: names('.map-landmark'), lit: names('.map-landmark.is-spotlight') };
}

/** What "Show on map" from another place hands the Map. */
function shownFrom(lm: typeof large, layerId: string): Partial<MapPanelProps> {
    let spotlight: MapPanelProps['spotlight'];
    showAreaPin(
        {
            gameId: 'g',
            setViewedArea: () => undefined,
            showSpotlight: target => (spotlight = { target, seq: 1 }),
            setActivePanel: () => undefined,
            followNow: { current: false },
        },
        'castle',
        lm,
        layerId,
    );
    return { spotlight, viewing: { hereName: 'Town', onFollow: () => undefined, layerId } };
}

/** The route the app makes to a pin of the player's own place. */
function routeTo(lm: typeof large, tappedOn?: string, map = castle): MapTrail | null {
    let made: MapTrail | null = null;
    wayfinding({
        gameState: now,
        positionRef: { current: null },
        locMap: map,
        customPinsForLocation: [],
        pinName: () => undefined,
        landmarkName: shown => shown.label,
        next: null,
        send: () => undefined,
        showSpotlight: () => undefined,
        broadcastTrail: trail => (made = trail),
        mapShown: true,
        activePanel: 'map',
        setActivePanel: () => undefined,
        connectedClients: 1,
        flashToast: () => undefined,
        closeNudgeCard: () => undefined,
    }).plotRouteToLandmark(lm, undefined, tappedOn);
    return made;
}

describe('ITEMS-105: a pin that shares its id with one on another floor', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('ITEMS-105: "Show on map" from another place opens its own floor, with it lit', () => {
        const { drawn, lit } = pinsOn(shownFrom(large, 'hall_2'));
        expect(drawn).toEqual([expect.stringContaining('Large hall')]);
        expect(lit).toEqual(drawn);
    });

    it('ITEMS-105: with the spotlight on, the other floor still leaves its hidden twin out', () => {
        const { spotlight } = shownFrom(large, 'hall_2');
        const { page, names } = mapWith({ spotlight });
        expect(names('.map-landmark.is-spotlight')).toEqual([
            expect.stringContaining('Large hall'),
        ]);
        page.click(page.button('hall_1'));
        expect(page.button('hall_1')?.className).toContain('active');
        expect(names('.map-landmark')).toEqual([]);
    });

    it.each<[string, MapTrail | null]>([
        ['the pin itself', routeTo(large)],
        ['a copy of it, as a pin’s card hands over', routeTo({ ...large })],
    ])('ITEMS-105: a route to %s lights it there and not its hidden twin', (_, trail) => {
        const activeTrail: TrailState = { trail, seq: 1, fromAnotherScreen: true };
        /* the first floor is the one shown: the route came from another screen (MAP-602) */
        expect(pinsOn({ activeTrail })).toEqual({ drawn: [], lit: [] });
        const second = { ...castle, layers: [...castle.layers].reverse() };
        expect(pinsOn({ activeTrail, mapConfig: second }).lit).toEqual([
            expect.stringContaining('Large hall'),
        ]);
    });

    /* one floor of a dungeon drawn as two sheets, its pins on both, each at its own place there; only
     * the sheet the player is in is listed */
    const sheets = (chest: Partial<typeof large>) => {
        const made = [20, 70].map((x, nth) =>
            oneLayerMap(
                [pin('chest', { label: 'Chest', world: [x, 0, 50], ...chest })],
                `sheet_${nth + 1}`,
            ),
        );
        return {
            ...oneLayerMap([]),
            layers: made.flatMap((sheet, nth) =>
                sheet.layers.map(floor => ({
                    ...floor,
                    yRange:
                        nth === 0 ? ([0, 9] as [number, number]) : ([10, 99] as [number, number]),
                    revealWhen: { flag: `in_sheet_${nth + 1}` },
                })),
            ),
        };
    };
    it.each([
        ['drawn by name', {}, 'Chest'],
        ['drawn as a "?" for the route alone', { revealWhen: { flag: 'found' } }, '?'],
    ])(
        'ITEMS-105: a route to a chest on one sheet still marks it on the next: %s',
        (_, chest, says) => {
            const mapConfig = sheets(chest);
            const aimedAt = mapConfig.layers[0]?.landmarks.find(lm => lm.id === 'chest');
            if (!aimedAt) throw new Error('no chest');
            const at = pos(0, 50, 0);
            const shown = pinsOn({
                mapConfig,
                activeTrail: {
                    trail: routeTo(aimedAt, undefined, mapConfig),
                    seq: 1,
                    fromAnotherScreen: true,
                },
                positionRef: { current: at },
                yCoord: at.y,
                gameState: state({
                    locationId: 'castle',
                    position: at,
                    flags: { in_sheet_2: true, found: false },
                }),
            });
            expect(shown.lit).toEqual([expect.stringContaining(says)]);
        },
    );

    it('ITEMS-105: a route from a card is to the floor its pin was tapped on, though a copy is at the same spot on another', () => {
        const twoAtOneSpot = {
            ...oneLayerMap([]),
            layers: ['low', 'high'].flatMap(id => oneLayerMap([{ ...large }], id).layers),
        };
        const floorOf = (tappedOn?: string) =>
            routeTo({ ...large }, tappedOn, twoAtOneSpot)?.waypoints.at(-1)?.layerId;
        expect(floorOf('high')).toBe('high');
        expect(floorOf()).toBe('low');
    });

    it('ITEMS-105: the card of a pin on the Map says which floor it was tapped on', () => {
        const asked: (string | undefined)[] = [];
        const { page } = mapWith({
            gameState: state({ locationId: 'castle', flags: { large: true }, position: null }),
            mapConfig: { ...castle, layers: [...castle.layers].reverse() },
            getSpotHint: lm => lm && { title: lm.label, tier1: 'Here.', landmark: lm },
            onPlotRouteToLandmark: (_lm, floorId) => asked.push(floorId),
        });
        const drawn = page.container.querySelector('.map-landmark');
        if (!(drawn instanceof HTMLElement)) throw new Error('no pin');
        page.click(drawn);
        const go = page.button(/Mark route/);
        if (!go) throw new Error(`no route button: ${page.container.textContent}`);
        page.click(go);
        expect(asked).toEqual(['hall_2']);
    });

    it('ITEMS-105: a spotlight that names no floor, from another screen, is found by its id as before', () => {
        const spotlight = { target: { landmarkId: 'council' }, seq: 1 };
        expect(pinsOn({ spotlight }).lit).toEqual([expect.stringContaining('Small hall')]);
    });
});
