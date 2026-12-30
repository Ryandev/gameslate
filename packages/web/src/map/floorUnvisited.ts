import {
    cellViewFor,
    evaluate,
    type GameState,
    type MapLayer,
    type SpoilerLevel,
} from '@mabelguide/sdk';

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

type CellFields = Pick<MapLayer, 'exploredWhen' | 'secretWhen' | 'drawnWhen'>;

/* the cells a floor names, in any of the three fields that name cells */
const namedCells = (f: CellFields): string[] => [
    ...new Set([
        ...Object.keys(f.exploredWhen ?? {}),
        ...Object.keys(f.secretWhen ?? {}),
        ...Object.keys(f.drawnWhen ?? {}),
    ]),
];

/* a cell held back because the state is READ and a condition on it is unmet: `exploredWhen` (below
 * Everything), `secretWhen` (MAP-170) or `drawnWhen` (MAP-580). One whose condition is not read is
 * withheld by `cellViewFor` too (a secret or drawn cell stays shut), but unknown is not "kept back":
 * it is not counted here. */
function heldBack(f: CellFields, cell: string, state: GameState): boolean {
    return [f.exploredWhen, f.secretWhen, f.drawnWhen].some(field => {
        const when = field !== undefined && Object.hasOwn(field, cell) ? field[cell] : undefined;
        return when !== undefined && evaluate(when, state) === 'unmet';
    });
}

/* MAP-582: a place none of whose floors shows anything has no map to draw yet: every floor names cells
 * (`exploredWhen`, `secretWhen`, `drawnWhen`) and every one of them is held back, each by a condition
 * that is read and unmet. The shown floor's drawing must be read and hold no cell the floor leaves
 * unnamed (it would be drawn); another floor's drawing is not read, so its named cells alone say it. A
 * map still loading, a state or a condition not read, a floor naming no cells and Everything are never
 * "no map yet" (unknown is not "kept back"). Where the player stands is no matter: an arrow on an empty
 * canvas says nothing. MAP-377's own line keeps its rule above. */
export function noMapYet(o: {
    floors: readonly (Pick<MapLayer, 'id'> & CellFields)[];
    shownId: string;
    level: SpoilerLevel;
    state: GameState | null;
    /** the cells the shown floor's drawing tags; null while the drawing isn't read */
    drawnCells: readonly string[] | null;
}): boolean {
    const { state } = o;
    if (state === null || o.level === 'all') return false;
    if (o.floors.length === 0 || !o.floors.some(f => f.id === o.shownId)) return false;
    return o.floors.every(f => {
        const shown = f.id === o.shownId;
        if (shown && o.drawnCells === null) return false;
        const cells = namedCells(f);
        if (cells.length === 0) return false;
        const named = new Set(cells);
        if (shown && (o.drawnCells ?? []).some(c => !named.has(c))) return false;
        return cells.every(c => heldBack(f, c, state));
    });
}
