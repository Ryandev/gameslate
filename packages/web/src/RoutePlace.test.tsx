import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameManifest, MapTrail, SpoilerLevel } from '@mabelguide/sdk';
import { resolveTrailFromReplyOrQuery } from './ai/reply-actions.js';
import { chipLabel, routeBanner, routeToast, wayfindWords } from './map/route-words.js';
import type { NextNaming } from './map/route-words.js';
import { routesIn } from './map/MapSlot.js';
import { wayfinding } from './map/wayfinding.js';
import type { WaypointAction } from './settings/appConfig.js';
import {
    HELD_PIN_NAME,
    pinNameOnMap,
    pinNameWhenLoaded,
    type PinSpoilerContext,
} from './spoilers/pinSpoilers.js';
import { MapPanel } from './map/MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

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
/* a route to `ex_1`, made in the place `placeId` */
const trailIn = (placeId?: string): MapTrail => ({
    label: 'Wayfind',
    waypoints: [
        { landmarkId: 'ex_1', world: ex1.world, layerId: 'f1', ...(placeId ? { placeId } : {}) },
    ],
});
const trail = trailIn();

describe('SPOILERS-75: the words of a route to a pin of the same id in another place', () => {
    it.each(LEVELS)(
        '%s: the banner says "Wayfinding" for the temple, the title for the cellar',
        level => {
            expect(routeBanner(trailIn('temple'), nameAt(level), next)).toBe('Wayfinding');
            expect(routeBanner(trailIn('cellar'), nameAt(level), next)).toBe(`Wayfind: ${TITLE}`);
            /* a route from a sender that says no place is not known to be Next's */
            expect(routeBanner(trailIn(), nameAt(level), next)).toBe('Wayfinding');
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

    function routes(mapShown: boolean, nextHere: NextNaming = next) {
        const toasts: string[] = [];
        const trails: MapTrail[] = [];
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
            broadcastTrail: t => {
                if (t) trails.push(t);
            },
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
        return { toasts, trails, way, action };
    }

    it('wayfinding: a route in the player\'s place is "Wayfinding", in Next\'s place the title', () => {
        const r = routes(true);
        r.way.plotRouteToLandmark(ex1);
        r.way.setWaypointFromAction(r.action, true);
        r.way.setWaypointFromAction(r.action, true, 'cellar');
        expect(r.toasts).toEqual(['Wayfinding', 'Wayfinding', `Wayfind: ${TITLE}`]);
        /* the route says the place its pin is in, to every screen */
        expect(r.trails.map(t => t.waypoints.at(-1)?.placeId)).toEqual([
            'temple',
            'temple',
            'cellar',
        ]);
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

describe('SPOILERS-75: the banner of a route made in another place than the one viewed', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    /* the player routed in `madeIn`; the Map shows the cellar, where Next is `ex_1` */
    const bannerOf = (madeIn: string) =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: map,
                        locationId: 'cellar',
                        nextPinId: 'ex_1',
                        nextStepTitle: TITLE,
                        nextPlaceId: 'cellar',
                        activeTrail: { seq: 1, trail: trailIn(madeIn) },
                    })}
                />,
                scopeAt('left', { state: here }),
            ),
        ).container.querySelector('.wayfind-title-txt')?.textContent;

    it('says "Wayfinding" for the pin of the place the route was made in', () => {
        expect(bannerOf('temple')).toBe('Wayfinding');
    });
    it("says the title for the pin of Next's own place", () => {
        expect(bannerOf('cellar')).toBe(`Wayfind: ${TITLE}`);
    });
});

describe('SPOILERS-75: the routes the Map makes are made in the place it shows', () => {
    it("the pin route and the card's waypoint both carry the viewed place", () => {
        const seen: unknown[] = [];
        const way = {
            plotRouteToLandmark: (...a: unknown[]) => seen.push(['pin', ...a.slice(1)]),
            setWaypointFromAction: (...a: unknown[]) => seen.push(['card', ...a.slice(1)]),
        };
        const routes = routesIn(way, { locationId: 'cellar' });
        routes.onPlotRouteToLandmark(ex1, 'f1');
        routes.onTriggerWayfind({
            kind: 'waypoint',
            id: 'w',
            label: 'x',
            targetName: 'x',
            landmarkId: 'ex_1',
            layerId: 'f1',
            world: ex1.world,
        });
        expect(seen).toEqual([
            /* and the floor the pin was tapped on (ITEMS-105) */
            ['pin', 'cellar', 'f1'],
            ['card', true, 'cellar'],
        ]);
    });
});

describe("SPOILERS-75: an AI reply's route says the place it was made in", () => {
    it("the one-pin route carries the sender's place", () => {
        const manifest: GameManifest = {
            schemaVersion: 1,
            gameId: 'game',
            requiresStateSchema: 2,
            title: 'Game',
            capabilities: [],
            locations: { temple: { name: 'Temple', map } },
            items: {},
        };
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Head there.',
            userQuery: 'where?',
            manifest,
            state: here,
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: here }),
            focusedLandmark: ex1,
        });
        expect(r.trail?.waypoints.at(-1)?.placeId).toBe('temple');
    });
});
