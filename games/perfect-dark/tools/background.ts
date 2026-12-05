/* One background's map data: outlines, transform, floor layers and their SVGs. */
import { pyFloat, pyRound, type PyFloat } from '../../shared/tools/py.js';
import { clusterFloors, type Cluster } from './clusters.js';
import {
    chooseCell,
    chooseTransform,
    collectFloorRooms,
    traceOutlines,
    type RoomOutline,
    type Transform,
} from './geometry.js';
import type { Vertex } from './input.js';
import { renderLayerSvg } from './svg.js';

export interface Background {
    transform: Transform;
    /** [scale, 0, tx, 0, scale, ty] as written to the manifest. */
    affine: PyFloat[];
    outlines: Map<number, RoomOutline>;
    clusters: Cluster[];
    svgs: Array<{ file: string; text: string }>;
}

export function extractBackground(bg: string, rooms: Array<[string, Vertex[][]]>): Background {
    const { floors, bounds } = collectFloorRooms(bg, rooms);
    const cell = chooseCell(bg, bounds);
    const transform = chooseTransform(bg, bounds);
    const outlines = new Map<number, RoomOutline>();
    for (const [rnum, floor] of floors) {
        const loops = traceOutlines(floor.polys, cell);
        if (loops.length === 0) continue;
        outlines.set(rnum, {
            loops,
            medY: floor.medY,
            minY: floor.minY,
            maxY: floor.maxY,
            cx: pyRound(floor.cx, 1),
            cz: pyRound(floor.cz, 1),
        });
    }
    const clusters = clusterFloors(bg, outlines);
    const { scale, tx, ty } = transform;
    return {
        transform,
        affine: [scale, pyFloat(0), tx, pyFloat(0), scale, ty],
        outlines,
        clusters,
        svgs: clusters.map(c => ({
            file: c.svgFile,
            text: renderLayerSvg(bg, c, outlines, transform),
        })),
    };
}
