import debug from 'debug';
import { unnamedActorCells, type EnemyActor, type MapLayer } from '@gameslate/sdk';

const log = debug('gameslate:map');
const logged = new Set<string>();

/** MAP-153: say once per cell, on the PC, that an actor's cell is named by no layer that hides cells. */
export function logUnnamedCell(cell: string): void {
    if (logged.has(cell)) return;
    logged.add(cell);
    log('actor cell %s is named by no layer that hides cells', cell);
}

/** MAP-153: `logUnnamedCell` for each such cell of these actors. */
export function logUnnamedCells(
    actors: readonly EnemyActor[] | undefined,
    layers: readonly Pick<MapLayer, 'exploredWhen'>[],
): void {
    if (actors) unnamedActorCells(actors, layers).forEach(logUnnamedCell);
}
