import debug from 'debug';
import type { MapLayer } from '../registry.js';
import type { SpoilerLevel } from '../spoilers.js';
import type { EnemyActor, GameState } from '../types.js';
import { cellViewFor } from './cells.js';

const log = debug('gameslate:map');
const unnamedCellsLogged = new Set<string>();

type HidingLayer = Pick<MapLayer, 'exploredWhen'>;

/* Hurt is met: the pack knows the full amount and some is gone. */
const isHurt = (a: EnemyActor) => a.health?.full !== undefined && a.health.left < a.health.full;

/**
 * MAP-151: the live enemies or NPCs the level draws, by the cell each names. One whose cell every
 * layer naming it hides at this level (a level 1 find not yet explored) is left out, unless the
 * player has hurt it. A cell no layer names (a typo, since a pack check can't see a live value)
 * is left out at "Only what I've found" too: a spoiler rule fails closed. An actor with no cell is
 * drawn, and every actor is at the other two levels.
 */
export function actorsInDrawnCells<T extends EnemyActor>(
    actors: readonly T[],
    layers: readonly HidingLayer[],
    state: GameState | null,
    level: SpoilerLevel,
): T[] {
    const views = layers.map(layer => cellViewFor(layer, state, level));
    return actors.filter(a => {
        const { cell } = a;
        if (cell === undefined || isHurt(a)) return true;
        const naming = layers.flatMap((layer, i) =>
            layer.exploredWhen !== undefined && Object.hasOwn(layer.exploredWhen, cell)
                ? [views[i]?.(cell)]
                : [],
        );
        if (naming.length === 0) {
            /* the pack check can't see a live value: say so once per cell, on the PC */
            if (!layers.some(l => l.exploredWhen !== undefined)) return true;
            if (!unnamedCellsLogged.has(cell)) {
                unnamedCellsLogged.add(cell);
                log('actor cell %s is named by no layer that hides cells', cell);
            }
            return level !== 'found';
        }
        return !naming.every(v => v === 'withheld');
    });
}

/** The state with the actors `actorsInDrawnCells` leaves out taken out of its lists (MAP-152). */
export function stateWithDrawnActors(
    state: GameState,
    layers: readonly HidingLayer[],
    level: SpoilerLevel,
): GameState {
    const { enemies, npcs } = state;
    return {
        ...state,
        ...(enemies ? { enemies: actorsInDrawnCells(enemies, layers, state, level) } : {}),
        ...(npcs ? { npcs: actorsInDrawnCells(npcs, layers, state, level) } : {}),
    };
}
