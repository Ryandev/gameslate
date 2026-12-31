import {
    cellViewFor,
    layerHidesCells,
    layerNamesCell,
    type CellView,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import { useVectorFloorplan, type VectorFloorplanResult } from '../hooks/useVectorFloorplan.js';
import { shownClipShapes } from '../map/MapRenderedCells.js';
import { useSpoilers } from './Spoilers.js';
import { findCellAt } from './cell-at.js';
import { frameOf } from './drawn-frame.js';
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
    const { cells: _source, outline: _read, ...rest } = place;
    const pinCell = cellOfPin(cells, plan, place.at);
    const base = cellViewFor(cells.layer, cells.state, level);
    const view = spot ? viewWithSpot(base, cells, pinCell, level) : base;
    const shown = shownClipShapes(plan, cells.layer, view);
    if (shown.length === 0) return withoutPlace(art);
    /* the picture is centred on the pin only where the pin's own room is drawn: otherwise it is
     * the drawn rooms whole, with no ring on a room the Map keeps back (MAP-172) */
    const pinned = place.at !== null && shown.some(s => s.cell === pinCell);
    /* rooms that can't be measured have no picture: the whole floor's would tell its size */
    const part = pinned ? undefined : frameOf(shown);
    if (part === null) return withoutPlace(art);
    const cut = {
        plan,
        cellView: view,
        layer: cells.layer,
        viewBox: cells.viewBox,
        ...(part ? { part } : {}),
    };
    return { place: { ...rest, ...(pinned ? {} : { at: null }), cut }, subjects: art.subjects };
}

/* the art with no place: its subjects alone, or none */
const withoutPlace = (art: StepArt): StepArt | null =>
    art.subjects.length > 0 ? { place: null, subjects: art.subjects } : null;

/* MISSIONS-75: a whole place that isn't cut shows all that its drawing holds. The outline is dropped
 * once asked for: a picture drawn from this one (StepPic's own call) has nothing left to read. */
function framedOf(art: StepArt, place: PlacePicture, read: VectorFloorplanResult): StepArt {
    const { outline, ...rest } = place;
    if (!outline || place.at) return art;
    const framed = (frame: PlacePicture['frame']): StepArt => ({
        ...art,
        place: { ...rest, ...(frame ? { frame } : {}) },
    });
    if (!read.plan) return framed(read.settled ? undefined : 'waiting');
    const { viewBox } = outline;
    const part = frameOf(read.plan.shapes);
    return framed(part ? { part, viewBox } : undefined);
}

/* the drawing a picture is cut or fitted by; none for one about a pin on a floor that holds nothing back */
function planUrlOf(place: PlacePicture | null | undefined, cuts: boolean): string | null {
    if (!place) return null;
    if (cuts) return place.cells?.planUrl ?? null;
    return place.at ? null : (place.outline?.planUrl ?? null);
}

/**
 * `art` with its place cut, or without it (and so with none at all when nobody is shown) where
 * nothing of the floor is drawn; a whole place that isn't cut is told what of it to show. `spot`:
 * the step's directions are open.
 */
export function useCutArt(art: StepArt | null, spot: boolean): StepArt | null {
    const { scope } = useSpoilers();
    const cells = art?.place?.cells;
    const level = cells?.level ?? scope.level;
    const cuts = cells !== undefined && layerHidesCells(cells.layer, level);
    const fetched = useVectorFloorplan(planUrlOf(art?.place, cuts));
    if (!art || !art.place) return art;
    if (!cells || !cuts) return framedOf(art, art.place, fetched);
    const { plan } = fetched;
    if (!plan) return withoutPlace(art);
    return cutOf({ art, place: art.place, cells, plan, spot, level });
}
