import type { MapLayer } from '../registry-schema.js';
import type { SpoilerLevel } from '../spoilers-schema.js';
import type { EnemyActor, GameState } from '../types-schema.js';
import { cellViewFor } from './cells.js';

type HidingLayer = Pick<MapLayer, 'exploredWhen' | 'secretWhen'>;

/* A layer names a cell when either of its conditions does (MAP-220). */
const namesCell = (layer: HidingLayer, cell: string) =>
    (layer.exploredWhen !== undefined && Object.hasOwn(layer.exploredWhen, cell)) ||
    (layer.secretWhen !== undefined && Object.hasOwn(layer.secretWhen, cell));

/* Hurt is met: the pack knows the full amount and some is gone. */
const isHurt = (a: EnemyActor) => a.health?.full !== undefined && a.health.left < a.health.full;

/**
 * MAP-151: the live enemies or NPCs the level draws, by the cell each names. One whose cell every
 * layer naming it (by `exploredWhen` or `secretWhen`, MAP-220) hides at this level (a level 1 find not yet explored) is left out, unless the
 * player has hurt it. A cell no layer names, or no cell, is drawn (as a pin's is, MAP-99: a layer
 * may draw a room with no condition).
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
            namesCell(layer, cell) ? [views[i]?.(cell)] : [],
        );
        if (naming.length === 0) return true;
        return !naming.every(v => v === 'withheld');
    });
}

/**
 * MAP-153: the cells these actors name that no layer names, while some layer hides cells (the pack
 * check can't see a live value). They are drawn; the caller may say so. Pure, so a plugin bundle
 * can take the sdk: logging is the web's.
 */
export function unnamedActorCells(
    actors: readonly EnemyActor[],
    layers: readonly HidingLayer[],
): string[] {
    if (!layers.some(l => l.exploredWhen !== undefined || l.secretWhen !== undefined)) return [];
    const named = (cell: string) => layers.some(l => namesCell(l, cell));
    return [
        ...new Set(actors.flatMap(a => (a.cell !== undefined && !named(a.cell) ? [a.cell] : []))),
    ];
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
