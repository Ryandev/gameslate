import {
    evaluate,
    spoilerView,
    type GameState,
    type MapLayer,
    type SpoilerLevel,
    type SpoilerView,
} from '@gameslate/sdk';

/*
 * MAP-19: which cells of a map layer's drawing the spoiler level draws. A cell its layer's
 * `exploredWhen` says is explored is drawn; one not explored is an outline at level 2 and left
 * out at level 1, drawn at level 3; a cell it doesn't name, or whose condition isn't read, is
 * drawn (unknown is never "not explored", fail-loud.md).
 */

export type CellView = (cell: string | undefined) => SpoilerView;

const DRAWN: CellView = () => 'shown';

export function cellViewFor(
    layer: Pick<MapLayer, 'exploredWhen'>,
    state: GameState | null,
    level: SpoilerLevel,
): CellView {
    const when = layer.exploredWhen;
    if (!when || level === 'all') return DRAWN;
    return cell => {
        const explored = cell !== undefined && Object.hasOwn(when, cell) ? when[cell] : undefined;
        if (!explored) return 'shown';
        return spoilerView(level, {
            found: state ? evaluate(explored, state) : 'unknown',
            kind: 'find',
        });
    };
}

/** Whether the layer hides cells now: then only the vector drawing, which can, may draw it. */
export function layerHidesCells(layer: Pick<MapLayer, 'exploredWhen'>, level: SpoilerLevel) {
    return layer.exploredWhen !== undefined && level !== 'all';
}
