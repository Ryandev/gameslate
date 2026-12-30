import { cellViewFor, layerHidesCells, type CellView, type SpoilerLevel } from '@gameslate/sdk';
import { useVectorFloorplan } from '../hooks/useVectorFloorplan.js';
import { shownClipShapes } from '../map/MapRenderedCells.js';
import { useSpoilers } from './Spoilers.js';
import type { PlaceCells, StepArt } from './step-art.js';

/*
 * SPOILERS-85: a step's picture of a floor that holds cells back is cut to the cells the Map draws
 * now (`cellViewFor`, the Map's own function). While the drawing is unread (not yet, or it failed:
 * the hook asks again, and nothing is said, since a picture kept back is the safe default) or none
 * of its cells is drawn there is no picture: unknown is not "drawn" (fail-loud.md).
 */

/**
 * The Map's view, with the pin's own room drawn too once the step's directions are open. Only the
 * level's own hold (`exploredWhen`) is lifted: a room `secretWhen` keeps shut (MAP-170) or
 * `drawnWhen` says the game hasn't marked (MAP-580) is the game's state, not a spoiler, and stays out.
 */
function viewWithSpot(
    base: CellView,
    cells: PlaceCells,
    spot: boolean,
    level: SpoilerLevel,
): CellView {
    const { pinCell } = cells;
    if (!spot || pinCell === undefined) return base;
    const { exploredWhen: _level, ...stateOnly } = cells.layer;
    const lifted = cellViewFor(stateOnly, cells.state, level);
    return cell => (cell === pinCell ? lifted(cell) : base(cell));
}

/**
 * `art` with its place cut, or without it (and so with none at all when nobody is shown) where
 * nothing of the floor is drawn. `spot`: the step's directions are open.
 */
export function useCutArt(art: StepArt | null, spot: boolean): StepArt | null {
    const { scope } = useSpoilers();
    const cells = art?.place?.cells;
    const level = cells?.level ?? scope.level;
    const cuts = cells !== undefined && layerHidesCells(cells.layer, level);
    const fetched = useVectorFloorplan(cuts ? cells.planUrl : null);
    if (!art || !art.place || !cells || !cuts) return art;
    const { place } = art;
    const { plan } = fetched;
    const { cells: _source, ...rest } = place;
    const base = cellViewFor(cells.layer, cells.state, level);
    const view = viewWithSpot(base, cells, spot, level);
    if (!plan || shownClipShapes(plan, cells.layer, view).length === 0) {
        return art.subjects.length > 0 ? { place: null, subjects: art.subjects } : null;
    }
    const cut = { plan, cellView: view, layer: cells.layer, viewBox: cells.viewBox };
    return { place: { ...rest, cut }, subjects: art.subjects };
}
