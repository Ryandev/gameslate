import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameManifest, MapTrail, SpoilerLevel } from '@mabelguide/sdk';
import { resolveTrailFromReplyOrQuery } from './ai/reply-actions.js';
import { MapPanel } from './map/MapPanel.js';
import { routeBanner, type NextNaming } from './map/route-words.js';
import { wayfinding } from './map/wayfinding.js';
import type { WaypointAction } from './settings/appConfig.js';
import {
    HELD_PIN_NAME,
    pinNameOnMap,
    pinNameOnMapWhenLoaded,
    pinNameWhenLoaded,
    type PinSpoilerContext,
} from './spoilers/pinSpoilers.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/* SPOILERS-66 to 70 (#745): a route to Next's own pin says the step's title where the pin is held
 * back; any other held pin is "Wayfinding" alone; a tapped held pin's reply button names nothing. */

const NAME = 'Ten Piedad';
const TITLE = 'Open the sealed door';
const here = state({ position: null, locationId: 'temple', flags: { seen: false } });
const boss = pin('boss_door', { label: NAME, world: [40, 0, 40], revealWhen: { flag: 'seen' } });
const lair = pin('lair', { label: 'Hidden Lair', world: [9, 0, 9], revealWhen: { flag: 'seen' } });
const map = oneLayerMap([boss, lair]);
const next: NextNaming = { pinId: 'boss_door', title: TITLE, placeId: 'temple' };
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
const wayfindTo = (id: string, world: [number, number, number]): MapTrail => ({
    label: 'Wayfind',
    waypoints: [{ landmarkId: id, world, layerId: 'f1', placeId: 'temple' }],
});

describe('SPOILERS-66, 67: the banner a route reads', () => {
    it.each(HELD)(
        '%s: Next\'s pin says the step\'s title, any other held pin "Wayfinding"',
        level => {
            const toBoss = routeBanner(wayfindTo('boss_door', boss.world), nameAt(level), next);
            expect(toBoss).toBe(`Wayfind: ${TITLE}`);
            const toLair = routeBanner(wayfindTo('lair', lair.world), nameAt(level), next);
            expect(toLair).toBe('Wayfinding');
            expect(routeBanner(wayfindTo('boss_door', boss.world), nameAt(level), null)).toBe(
                'Wayfinding',
            );
        },
    );
    it('Everything: the pins are named, Next or not', () => {
        const toBoss = routeBanner(wayfindTo('boss_door', boss.world), nameAt('all'), next);
        expect(toBoss).toBe(`Wayfind: ${NAME}`);
        expect(routeBanner(wayfindTo('lair', lair.world), nameAt('all'), next)).toBe(
            'Wayfind: Hidden Lair',
        );
    });
});

