import { cellViewFor, layerHidesCells, layerNamesCell, type CellView } from '@gameslate/sdk';
import { useVectorFloorplan } from '../hooks/useVectorFloorplan.js';
import type { ParsedVectorFloorplan } from '../map/floorplan.js';
import { useSpoilers } from './Spoilers.js';
import type { PlaceCells, StepArt } from './step-art.js';

/*
 * SPOILERS-85: a step's picture of a floor that holds cells back is cut to the cells the Map draws
 * now (`cellViewFor`, the Map's own function). While the drawing is unread or none of its cells is
 * drawn there is no picture: unknown is not "drawn" (fail-loud.md).
 */

/** the Map's view, with the pin's own room drawn too once the step's directions are open */
function viewWithSpot(base: CellView, cells: PlaceCells, spot: boolean): CellView {
    const { pinCell } = cells;
    return spot && pinCell !== undefined ? cell => (cell === pinCell ? 'shown' : base(cell)) : base;
}

const drawsACell = (plan: ParsedVectorFloorplan, cells: PlaceCells, view: CellView): boolean =>
    [...plan.shapes, ...plan.cellAreas].some(
        s =>
            s.cell !== undefined && layerNamesCell(cells.layer, s.cell) && view(s.cell) === 'shown',
    );

/**
 * `art` with its place cut, or without it (and so with none at all when nobody is shown) where
 * nothing of the floor is drawn. `spot`: the step's directions are open.
 */
export function useCutArt(art: StepArt | null, spot: boolean): StepArt | null {
    const { scope } = useSpoilers();
    const cells = art?.place?.cells;
    const cuts = cells !== undefined && layerHidesCells(cells.layer, scope.level);
    const fetched = useVectorFloorplan(cuts ? cells.planUrl : '');
    if (!art || !art.place || !cells || !cuts) return art;
    const { place } = art;
    const { plan } = fetched;
    const { cells: _source, ...rest } = place;
    const view = viewWithSpot(cellViewFor(cells.layer, cells.state, scope.level), cells, spot);
    if (!plan || !drawsACell(plan, cells, view)) {
        return art.subjects.length > 0 ? { place: null, subjects: art.subjects } : null;
    }
    const cut = { plan, cellView: view, layer: cells.layer, viewBox: cells.viewBox };
    return { place: { ...rest, cut }, subjects: art.subjects };
}
