import type { CellView } from '@mabelguide/sdk';
import { FILL_INKS, type ParsedVectorFloorplan, type VectorShape } from './floorplan.js';
import { drawnBox, isFrame } from './plan-geometry.js';

/*
 * What of a plan is a line for Hybrid (MAP-240, MAP-241): a stroke that is not a `ground` layer's
 * (the Outline's height shading replaces floor tile edges, MAP-71; `walls` strokes ARE lines, as
 * a plan often draws a wall twice, faint with no role and bright under `walls`) and not in an ink meant for fills (a
 * background grid is drawn in the fill ink). The one frame round the whole drawing is a line to
 * draw but not one that makes a plan worth a Hybrid.
 */

/** what the Map has of a level's outline: its plan still loading, none, one plain box (MAP-588), a plan of fills (and at most a frame), or one with lines */
export type PlanKind = 'loading' | 'absent' | 'blank' | 'fills' | 'lines';

/* nothing but one plain box, as a flat sheet's plan is: drawn, it is an empty rectangle (MAP-588) */
function isBlank(plan: ParsedVectorFloorplan): boolean {
    const [only, ...rest] = plan.shapes;
    return (
        only !== undefined &&
        rest.length === 0 &&
        only.paint.stroke === undefined &&
        plan.heightsReach === undefined &&
        isFrame(only, drawnBox(plan.shapes))
    );
}

/**
 * A stroke Hybrid draws as a line: any but a `ground` stroke (a floor tile's edge, which the
 * Outline's height shading replaces, MAP-71), and not in a fill's ink.
 */
export const isLineShape = (s: VectorShape): boolean =>
    s.paint.stroke !== undefined && s.role !== 'ground' && !FILL_INKS.has(s.paint.stroke);

/**
 * The plan's lines of the cells the Outline draws whole (MAP-19, MAP-214). Without the `walls`
 * strokes (`walls: false`) where the card draws the near walls from the heights instead (MAP-244).
 */
export function planLines(
    plan: ParsedVectorFloorplan,
    cellView: CellView,
    walls = true,
): VectorShape[] {
    return plan.shapes.filter(
        s => isLineShape(s) && (walls || s.role !== 'walls') && cellView(s.cell) === 'shown',
    );
}

/**
 * What the plan is: 'loading' until its fetch has finished, 'absent' once it is known to be missing,
 * 'lines' with a line beyond its one outer frame.
 */
export function planKind(plan: ParsedVectorFloorplan | null, settled: boolean): PlanKind {
    if (plan === null) return settled ? 'absent' : 'loading';
    if (isBlank(plan)) return 'blank';
    /* the strokes' bounds, not the fills': a dark fill reaching past the frame is no wall (MAP-246) */
    const drawn = drawnBox(plan.shapes.filter(s => s.paint.stroke !== undefined));
    return plan.shapes.some(s => isLineShape(s) && !isFrame(s, drawn)) ? 'lines' : 'fills';
}