describe('SPOILERS-66, 67: every toast', () => {
    function routesFrom(level: SpoilerLevel, mapShown: boolean) {
        const trails: MapTrail[] = [];
        const toasts: string[] = [];
        const way = wayfinding({
            gameState: here,
            positionRef: { current: null },
            locMap: map,
            customPinsForLocation: [],
            pinName: nameAt(level),
            landmarkName: lm => pinNameWhenLoaded(lm, here, ctxAt(level)),
            next,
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
        const action = (lm: typeof boss): WaypointAction => ({
            kind: 'waypoint',
            id: `wp-${lm.id}`,
            label: `Set waypoint to ${lm.label}`,
            targetName: lm.label,
            landmarkId: lm.id,
            world: lm.world,
            layerId: 'f1',
        });
        return { trails, toasts, way, action };
    }

    it.each(HELD)('%s: Next\'s pin toasts the title, never "?" or the name', level => {
        for (const mapShown of [true, false]) {
            const r = routesFrom(level, mapShown);
            r.way.setWaypointFromAction(r.action(boss), mapShown);
            r.way.plotRouteToLandmark(boss);
            const said = r.toasts.join('|');
            expect(said).toContain(`Wayfind: ${TITLE}`);
            expect(said).not.toContain(NAME);
            expect(said).not.toContain('?');
            /* nothing new goes on the wire */
            expect(JSON.stringify(r.trails)).not.toContain(TITLE);
        }
    });

    it.each(HELD)('%s: another held pin toasts "Wayfinding" alone', level => {
        const r = routesFrom(level, true);
        r.way.setWaypointFromAction(r.action(lair), true);
        r.way.plotRouteToLandmark(lair);
        expect(r.toasts[0]).toBe('Wayfinding');
        const off = routesFrom(level, false);
        off.way.setWaypointFromAction(off.action(lair));
        expect(off.toasts).toEqual(['Waypoint sent to Map']);
        for (const t of [...r.toasts, ...off.toasts]) {
            expect(t).not.toContain('?');
            expect(t).not.toContain(TITLE);
        }
    });

    it('Everything: the name', () => {
        const r = routesFrom('all', true);
        r.way.setWaypointFromAction(r.action(boss), true);
        expect(r.toasts).toEqual([`Wayfinding to ${NAME}`]);
    });
});

describe('SPOILERS-66, 67, 68: the Map', () => {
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
    const mapAt = (level: SpoilerLevel, to: typeof boss, title: string = TITLE) =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: map,
                        nextPinId: 'boss_door',
                        nextStepTitle: title,
                        nextPlaceId: 'temple',
                        activeTrail: { seq: 1, trail: wayfindTo(to.id, to.world) },
                    })}
                />,
                scopeAt(level, { state: here }),
            ),
        );

    it.each(HELD)('%s: the banner says the title, the pin stays "?" with "Next"', level => {
        const m = mapAt(level, boss);
        expect(m.container.textContent).toContain(`Wayfind: ${TITLE}`);
        expect(m.container.textContent).not.toContain(NAME);
        expect(m.container.textContent).not.toContain('Wayfind: ?');
        expect(m.container.textContent).toContain('Next');
        expect(m.container.textContent).not.toContain('Next:');
    });

    it.each(HELD)('%s: another held pin reads "Wayfinding", no colon', level => {
        const text = mapAt(level, lair).container.querySelector('.wayfind-title-txt')?.textContent;
        expect(text).toBe('Wayfinding');
    });

    it('SPOILERS-68: a long title is in the banner whole, with its close button there', () => {
        const long = 'Take the lift down to the lower catacombs and speak to the old keeper twice';
        const m = mapAt('left', boss, long);
        expect(m.container.querySelector('.wayfind-title-txt')?.textContent).toBe(
            `Wayfind: ${long}`,
        );
        expect(m.container.querySelector('.trail-tag [aria-label="Clear route"]')).not.toBeNull();
    });
});

describe('SPOILERS-69: the button for a tapped held pin', () => {
    const manifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: [],
        locations: { temple: { name: 'Temple', map } },
        items: {},
    };
    const reply = (level: SpoilerLevel) =>
        resolveTrailFromReplyOrQuery({
            replyText: 'Head there.',
            userQuery: 'where?',
            manifest,
            state: here,
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt(level, { state: here }),
            focusedLandmark: boss,
        });
    it.each(HELD)('%s: "Set waypoint", "?", still a route to the pin', level => {
        const r = reply(level);
        const wp = r.actions.find(a => a.kind === 'waypoint');
        expect(wp?.kind === 'waypoint' ? wp.label : '').toBe('Set waypoint');
        expect(wp?.kind === 'waypoint' ? wp.targetName : '').toBe(HELD_PIN_NAME);
        expect(wp?.kind === 'waypoint' ? wp.landmarkId : '').toBe('boss_door');
        expect(JSON.stringify(r)).not.toContain(NAME);
    });
    it('Everything: the name', () => {
        const wp = reply('all').actions.find(a => a.kind === 'waypoint');
        expect(wp?.kind === 'waypoint' ? wp.label : '').toBe(`Set waypoint to ${NAME}`);
    });
});

describe('SPOILERS-70: the names a screen builds from its real state', () => {
    const base = {
        scope: scopeAt('left', { state: here }),
        pinRules: [],
        manualDoneForGame: undefined,
        pinCategories: undefined,
    };
    it('no game loaded: nothing is named', () => {
        expect(pinNameWhenLoaded(boss, null, base)).toBe(HELD_PIN_NAME);
        expect(pinNameOnMapWhenLoaded('boss_door', map, null, base)).toBeUndefined();
        expect(pinNameOnMapWhenLoaded('boss_door', undefined, here, base)).toBeUndefined();
    });
    it('a game loaded: the level names it', () => {
        expect(pinNameWhenLoaded(boss, here, base)).toBe(HELD_PIN_NAME);
        expect(
            pinNameWhenLoaded(boss, here, { ...base, scope: scopeAt('all', { state: here }) }),
        ).toBe(NAME);
        expect(pinNameOnMapWhenLoaded('boss_door', map, here, base)).toBe(HELD_PIN_NAME);
    });
});
