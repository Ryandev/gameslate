import { describe, expect, it } from 'vitest';
import type { MapTrail, SpoilerLevel } from '@gameslate/sdk';
import { chipLabel, routeBanner, routeToast, wayfindWords } from './map/route-words.js';
import type { NextNaming } from './map/route-words.js';
import { wayfinding } from './map/wayfinding.js';
import type { WaypointAction } from './settings/appConfig.js';
import {
    HELD_PIN_NAME,
    pinNameOnMap,
    pinNameWhenLoaded,
    type PinSpoilerContext,
} from './spoilers/pinSpoilers.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt } from './testing/spoilers.js';

/* SPOILERS-75 (#774): a pin id names a pin only within its place; Next's step is in the cellar,
 * the player's route is to a pin of the same id in the temple. */

const TITLE = 'Open the sealed door';
const here = state({ position: null, locationId: 'temple', flags: { seen: false } });
const ex1 = pin('ex_1', { label: 'Side Door', world: [40, 0, 40], revealWhen: { flag: 'seen' } });
const map = oneLayerMap([ex1]);
const next: NextNaming = { pinId: 'ex_1', title: TITLE, placeId: 'cellar' };
const LEVELS: SpoilerLevel[] = ['found', 'left'];

const ctxAt = (level: SpoilerLevel): PinSpoilerContext => ({
    scope: scopeAt(level, { state: here }),
    state: here,
    pinRules: [],
    manualDoneForGame: undefined,
    pinCategories: undefined,
});
const nameAt = (level: SpoilerLevel) => (id: string) =>
    pinNameOnMap(id, map.layers, 'temple', ctxAt(level));
const trail: MapTrail = {
    label: 'Wayfind',
    waypoints: [{ landmarkId: 'ex_1', world: ex1.world, layerId: 'f1' }],
};

describe('SPOILERS-75: the words of a route to a pin of the same id in another place', () => {
    it.each(LEVELS)(
        '%s: the banner says "Wayfinding" for the temple, the title for the cellar',
        level => {
            expect(routeBanner(trail, nameAt(level), next, 'temple')).toBe('Wayfinding');
            expect(routeBanner(trail, nameAt(level), next, 'cellar')).toBe(`Wayfind: ${TITLE}`);
        },
    );

    it('the waypoint button and the chat chip say it the same way', () => {
        const temple = { pinId: 'ex_1', placeId: 'temple' };
        const cellar = { pinId: 'ex_1', placeId: 'cellar' };
        expect(wayfindWords(HELD_PIN_NAME, temple, next)).toBe('Wayfinding');
        expect(wayfindWords(HELD_PIN_NAME, cellar, next)).toBe(`Wayfind: ${TITLE}`);
        const held = () => HELD_PIN_NAME;
        expect(chipLabel(trail, held, () => next, 'temple')).toBe('Wayfinding');
        expect(chipLabel(trail, held, () => next, 'cellar')).toBe(`Wayfind: ${TITLE}`);
    });

    it('the toasts say it the same way', () => {
        expect(routeToast('to', HELD_PIN_NAME, { pinId: 'ex_1', placeId: 'temple' }, next)).toBe(
            'Wayfinding',
        );
        expect(
            routeToast('sentTo', HELD_PIN_NAME, { pinId: 'ex_1', placeId: 'temple' }, next),
        ).toBe('Waypoint sent to Map');
        expect(routeToast('to', HELD_PIN_NAME, { pinId: 'ex_1', placeId: 'cellar' }, next)).toBe(
            `Wayfind: ${TITLE}`,
        );
    });

    it('a step with no place of its own names the pin in whatever place the route is in', () => {
        const anywhere: NextNaming = { pinId: 'ex_1', title: TITLE };
        expect(routeBanner(trail, nameAt('left'), anywhere, 'temple')).toBe(`Wayfind: ${TITLE}`);
    });

    function routes(mapShown: boolean, nextHere: NextNaming = next) {
        const toasts: string[] = [];
        const way = wayfinding({
            gameState: here,
            positionRef: { current: null },
            locMap: map,
            customPinsForLocation: [],
            pinName: nameAt('left'),
            landmarkName: lm => pinNameWhenLoaded(lm, here, ctxAt('left')),
            next: nextHere,
            send: () => undefined,
            showSpotlight: () => undefined,
            broadcastTrail: () => undefined,
            mapShown,
            activePanel: 'chat',
            setActivePanel: () => undefined,
            connectedClients: 2,
            flashToast: m => toasts.push(m),
            closeNudgeCard: () => undefined,
        });
        const action: WaypointAction = {
            kind: 'waypoint',
            id: 'wp-ex_1',
            label: 'Set waypoint',
            targetName: HELD_PIN_NAME,
            landmarkId: 'ex_1',
            world: ex1.world,
            layerId: 'f1',
        };
        return { toasts, way, action };
    }

    it('wayfinding: a route in the player\'s place is "Wayfinding", in Next\'s place the title', () => {
        const r = routes(true);
        r.way.plotRouteToLandmark(ex1);
        r.way.setWaypointFromAction(r.action, true);
        r.way.setWaypointFromAction(r.action, true, 'cellar');
        expect(r.toasts).toEqual(['Wayfinding', 'Wayfinding', `Wayfind: ${TITLE}`]);
        const off = routes(false);
        off.way.setWaypointFromAction(off.action);
        off.way.setWaypointFromAction(off.action, false, 'cellar');
        expect(off.toasts).toEqual(['Waypoint sent to Map', `Wayfind: ${TITLE}`]);
    });

    it("wayfinding: Next in the player's own place says the title for a route there", () => {
        const r = routes(true, { ...next, placeId: 'temple' });
        r.way.plotRouteToLandmark(ex1);
        r.way.setWaypointFromAction(r.action, true);
        expect(r.toasts).toEqual([`Wayfind: ${TITLE}`, `Wayfind: ${TITLE}`]);
    });
});
