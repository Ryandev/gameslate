import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { guardNotNull, type CustomMapPin, type MapLayer, type MapTrail } from '@gameslate/sdk';
import { useVisiblePins } from '../hooks/useVisiblePins.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { noteLayer, spotlightFocus } from './map-focus.js';
import { wayfinding } from './wayfinding.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/* A note keeps the floor id it was saved on; an update that splits or renames floors can drop it. */

const [base] = oneLayerMap([]).layers;
guardNotNull(base, 'no layer');
const floor = (id: string, priority: number): MapLayer => ({ ...base, id, name: id, priority });
const lower = floor('lower', 0);
const upper = floor('upper', 1);
const layers = [lower, upper];
const map = { ...oneLayerMap([]), layers };

const note = (id: string, layerId: string): CustomMapPin => ({
    id,
    locationId: 'temple',
    layerId,
    u: 0,
    v: 0,
    world: [5, 40, 5],
    label: id,
    createdAt: 1,
});
/* the walk graphs: the ground at that spot is the upper floor's */
const nav = (layer: string | null) => ({ layerAt: () => layer });

describe('noteLayer', () => {
    it('MAP-250: a note whose floor is gone is on the floor whose ground is nearest its height', () => {
        expect(noteLayer(note('n', 'gone'), layers, nav('upper'))).toBe(upper);
    });

    it('MAP-250: a note whose floor still exists stays on it, whatever its height', () => {
        expect(noteLayer(note('n', 'lower'), layers, nav('upper'))).toBe(lower);
    });

    it('MAP-251: with no floor fitting it goes on the first floor, not nowhere', () => {
        expect(noteLayer(note('n', 'gone'), layers, nav(null))).toBe(lower);
        expect(noteLayer(note('n', 'gone'), [upper, lower], null)).toBe(upper);
    });

    it('MAP-253: the note is not rewritten', () => {
        const saved = Object.freeze(note('n', 'gone'));
        const before = structuredClone(saved);
        noteLayer(saved, layers, nav('upper'));
        expect(saved).toEqual(before);
    });
});

describe('MAP-252: the Map, going to a note and wayfinding place a note by the same rule', () => {
    const saved = [note('n', 'gone')];

    it('the Map draws the note on the floor at its height, and only there', () => {
        const drawnOn = (shown: MapLayer) => {
            const seen: { notes: readonly CustomMapPin[] }[] = [];
            const Probe = () => {
                const pins = useVisiblePins(
                    mapPanelProps({ mapConfig: map, customPinsForLocation: saved }),
                    shown,
                    {
                        view3d: {
                            layer: shown,
                            vbW: 100,
                            vbH: 100,
                            angles: { yawDeg: 0, pitchDeg: 90 },
                            pivotY: 0,
                        },
                        roomPolygons: [],
                        isTiltedOrRotated: false,
                    },
                    nav('upper') as never,
                );
                seen.push(pins);
                return null;
            };
            const root = createRoot(document.createElement('div'));
            act(() => root.render(<Probe />));
            act(() => root.unmount());
            return seen.at(-1)?.notes.map(n => n.id);
        };
        expect(drawnOn(upper)).toEqual(['n']);
        expect(drawnOn(lower)).toEqual([]);
    });

    it('going to the note centres on that floor', () => {
        const focus = spotlightFocus({ landmarkId: 'n' }, lower, layers, {
            pins: saved,
            nav: nav('upper'),
        });
        expect(focus?.layer).toBe(upper);
        expect(focus?.world).toEqual([5, 40, 5]);
    });

    it('wayfinding to the note names a floor that exists (the first, as this screen has no walk graphs)', () => {
        const trails: (MapTrail | null)[] = [];
        const way = wayfinding({
            gameState: null,
            positionRef: { current: null },
            locMap: map,
            customPinsForLocation: saved,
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
        way.plotRouteToLandmark({ id: 'n', label: 'n', world: [5, 40, 5], kind: 'note' });
        expect(trails.at(-1)?.waypoints.at(-1)?.layerId).toBe('lower');
    });
});
