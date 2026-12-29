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

/* MAP-582: a place none of whose floors shows anything has no map to draw yet: every floor names cells it
 * holds back and the level holds every one of them back. The shown floor's drawing must be read, and
 * hold no cell the floor doesn't name (the rule above); another floor's drawing is not read, so its named
 * cells alone say it. A map still loading, a state or a reveal not read, a floor with no named cells
 * and level 3 are never "no map yet" (unknown is not "kept back"). Where the player stands is no matter:
 * an arrow on an empty canvas says nothing. */
export function noMapYet(o: {
    floors: readonly Pick<MapLayer, 'id' | 'exploredWhen' | 'secretWhen'>[];
    shownId: string;
    level: SpoilerLevel;
    state: GameState | null;
    /** the cells the shown floor's drawing tags; null while the drawing isn't read */
    drawnCells: readonly string[] | null;
}): boolean {
    if (o.floors.length === 0 || !o.floors.some(f => f.id === o.shownId)) return false;
    return o.floors.every(f =>
        floorUnvisited({
            layer: f,
            level: o.level,
            state: o.state,
            playerHere: false,
            drawnCells: f.id === o.shownId ? o.drawnCells : [],
        }),
    );
}
