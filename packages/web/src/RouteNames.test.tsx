import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameManifest, MapTrail, Position3D, SpoilerLevel } from '@mabelguide/sdk';
import { resolveTrailFromReplyOrQuery } from './ai/reply-actions.js';
import { nudgeTrail, withNudgeWaypoint } from './chat/nudge.js';
import { MapPanel } from './map/MapPanel.js';
import { routeBanner } from './map/route-words.js';
import { wayfinding } from './map/wayfinding.js';
import type { WaypointAction } from './settings/appConfig.js';
import {
    HELD_PIN_NAME,
    pinNameAtLevel,
    pinNameOnMap,
    type PinSpoilerContext,
} from './spoilers/pinSpoilers.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/* SPOILERS-60 to 62 (#745): a route names a pin as the level of the screen showing it does, and
 * what it sends to the other screens names none. The boss below is a "?" below "Everything". */

const NAME = 'Ten Piedad';
const here = state({ position: null, locationId: 'temple', flags: { seen: false } });
const boss = pin('boss_door', { label: NAME, world: [40, 0, 40], revealWhen: { flag: 'seen' } });
const map = oneLayerMap([boss]);
const HELD: SpoilerLevel[] = ['found', 'left'];

const ctxAt = (level: SpoilerLevel): PinSpoilerContext => ({
    scope: scopeAt(level, { state: here }),
    state: here,
    pinRules: [],
    manualDoneForGame: undefined,
    pinCategories: undefined,
});
const nameAt = (level: SpoilerLevel) => (id: string) =>
    pinNameOnMap(id, map.layers, 'temple', ctxAt(level));

/** Every way to a route from one screen at `level`: what it broadcast and what it toasted. */
function routesFrom(level: SpoilerLevel, mapShown: boolean) {
    const trails: MapTrail[] = [];
    const toasts: string[] = [];
    const way = wayfinding({
        gameState: here,
        positionRef: { current: null },
        locMap: map,
        customPinsForLocation: [],
        pinName: nameAt(level),
        landmarkName: lm => pinNameAtLevel(lm, 'temple', ctxAt(level)),
        next: null,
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
        id: 'wp-boss_door',
        label: `Set waypoint to ${NAME}`,
        targetName: NAME,
        landmarkId: 'boss_door',
        world: boss.world,
        layerId: 'f1',
    };
    const nudged = withNudgeWaypoint([], { lm: boss, layerId: 'f1' })[0];
    const ways: Record<string, () => void> = {
        /* the pin's card, Missions' Show on map, Items, Ref: all `routeTo` */
        'a pin card, Missions, Items or Ref': () => way.plotRouteToLandmark(boss),
        "the chat's waypoint button": () => way.setWaypointFromAction(action),
        "the map card's waypoint": () => way.setWaypointFromAction(action, true),
        'a nudge card': () => {
            if (nudged?.kind === 'waypoint') way.setWaypointFromAction(nudged, true);
        },
    };
    return { trails, toasts, ways };
}

describe('SPOILERS-60: one function names a pin at the level the page is on', () => {
    it.each(HELD)('%s: "?"', level => {
        expect(pinNameAtLevel(boss, 'temple', ctxAt(level))).toBe(HELD_PIN_NAME);
    });
    it('Everything: its label', () => {
        expect(pinNameAtLevel(boss, 'temple', ctxAt('all'))).toBe(NAME);
    });
    it('a pin that is on no floor has no name to give', () => {
        expect(nameAt('all')('nowhere')).toBeUndefined();
    });
});

describe.each(HELD)('SPOILERS-61, 62: every way to a route at "%s"', level => {
    const names = Object.keys(routesFrom(level, true).ways);
    it.each(names)('%s: its toast and its message name nothing', way => {
        for (const mapShown of [true, false]) {
            const r = routesFrom(level, mapShown);
            r.ways[way]?.();
            expect(r.trails).toHaveLength(1);
            expect(JSON.stringify(r.trails)).not.toContain(NAME);
            expect(r.trails[0]?.label).toBe('Wayfind');
            expect(r.trails[0]?.waypoints.at(-1)?.landmarkId).toBe('boss_door');
            expect(r.toasts.join('|')).not.toContain(NAME);
            /* a screen without the map says only that it was marked */
            expect(r.toasts.join('|')).not.toContain(HELD_PIN_NAME);
        }
    });

    it('a nudge sends no name', () => {
        expect(JSON.stringify(nudgeTrail({ lm: boss, layerId: 'f1' }))).not.toContain(NAME);
    });

    it("the chat's own route sends no name", () => {
        const m: GameManifest = {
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
            manifest: m,
            state: { ...here, position: { x: 0, y: 0, z: 0, headingDeg: 0 } satisfies Position3D },
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt(level, { state: here }),
            focusedLandmark: boss,
        });
        expect(r.trail).not.toBeNull();
        expect(JSON.stringify(r.trail)).not.toContain(NAME);
    });
});

describe('SPOILERS-61: every way to a route at Everything says the name', () => {
    it.each(Object.keys(routesFrom('all', true).ways))('%s', way => {
        const r = routesFrom('all', true);
        r.ways[way]?.();
        expect(r.toasts.join('|')).toContain(NAME);
        expect(JSON.stringify(r.trails)).not.toContain(NAME);
    });
});

describe('SPOILERS-62: a screen names the route it is sent by its own level', () => {
    const wayfind: MapTrail = {
        label: 'Wayfind',
        waypoints: [{ landmarkId: 'boss_door', world: boss.world, layerId: 'f1' }],
    };
    it('a one-pin route reads as that screen names the pin', () => {
        expect(routeBanner(wayfind, nameAt('left'), null)).toBe('Wayfinding');
        expect(routeBanner(wayfind, nameAt('all'), null)).toBe(`Wayfind: ${NAME}`);
    });
    it('another label over a held-back stop reads "Route", and stands where none is held', () => {
        const other: MapTrail = { ...wayfind, label: `Route to ${NAME}` };
        expect(routeBanner(other, nameAt('left'), null)).toBe('Route');
        expect(routeBanner(other, nameAt('all'), null)).toBe(`Route to ${NAME}`);
    });
});

describe('SPOILERS-60, 61: the Map showing the route', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const mapAt = (level: SpoilerLevel, nextPinId?: string) =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: map,
                        ...(nextPinId ? { nextPinId } : {}),
                        activeTrail: {
                            seq: 1,
                            trail: {
                                label: 'Wayfind',
                                waypoints: [
                                    { landmarkId: 'boss_door', world: boss.world, layerId: 'f1' },
                                ],
                            },
                        },
                    })}
                />,
                scopeAt(level, { state: here }),
            ),
        );

    it.each(HELD)('%s: the banner, the pin and its Next label never say the name', level => {
        const m = mapAt(level, 'boss_door');
        expect(m.container.textContent).not.toContain(NAME);
        /* no step title given here: the held pin is "Wayfinding" alone (SPOILERS-67) */
        expect(m.container.textContent).toContain('Wayfinding');
        expect(m.container.textContent).not.toContain('Wayfind: ?');
        /* the Next label is drawn, as the word alone (SPOILERS-60) */
        expect(m.container.textContent).toContain('Next');
        expect(m.container.textContent).not.toContain('Next:');
    });

    it('Everything: the banner and the pin say it', () => {
        const m = mapAt('all', 'boss_door');
        expect(m.container.textContent).toContain(`Wayfind: ${NAME}`);
        expect(m.container.textContent).toContain(`Next: ${NAME}`);
    });
});
