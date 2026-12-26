import { cellViewFor, type GameState, type MapLayer, type SpoilerLevel } from '@gameslate/sdk';

/* MAP-377: a floor whose every cell the level holds back, with the player not on it, has nothing to
 * draw: the Map says so in words. An unread state, an unread position or a drawing not read is not
 * "not been" (fail-loud.md), and a floor that names no cells is never empty by this rule. A cell
 * its `exploredWhen` doesn't name is always drawn (MAP-19), so one on the floor's drawing ends it. */
export function floorUnvisited(o: {
    layer: Pick<MapLayer, 'exploredWhen' | 'secretWhen'>;
    level: SpoilerLevel;
    state: GameState | null;
    playerHere: boolean;
    /** the cells the floor's drawing tags (`data-cell`); null while the drawing isn't read */
    drawnCells: readonly string[] | null;
}): boolean {
    if (o.playerHere || o.state === null || o.drawnCells === null || o.level === 'all')
        return false;
    const named = Object.keys(o.layer.exploredWhen ?? {});
    if (named.length === 0) return false;
    const view = cellViewFor(o.layer, o.state, o.level);
    return [...named, ...o.drawnCells].every(c => view(c) === 'withheld');
}
