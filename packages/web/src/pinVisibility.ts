import type { GameState, MapLandmark, PinRule } from '@gameslate/sdk';
import { getLandmarkDoneState, isLandmarkHidden } from './llm.js';
import type { MapOptions } from './map-types.js';

/*
 * Which pins the map draws, from the pin's kind, the map's option toggles and the live state.
 * Opened chests and pins marked done stay visible (greyed) unless "hide completed" is on; a pin
 * the player is being routed to or spotlights is always shown.
 */

export interface PinVisibilityContext {
    gameState: GameState | null;
    manualDoneForGame: Set<string> | undefined;
    pinRules: readonly PinRule[];
    mapOptions: MapOptions;
    /** Rooms whose live NPCs / enemies are streamed: their static pins would be duplicates. */
    liveNpcCoveredRooms: ReadonlySet<number>;
    liveCoveredRooms: ReadonlySet<number>;
    activeObjectiveIds: ReadonlySet<string>;
    isSpotlighted: (lm: MapLandmark) => boolean;
    /** whether the player shows this pin category (the pack's default until they choose) */
    categoryShown: (category: string) => boolean;
}

/** A pin's kind, defaulted from its id and fields when the registry doesn't say. */
export function pinKind(lm: MapLandmark): string {
    if (lm.kind) return lm.kind;
    if (lm.id.startsWith('ref_')) return 'calibration';
    if (lm.requiresObjective) return 'objective';
    return lm.spoilerFree ? 'entry' : 'poi';
}

/* Static actor pins are named `act_r<room>_…`. */
function pinRoom(lm: MapLandmark): number | undefined {
    const m = /^act_r(\d+)_/.exec(lm.id);
    return m ? Number(m[1]) : undefined;
}

function isNpcVisible(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    if (ctx.mapOptions.showNpcs === false) return false;
    const room = pinRoom(lm);
    if (
        ctx.liveNpcCoveredRooms.size > 0 &&
        room !== undefined &&
        ctx.liveNpcCoveredRooms.has(room)
    ) {
        return false;
    }
    return !isLandmarkHidden(lm, ctx.gameState, ctx.pinRules);
}

function isEnemyVisible(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    if (!ctx.mapOptions.showEnemies) return false;
    const room = pinRoom(lm);
    return !(ctx.liveCoveredRooms.size > 0 && room !== undefined && ctx.liveCoveredRooms.has(room));
}

export function isPinVisible(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    const kind = pinKind(lm);
    if (kind === 'calibration') return false;
    if (ctx.isSpotlighted(lm)) return true;
    const done = getLandmarkDoneState(lm, ctx.gameState, ctx.manualDoneForGame, ctx.pinRules).done;
    if (done && ctx.mapOptions.hideCompleted) return false;
    if (lm.category !== undefined && !ctx.categoryShown(lm.category)) return false;
    if (kind === 'npc') return isNpcVisible(lm, ctx);
    if (kind === 'enemy') return isEnemyVisible(lm, ctx);
    if (kind === 'entry' || kind === 'exit') return ctx.mapOptions.showEntryExits;
    if (kind === 'objective' || lm.requiresObjective) {
        if (!ctx.mapOptions.showUncollected) return false;
        return !lm.requiresObjective || ctx.activeObjectiveIds.has(lm.requiresObjective);
    }
    /* poi: Stray Fairies, Skulltulas, secret walls, caches */
    return ctx.mapOptions.showSecrets;
}
