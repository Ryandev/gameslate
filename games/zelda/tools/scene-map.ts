import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { num } from '../../shared/tools/py.js';
import type { PyFloat, PyNum } from '../../shared/tools/py.js';
import { computeAffine, inBounds, VIEW_H, VIEW_W } from './affine.js';
import type { Affine } from './affine.js';
import { calibrationLandmarks, pickCalibrationTriple } from './calibration.js';
import type { Bank, Loop, SceneActors, SceneGeom } from './inputs.js';
import { planLayers, roomEntries, roomsByHeight } from './layers.js';
import type { LayerPlan, RoomEntry } from './layers.js';
import { extractRoomPins } from './room-pins.js';
import { at } from './seq.js';
import { renderLayerSvg } from './svg.js';

export interface MapLayer {
    id: string;
    name: string;
    priority: number;
    rooms: number[];
    yRange: [number, number];
    svg: string;
    affine: PyFloat[];
    headingOffsetDeg: number;
    headingSign: number;
    /** Builder landmarks, plus any carried over verbatim from the previous manifest. */
    landmarks: object[];
}

export interface SceneMap {
    viewBox: [number, number];
    hysteresisMs: number;
    layers: MapLayer[];
}

export interface SceneMapInput {
    gameSlug: string;
    bank: Bank;
    locId: string;
    sceneKey: string;
    scene: SceneGeom;
    sceneActors: SceneActors | undefined;
    mapsDir: string;
}

const HYSTERESIS_MS = 500;
const HEADING_OFFSET_DEG = 180;
const HEADING_SIGN = -1;

interface SceneContext extends SceneMapInput {
    rooms: RoomEntry[];
    sceneAffine: Affine;
    refY: PyNum;
}

const layerTitle = (locId: string, name: string): string =>
    `${locId.replaceAll('_', ' ').toUpperCase()} // ${name.toUpperCase()}`;

function writeLayerSvg(ctx: SceneContext, plan: LayerPlan, affine: Affine): void {
    const byId = new Map(ctx.rooms);
    const loopsOf = (ids: readonly number[]): Loop[] => ids.flatMap(r => byId.get(r)?.loops ?? []);
    const inLayer = new Set(plan.rooms);
    const ghostIds = plan.ownAffine
        ? []
        : [...byId.keys()].filter(r => !inLayer.has(r)).sort((a, b) => a - b);
    const svg = renderLayerSvg({
        affine,
        title: layerTitle(ctx.locId, plan.name),
        waterLoops: plan.ownAffine ? [] : ctx.scene.water_loops,
        ghostLoops: loopsOf(ghostIds),
        roomLoops: loopsOf(plan.rooms),
    });
    writeFileSync(join(ctx.mapsDir, plan.svg), svg);
}

function buildLayer(ctx: SceneContext, plan: LayerPlan, priority: number): MapLayer {
    const affine = plan.ownAffine ?? ctx.sceneAffine;
    writeLayerSvg(ctx, plan, affine);
    const triple = pickCalibrationTriple({
        affine,
        layerRooms: plan.rooms,
        rooms: ctx.rooms,
        refY: ctx.refY,
    });
    const pins = extractRoomPins({
        bank: ctx.bank,
        sceneKey: ctx.sceneKey,
        sceneActors: ctx.sceneActors,
        rooms: plan.rooms,
        inBounds: (wx, wz, margin) => inBounds(affine, wx, wz, margin),
    });
    return {
        id: plan.slug,
        name: plan.name,
        priority,
        rooms: plan.rooms,
        yRange: plan.yRange,
        svg: `games/${ctx.gameSlug}/maps/${plan.svg}`,
        affine: affine.matrix,
        headingOffsetDeg: HEADING_OFFSET_DEG,
        headingSign: HEADING_SIGN,
        landmarks: [...calibrationLandmarks(triple), ...pins],
    };
}

/** Writes the scene's layer SVGs into mapsDir and returns its manifest `map` block. */
export function buildSceneMap(input: SceneMapInput): SceneMap {
    const [xMin, xMax, zMin, zMax] = input.scene.bounds;
    const rooms = roomEntries(input.scene);
    const lowest = roomsByHeight(rooms);
    const ctx: SceneContext = {
        ...input,
        rooms,
        sceneAffine: computeAffine({
            xMin: num(xMin),
            xMax: num(xMax),
            zMin: num(zMin),
            zMax: num(zMax),
        }),
        refY: lowest.length ? at(lowest, 0)[1].med_y : 0,
    };
    return {
        viewBox: [VIEW_W, VIEW_H],
        hysteresisMs: HYSTERESIS_MS,
        layers: planLayers(input.locId, input.scene).map((plan, i) => buildLayer(ctx, plan, i + 1)),
    };
}
