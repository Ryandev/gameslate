/* One stage's manifest location: objectives with difficulty sets, and its map layers. */
import { num } from '../../shared/tools/py.js';
import type { Background } from './background.js';
import type { Cluster } from './clusters.js';
import { CHICAGO_STREET_LANDMARKS } from './data/manifest-static.js';
import type { Stage } from './data/stages.js';
import { PIN_MARGIN, inViewBox, pickLandmarks, type Landmark, type Vec3 } from './landmarks.js';
import type { Pin } from './pins.js';
import { parseObjectiveHeaders } from './setup-parse.js';

export interface Objective {
    id: string;
    label: string;
    minDifficulty: string;
    difficulties: string[];
}

const DIFFICULTY_BITS: Array<[string, string]> = [
    ['DIFFBIT_A', 'agent'],
    ['DIFFBIT_SA', 'special_agent'],
    ['DIFFBIT_PA', 'perfect_agent'],
    ['DIFFBIT_PD', 'perfect_dark'],
];

/** Objectives with their official text; `langBank` returns a lang bank's id → text. */
export function parseObjectives(
    text: string,
    langBank: (bank: string) => Map<string, string>,
): Objective[] {
    return parseObjectiveHeaders(text).map(({ index, langId, bank, diffBits }) => {
        const difficulties = DIFFICULTY_BITS.filter(([bit]) => diffBits.includes(bit)).map(
            ([, d]) => d,
        );
        return {
            id: `obj_${index}`,
            label: langBank(bank).get(langId) ?? langId,
            minDifficulty: difficulties[0] ?? 'agent',
            difficulties,
        };
    });
}

const inRange = (y: number, [lo, hi]: [number, number]): boolean => lo <= y && y <= hi;

function pinToLandmark(pin: Pin): Landmark {
    const { id, label, world, kind, requiresObjective, spoilerFree } = pin;
    return requiresObjective === undefined
        ? { id, label, world, kind, spoilerFree }
        : { id, label, world, kind, requiresObjective, spoilerFree };
}

/* A pin on a known room belongs to that room's layer, else (or if the room is on another
 * layer of a multi-layer map) to the layer whose height range holds it. */
function isPinOnLayer(pin: Pin, cluster: Cluster, layerCount: number): boolean {
    const y = num(pin.world[1]);
    const yFits = inRange(y, cluster.yRange);
    if (pin.room === null) return yFits || layerCount === 1;
    return cluster.rooms.includes(pin.room) || (layerCount > 1 && yFits);
}

interface StageMap {
    bgi: Background;
    spawn: Vec3 | undefined;
    pins: Pin[];
}

function layerLandmarks(stage: Stage, cluster: Cluster, m: StageMap): Landmark[] {
    if (stage.locId === 'chicago' && cluster.slug === 'chicago-streets')
        return [...CHICAGO_STREET_LANDMARKS];
    const layerCount = m.bgi.clusters.length;
    const spawnOnLayer =
        m.spawn !== undefined && (inRange(num(m.spawn[1]), cluster.yRange) || layerCount === 1);
    const landmarks = pickLandmarks(m.bgi, cluster.rooms, spawnOnLayer ? m.spawn : undefined);
    for (const pin of m.pins) {
        if (!inViewBox(m.bgi.transform, pin.world[0], pin.world[2], PIN_MARGIN)) continue;
        if (isPinOnLayer(pin, cluster, layerCount)) landmarks.push(pinToLandmark(pin));
    }
    return landmarks;
}

export function buildLayers(stage: Stage, m: StageMap): object[] {
    return m.bgi.clusters.map((cluster, i) => ({
        id: cluster.slug.startsWith(`${stage.locId}-`)
            ? cluster.slug
            : `${stage.locId}-${cluster.slug}`,
        name: cluster.name,
        priority: i + 1,
        rooms: cluster.rooms,
        yRange: cluster.yRange,
        svg: `games/perfect-dark/maps/${cluster.svgFile}`,
        affine: m.bgi.affine,
        headingOffsetDeg: 180,
        headingSign: 1,
        landmarks: layerLandmarks(stage, cluster, m),
    }));
}

export function buildLocation(stage: Stage, m: StageMap, objectives: Objective[]): object {
    const location = {
        name: stage.title,
        act: stage.act,
        map: { viewBox: [1000, 950], hysteresisMs: 500, layers: buildLayers(stage, m) },
    };
    return objectives.length > 0 ? { ...location, objectives } : location;
}
