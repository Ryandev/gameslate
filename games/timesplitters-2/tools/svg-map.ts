import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pyFloat, pyHtmlEscape, pyRound } from '../../shared/tools/py.js';
import type { PyFloat } from '../../shared/tools/py.js';
import { FLOOR_SPLITS, STORY_PINS } from './data/stages.js';
import type { FloorSplit } from './data/stages.js';
import type { LevelGeometry, Room } from './geometry.js';
import { pickCalibrationLandmarks, pinLandmarksForFloor } from './landmarks.js';
import type { Landmark } from './landmarks.js';
import { fitProjection, formatUv, VIEW_H, VIEW_W } from './projection.js';
import type { Projection } from './projection.js';
import { minBy } from '../../shared/tools/py-math.js';

export interface MapLayer {
    id: string;
    name: string;
    priority: number;
    rooms: number[];
    yRange: PyFloat[];
    svg: string;
    affine: PyFloat[];
    headingOffsetDeg: number;
    headingSign: number;
    landmarks: Landmark[];
}

export interface MapConfig {
    viewBox: [number, number];
    hysteresisMs: number;
    layers: MapLayer[];
}

interface Cluster {
    split: FloorSplit;
    rIds: number[];
    yRange: [number, number];
}

const GRID_START_PX = 50;
const GRID_STEP_PX = 75;
/* Floors overlap by 2 m so the client's Y hysteresis has room to work. */
const Y_RANGE_PAD_M = 2.0;
const HEADING_OFFSET_DEG = 180;
const HYSTERESIS_MS = 500;

const ascending = (a: number, b: number): number => a - b;

function getSplits(levelId: number): readonly FloorSplit[] {
    const splits = FLOOR_SPLITS.get(levelId);
    if (splits === undefined) throw new Error(`No FLOOR_SPLITS for level ${levelId}`);
    return splits;
}

function clusterRooms(splits: readonly FloorSplit[], geom: LevelGeometry): Cluster[] {
    const clusters: Cluster[] = [];
    const assigned = new Set<number>();
    for (const split of splits) {
        const rIds = [...geom.rooms]
            .filter(([, room]) => split.yLo <= room.medY && room.medY < split.yHi)
            .map(([r]) => r)
            .sort(ascending);
        if (rIds.length === 0) continue;
        for (const r of rIds) assigned.add(r);
        const yRange: [number, number] = [
            pyRound(split.yLo - Y_RANGE_PAD_M, 1).value,
            pyRound(split.yHi + Y_RANGE_PAD_M, 1).value,
        ];
        clusters.push({ split, rIds, yRange });
    }
    /* Undrawn sections join the floor nearest Y = 0, so a roomId lookup always hits a layer. */
    const unassigned = [...new Set(geom.allRooms)].filter(r => !assigned.has(r)).sort(ascending);
    if (unassigned.length > 0 && clusters.length > 0) {
        const main = minBy(clusters, c => Math.abs(0.0 - 0.5 * (c.yRange[0] + c.yRange[1])));
        main.rIds = [...main.rIds, ...unassigned].sort(ascending);
    }
    return clusters;
}

function polygonLines(proj: Projection, room: Room): string[] {
    return room.loops.map(
        loop => `    <polygon points="${loop.map(([x, z]) => formatUv(proj, x, z)).join(' ')}"/>`,
    );
}

interface SvgInput {
    proj: Projection;
    rooms: Map<number, Room>;
    rIds: readonly number[];
    title: string;
}

function renderSvg({ proj, rooms, rIds, title }: SvgInput): string {
    const ghostIds = [...rooms.keys()].filter(r => !rIds.includes(r)).sort(ascending);
    const lines = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="${VIEW_W}" height="${VIEW_H}">`,
        `  <rect x="0" y="0" width="${VIEW_W}" height="${VIEW_H}" fill="#090d16"/>`,
        '  <g stroke="#131c2e" stroke-width="1">',
    ];
    for (let g = GRID_START_PX; g < VIEW_W; g += GRID_STEP_PX) {
        lines.push(`    <line x1="${g}" y1="0" x2="${g}" y2="${VIEW_H}"/>`);
    }
    for (let g = GRID_START_PX; g < VIEW_H; g += GRID_STEP_PX) {
        lines.push(`    <line x1="0" y1="${g}" x2="${VIEW_W}" y2="${g}"/>`);
    }
    lines.push('  </g>', '  <g fill="#0e1624" stroke="#1c2a42" stroke-width="1" opacity="0.5">');
    for (const r of ghostIds) {
        const room = rooms.get(r);
        if (room) lines.push(...polygonLines(proj, room));
    }
    lines.push(
        '  </g>',
        '  <g fill="#13263e" stroke="#38bdf8" stroke-width="1.5" stroke-linejoin="round">',
    );
    for (const r of rIds) {
        const room = rooms.get(r);
        if (room) lines.push(...polygonLines(proj, room));
    }
    lines.push(
        '  </g>',
        `  <text x="28" y="38" fill="#7dd3fc" font-family="monospace" font-size="16" font-weight="bold">${pyHtmlEscape(title)}</text>`,
        `  <text x="28" y="58" fill="#64748b" font-family="monospace" font-size="12">${pyHtmlEscape('TIMESPLITTERS 2 TACTICAL FLOORPLAN')}</text>`,
        '</svg>\n',
    );
    return lines.join('\n');
}

export interface LevelMapInput {
    levelId: number;
    locationId: string;
    geom: LevelGeometry;
    mapsDir: string;
}

/** Writes one schematic SVG per floor and returns the manifest's map config for the level. */
export function buildSvgMapForLevel({
    levelId,
    locationId,
    geom,
    mapsDir,
}: LevelMapInput): MapConfig {
    const proj = fitProjection(geom.bounds);
    const affine = [proj.scale, 0.0, proj.tx, 0.0, proj.scale, proj.ty].map(pyFloat);
    const splits = getSplits(levelId);
    const pins = STORY_PINS.get(levelId) ?? [];
    const layers = clusterRooms(splits, geom).map(({ split, rIds, yRange }, i): MapLayer => {
        const svgName = `${split.slug}.svg`;
        const title = `${locationId.replaceAll('_', ' ').toUpperCase()} // ${split.name.toUpperCase()}`;
        writeFileSync(
            join(mapsDir, svgName),
            renderSvg({ proj, rooms: geom.rooms, rIds, title }),
            'utf-8',
        );
        return {
            id: split.slug,
            name: split.name,
            priority: i + 1,
            rooms: rIds,
            yRange: yRange.map(pyFloat),
            svg: `games/timesplitters-2/maps/${svgName}`,
            affine,
            headingOffsetDeg: HEADING_OFFSET_DEG,
            headingSign: -1,
            landmarks: [
                ...pickCalibrationLandmarks(proj, geom.rooms, rIds),
                ...pinLandmarksForFloor(proj, pins, splits, split.slug),
            ],
        };
    });
    return { viewBox: [VIEW_W, VIEW_H], hysteresisMs: HYSTERESIS_MS, layers };
}
