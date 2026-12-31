import type { ParsedVectorFloorplan, VectorShape } from '../map/floorplan.js';
import { shapeCovers } from '../map/shape-geometry.js';

/*
 * SPOILERS-85: the cell a drawing holds at a point, for a pin that names none. Only shapes with an
 * area count, as in the Map's own cut. A path with curves or arcs says nothing, so a pin there finds
 * no cell and its picture is drawn whole.
 */

const AREA_KINDS = new Set<VectorShape['kind']>(['rect', 'polygon', 'circle', 'path']);

/** The cell whose area holds (u, v) in the drawing's own units; a cell's own area first. Only cells the
 * layer names count (`named`), as in the Map's own cut: a drawing may carry areas under ids the layer
 * doesn't name (Castlevania's squares), and a pin lifted there would never be drawn. */
export function findCellAt(
    plan: ParsedVectorFloorplan,
    u: number,
    v: number,
    named: (cell: string) => boolean,
): string | undefined {
    const tagged = [...plan.cellAreas, ...plan.shapes].filter(
        s => s.cell !== undefined && named(s.cell) && AREA_KINDS.has(s.kind),
    );
    return tagged.find(s => shapeCovers(s, u, v))?.cell;
}
