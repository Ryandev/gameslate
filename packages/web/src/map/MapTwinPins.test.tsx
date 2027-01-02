import type { MapTrail } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showAreaPin } from '../hooks/useViewedArea.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import type { TrailState } from '../session/sentTrails.js';
import { render } from '../testing/render.js';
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
    const page = render(
        <MapPanel
            {...mapPanelProps({
                locationId: 'castle',
                mapConfig: castle,
                gameState: now,
                ...over,
            })}
        />,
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
function routeTo(lm: typeof large): MapTrail | null {
    let made: MapTrail | null = null;
    wayfinding({
        gameState: now,
        positionRef: { current: null },
        locMap: castle,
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
    }).plotRouteToLandmark(lm);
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

    it('ITEMS-105: a spotlight that names no floor, from another screen, is found by its id as before', () => {
        const spotlight = { target: { landmarkId: 'council' }, seq: 1 };
        expect(pinsOn({ spotlight }).lit).toEqual([expect.stringContaining('Small hall')]);
    });
});
