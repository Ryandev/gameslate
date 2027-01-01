import { GameStateSchema, OptionalStateFieldSchema } from '../types-schema.js';
import type { GameState } from '../types-schema.js';
import {
    COMPARED_SEPARATELY,
    actorChange,
    partnerChange,
    positionMoved,
    sameValue,
    setField,
} from './state-diff.js';
import type { StateDiff } from './state-diff.js';

const DISCRETE_FIELDS = GameStateSchema.keyof().options.filter(k => !COMPARED_SEPARATELY.has(k));

export function diffGameState(prev: GameState, next: GameState): StateDiff {
    const patch: Partial<GameState> = {};
    let discrete = false;
    let live = false;
    for (const k of DISCRETE_FIELDS) {
        if (sameValue(prev[k], next[k])) continue;
        setField(patch, k, next[k]);
        discrete = true;
    }
    if (!sameValue(prev.counters, next.counters)) {
        patch.counters = next.counters;
        live = true;
    }
    if (positionMoved(prev.position, next.position)) {
        patch.position = next.position;
        live = true;
    }
    for (const k of ['enemies', 'npcs'] as const) {
        const change = actorChange(prev[k], next[k]);
        if (change === 'none') continue;
        if (k === 'enemies') patch.enemies = next.enemies;
        else patch.npcs = next.npcs;
        if (change === 'changed') discrete = true;
        else live = true;
    }
    const partners = partnerChange(prev.partners, next.partners);
    if (partners !== 'none') {
        patch.partners = next.partners;
        if (partners === 'changed') discrete = true;
        else live = true;
    }
    const removed = OptionalStateFieldSchema.options.filter(
        k => prev[k] !== undefined && next[k] === undefined,
    );
    for (const k of removed) delete patch[k];
    /* a pack stopping to report a field is a fact, not a sample to drop under backpressure */
    if (removed.length > 0) discrete = true;
    return { patch, removed, discrete, live };
}
