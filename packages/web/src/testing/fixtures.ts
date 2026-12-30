import { guardNotNull } from '@mabelguide/sdk';
import type {
    GameState,
    HintGraph,
    HintNode,
    LocationMapConfig,
    MapLandmark,
    PackData,
    Position3D,
} from '@mabelguide/sdk';

/* Small builders for web unit tests: a state, pins, a pack and a one-layer map. */

export function pos(x: number, y: number, z: number, roomId?: number): Position3D {
    return { x, y, z, headingDeg: 0, ...(roomId !== undefined ? { roomId } : {}) };
}

export function state(over: Partial<GameState> = {}): GameState {
    return {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'temple',
        position: pos(0, 0, 0),
        inventory: [],
        objectives: {},
        flags: {},
        ...over,
    };
}

export function pin(id: string, over: Partial<MapLandmark> = {}): MapLandmark {
    return { id, label: id.replace(/_/g, ' '), world: [1, 2, 3], ...over };
}

/* A layer needs three calibration pins; tests add their own after them. */
const CALIBRATION = ['c1', 'c2', 'c3'].map(id => pin(id, { kind: 'calibration' }));

export function oneLayerMap(landmarks: MapLandmark[], layerId = 'f1'): LocationMapConfig {
    return {
        viewBox: [100, 100],
        hysteresisMs: 500,
        layers: [
            {
                id: layerId,
                name: layerId,
                priority: 0,
                rooms: [],
                svg: 'x.svg',
                affine: [1, 0, 0, 1, 0, 0],
                headingOffsetDeg: 0,
                headingSign: 1,
                landmarks: [...CALIBRATION, ...landmarks],
            },
        ],
    };
}

/** A one-layer map whose cells the level hides until the flag of the same name is set (MAP-99). */
export function cellMap(landmarks: MapLandmark[], cells: string[]): LocationMapConfig {
    const map = oneLayerMap(landmarks);
    const [layer] = map.layers;
    guardNotNull(layer, 'no layer');
    const exploredWhen = Object.fromEntries(cells.map(c => [c, { flag: c }]));
    return { ...map, layers: [{ ...layer, exploredWhen }] };
}

/** A hint for `temple` that always matches, with its tier texts. */
export function hint(id: string, tier1: string, tier2 = `${tier1} (clearer)`): HintNode {
    return {
        id,
        locationIds: ['temple'],
        requires: {},
        excludes: {},
        reveals: [],
        isPlotSpoiler: false,
        tiers: { '1': tier1, '2': tier2 },
    };
}

export function hintGraph(...hints: HintNode[]): HintGraph {
    return { schemaVersion: 1, gameId: 'test', hints };
}

/** An empty pack; tests fill in the catalogue they need. */
export function packData(catalogue: Partial<PackData['catalogue']> = {}): PackData {
    return {
        id: 'game',
        title: 'Game',
        world: { unitsPerMeter: 1 },
        catalogue: {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
            ...catalogue,
        },
    };
}
