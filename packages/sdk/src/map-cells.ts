import { evaluate } from './condition.js';
import type { MapLayer } from './registry.js';
import { spoilerView, type SpoilerLevel, type SpoilerView } from './spoilers.js';
import type { GameState } from './types.js';

/*
 * MAP-19: which cells of a map layer's drawing the spoiler level draws. A cell its layer's
 * `exploredWhen` says is explored is drawn; one not explored is an outline at level 2 and left
 * out at level 1, drawn at level 3; a cell it doesn't name, or whose condition isn't read, is
 * drawn (unknown is never "not explored", fail-loud.md).
 *
 * The web's map draws by it, and a plugin's test asks it what a level draws of its own layers, so
 * the rule has one copy (gameslate-ps1 copied it into a test until sdk 0.7.3).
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
