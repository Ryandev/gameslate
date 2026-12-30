import {
    cellViewFor,
    layerHidesCells,
    layerNamesCell,
    type CellView,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import { useVectorFloorplan } from '../hooks/useVectorFloorplan.js';
import { shownClipShapes } from '../map/MapRenderedCells.js';
import { useSpoilers } from './Spoilers.js';
import { findCellAt } from './cell-at.js';
import type { ParsedVectorFloorplan } from '../map/floorplan.js';
import type { PlaceCells, PlacePicture, StepArt } from './step-art.js';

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
    pinCell: string | undefined,
    level: SpoilerLevel,
): CellView {
    if (pinCell === undefined) return base;
    const { exploredWhen: _level, ...stateOnly } = cells.layer;
    const lifted = cellViewFor(stateOnly, cells.state, level);
    return cell => (cell === pinCell ? lifted(cell) : base(cell));
}

/* a pin naming no cell is in the room the drawing has at its point */
function cellOfPin(cells: PlaceCells, plan: ParsedVectorFloorplan, at: PlacePicture['at']) {
    const [vbW, vbH] = cells.viewBox;
    return (
        cells.pinCell ??
        (at
            ? findCellAt(plan, at.fu * vbW, at.fv * vbH, c => layerNamesCell(cells.layer, c))
            : undefined)
    );
}

interface CutInput {
    art: StepArt;
    place: PlacePicture;
    cells: PlaceCells;
    plan: ParsedVectorFloorplan;
    spot: boolean;
    level: SpoilerLevel;
}

function cutOf({ art, place, cells, plan, spot, level }: CutInput): StepArt | null {
    const { cells: _source, ...rest } = place;
    const pinCell = cellOfPin(cells, plan, place.at);
    const base = cellViewFor(cells.layer, cells.state, level);
    const view = spot ? viewWithSpot(base, cells, pinCell, level) : base;
    const shown = shownClipShapes(plan, cells.layer, view);
    if (shown.length === 0) return withoutPlace(art);
    const cut = { plan, cellView: view, layer: cells.layer, viewBox: cells.viewBox };
    /* the picture is centred on the pin only where the pin's own room is drawn: otherwise it is
     * the drawn rooms whole, with no ring on a room the Map keeps back (MAP-172) */
    const pinned = pinCell !== undefined && shown.some(s => s.cell === pinCell);
    return { place: { ...rest, ...(pinned ? {} : { at: null }), cut }, subjects: art.subjects };
}

/* the art with no place: its subjects alone, or none */
const withoutPlace = (art: StepArt): StepArt | null =>
    art.subjects.length > 0 ? { place: null, subjects: art.subjects } : null;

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
    const { plan } = fetched;
    if (!plan) return withoutPlace(art);
    return cutOf({ art, place: art.place, cells, plan, spot, level });
}
