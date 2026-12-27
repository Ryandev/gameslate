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
