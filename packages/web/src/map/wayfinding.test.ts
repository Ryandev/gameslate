import type { MapTrail } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { PanelId, WaypointAction } from '../settings/appConfig.js';
import { trailThrough, wayfinding } from './wayfinding.js';

describe('trailThrough', () => {
    it('starts at the player and visits the pins in the given order, each on its floor', () => {
        const pins = [
            { id: 'a', label: 'Secret', world: [1, 0, 1] as [number, number, number] },
            { id: 'b', label: 'Secret', world: [2, 0, 2] as [number, number, number] },
        ];
        const map = {
            viewBox: [10, 10],
            hysteresisMs: 0,
            layers: [
                { id: 'f1', landmarks: [pins[0]] },
                { id: 'f2', landmarks: [pins[1]] },
            ],
        } as never;
        const trail = trailThrough(pins, 'All Secrets', { x: 0, y: 0, z: 0, headingDeg: 0 }, map);
        expect(trail.label).toBe('All Secrets');
        expect(trail.waypoints.map(w => [w.label, w.landmarkId, w.layerId])).toEqual([
            ['Start', undefined, undefined],
            [undefined, 'a', 'f1'],
            [undefined, 'b', 'f2'],
        ]);
    });
});

describe('wayfinding on a screen without the map', () => {
    const run = (mapShown: boolean) => {
        const switched: PanelId[] = [];
        const toasts: string[] = [];
        const way = wayfinding({
            gameState: null,
            positionRef: { current: null },
            locMap: undefined,
            customPinsForLocation: [],
            pinName: () => undefined,
            landmarkName: lm => lm.label,
            next: null,
            send: () => undefined,
            showSpotlight: () => undefined,
            broadcastTrail: () => undefined,
            mapShown,
            activePanel: 'chat',
            setActivePanel: p => switched.push(p),
            connectedClients: 1,
            flashToast: m => toasts.push(m),
            closeNudgeCard: () => undefined,
        });
        const action = { kind: 'waypoint', targetName: 'Door', world: [0, 0, 0] } as WaypointAction;
        way.setWaypointFromAction(action);
        return { switched, toasts };
    };

    it('switches to the map only when this screen shows one', () => {
        expect(run(true)).toEqual({ switched: ['map'], toasts: ['Wayfinding to Door'] });
        expect(run(false)).toEqual({ switched: [], toasts: ['Waypoint sent to Map: Door'] });
    });
});

describe('ITEMS-111: a route goes to the floor of the pin it was given', () => {
    const near = { id: 'ring', label: 'Ring', world: [1, 0, 0] as [number, number, number] };
    const far = { id: 'ring', label: 'Ring', world: [2, 0, 0] as [number, number, number] };
    const map = {
        viewBox: [10, 10],
        hysteresisMs: 0,
        layers: [
            { id: 'f1', landmarks: [near] },
            { id: 'f2', landmarks: [far] },
        ],
    } as never;

    it('the second pin of one id routes to its own floor', () => {
        const trails: (MapTrail | null)[] = [];
        const way = wayfinding({
            gameState: { locationId: 'keep', position: null } as never,
            positionRef: { current: null },
            locMap: map,
            customPinsForLocation: [],
            pinName: () => 'Ring',
            landmarkName: lm => lm.label,
            next: null,
            send: () => undefined,
            showSpotlight: () => undefined,
            broadcastTrail: trail => trails.push(trail),
            mapShown: true,
            activePanel: 'map',
            setActivePanel: () => undefined,
            connectedClients: 1,
            flashToast: () => undefined,
            closeNudgeCard: () => undefined,
        });
        way.plotRouteToLandmark(far);
        expect(trails.at(-1)?.waypoints.map(waypoint => waypoint.layerId)).toEqual(['f2']);
    });
});

describe('MAP-624: a route starts from the player as a world point', () => {
    type Way = ReturnType<typeof wayfinding>;
    const lm = { id: 'door', label: 'Door', world: [1055, 0, 0] as [number, number, number] };
    const layer = { id: 'f1', rooms: [7, 8], landmarks: [lm], roomShift: { '7': [1000, 0] } };
    const map = { viewBox: [10, 10], hysteresisMs: 0, layers: [layer] } as never;
    const at = (roomId: number) => ({ x: 5, y: 2, z: 3, headingDeg: 0, roomId });
    const action = {
        kind: 'waypoint',
        targetName: 'Door',
        landmarkId: 'door',
        world: lm.world,
    } as WaypointAction;
    const routes: [string, (w: Way) => void][] = [
        ['the Map "Route here"', w => w.plotRouteToLandmark(lm)],
        ['a wayfind chip', w => w.setWaypointFromAction(action)],
        ['a route through several pins', w => w.plotRouteThrough([lm], 'All doors')],
    ];
    const starts = (roomId: number, run: (way: Way) => void) => {
        const trails: (MapTrail | null)[] = [];
        const way = wayfinding({
            gameState: { locationId: 'temple', position: at(roomId) } as never,
            positionRef: { current: at(roomId) },
            locMap: map,
            customPinsForLocation: [],
            pinName: () => 'Door',
            landmarkName: l => l.label,
            next: null,
            send: () => undefined,
            showSpotlight: () => undefined,
            broadcastTrail: t => trails.push(t),
            mapShown: true,
            activePanel: 'map',
            setActivePanel: () => undefined,
            connectedClients: 1,
            flashToast: () => undefined,
            closeNudgeCard: () => undefined,
        });
        run(way);
        return trails
            .at(-1)
            ?.waypoints.filter(w => w.label === 'Start')
            .map(w => w.world);
    };

    it.each(routes)('%s starts at the shifted spot', (_name, run) => {
        expect(starts(7, run)).toEqual([[1005, 2, 3]]);
    });

    it.each(routes)('%s has no start from a room the table lacks', (_name, run) => {
        expect(starts(8, run)).toEqual([]);
    });
});
