import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import {
    guardNotNull,
    type CustomMapPin,
    type GameManifest,
    type GameState,
    type MapLayer,
    type MapTrail,
} from '@mabelguide/sdk';
import { useVisiblePins } from '../hooks/useVisiblePins.js';
import { draftOnFloor, noteDraftToPin, type NoteDraft } from '../notes/note-draft.js';
import { section } from '../testing/promptState.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { noteLayer, spotlightFocus } from './map-focus.js';
import { wayfinding } from './wayfinding.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/* A note keeps the floor id it was saved on; an update that splits or renames floors can drop it. */

const [base] = oneLayerMap([]).layers;
guardNotNull(base, 'no layer');
const floor = (id: string, priority: number, yRange: [number, number]): MapLayer => ({
    ...base,
    id,
    name: `Floor ${id}`,
    priority,
    yRange,
});
/* two storeys: the lower is the map's default (priority 0) */
const lower = floor('lower', 0, [0, 10]);
const upper = floor('upper', 1, [30, 50]);
const layers = [lower, upper];
const map = { ...oneLayerMap([]), layers };

const note = (id: string, layerId: string, y: number): CustomMapPin => ({
    id,
    locationId: 'town',
    layerId,
    u: 0,
    v: 0,
    world: [5, y, 5],
    label: id,
    createdAt: 1,
});

/* every place that puts a note on a floor, for one note */
function floorsOf(saved: CustomMapPin) {
    const drawnOn = (shown: MapLayer) => {
        const seen: { notes: readonly CustomMapPin[] }[] = [];
        const Probe = () => {
            const view3d = {
                layer: shown,
                vbW: 100,
                vbH: 100,
                angles: { yawDeg: 0, pitchDeg: 90 },
                pivotY: 0,
            };
            seen.push(
                useVisiblePins(
                    mapPanelProps({ mapConfig: map, customPinsForLocation: [saved] }),
                    shown,
                    { view3d, roomPolygons: [], isTiltedOrRotated: false },
                ),
            );
            return null;
        };
        const root = createRoot(document.createElement('div'));
        act(() => root.render(<Probe />));
        act(() => root.unmount());
        return seen.at(-1)?.notes.length === 1;
    };
    const trails: (MapTrail | null)[] = [];
    wayfinding({
        gameState: null,
        positionRef: { current: null },
        locMap: map,
        customPinsForLocation: [saved],
        pinName: () => undefined,
        landmarkName: lm => lm.label,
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
    }).plotRouteToLandmark({ id: saved.id, label: saved.id, world: saved.world, kind: 'note' });
    const gameManifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: ['location'],
        locations: { town: { name: 'Town', map } },
        items: {},
    };
    const state: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'town',
        position: null,
        inventory: [],
        objectives: {},
        flags: {},
        counters: {},
    };
    const prompt = buildSpoilerSafeSystemPrompt({
        manifest: gameManifest,
        hintGraph: null,
        state,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
        customPinsForGame: [saved],
    });
    const named = (
        JSON.parse(section(prompt, 'MAP_LANDMARKS')) as { id: string; floor: string }[]
    ).find(l => l.id === saved.id)?.floor;
    return {
        map: layers.filter(drawnOn).map(l => l.id),
        goingTo: spotlightFocus({ landmarkId: saved.id }, lower, layers, { customPins: [saved] })
            ?.layer.id,
        route: trails.at(-1)?.waypoints.at(-1)?.layerId,
        prompt: named,
    };
}

describe('MAP-250, MAP-251, MAP-252: every place puts a note on the same floor', () => {
    it.each([
        ['MAP-250 a note on a gone floor, at the upper storey height', 'gone', 40, 'upper'],
        ['MAP-250 a note on a gone floor, at the lower storey height', 'gone', 5, 'lower'],
        [
            'MAP-250 a note whose floor exists stays on it, whatever its height',
            'lower',
            40,
            'lower',
        ],
        ['MAP-251 a gone floor that no height holds: the lowest priority', 'gone', 99, 'lower'],
    ])('%s', (_name, layerId, y, expected) => {
        const f = floorsOf(note('n', layerId, y));
        expect(f).toEqual({
            map: [expected],
            goingTo: expected,
            route: expected,
            prompt: `Floor ${expected}`,
        });
    });
});

describe('noteLayer', () => {
    it('MAP-253: the note is not rewritten', () => {
        const saved = Object.freeze(note('n', 'gone', 40));
        const before = structuredClone(saved);
        expect(noteLayer(saved, layers)).toBe(upper);
        expect(saved).toEqual(before);
    });

    it('wayfinding to a note with no floors on the map sends no floor, and does not throw', () => {
        const trails: (MapTrail | null)[] = [];
        wayfinding({
            gameState: null,
            positionRef: { current: null },
            locMap: { ...map, layers: [] },
            customPinsForLocation: [note('n', 'gone', 40)],
            pinName: () => undefined,
            landmarkName: lm => lm.label,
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
        }).plotRouteToLandmark({ id: 'n', label: 'n', world: [5, 40, 5], kind: 'note' });
        expect(trails.at(-1)?.waypoints.at(-1)?.layerId).toBeUndefined();
    });
});

describe('MAP-254: the preview of a note being edited', () => {
    const draft: NoteDraft = {
        id: 'n',
        layerId: 'gone',
        u: 0,
        v: 0,
        world: [5, 40, 5],
        label: 'n',
        note: '',
        createdAt: 1,
        isEdit: true,
    };

    it('is on the floor the note is placed on, and on no other', () => {
        expect(draftOnFloor(draft, layers, 'upper')).toBe(draft);
        expect(draftOnFloor(draft, layers, 'lower')).toBeNull();
        expect(draftOnFloor(null, layers, 'upper')).toBeNull();
    });

    it('saving keeps the floor id the note has', () => {
        expect(noteDraftToPin(draft, 'town')?.layerId).toBe('gone');
    });
});
