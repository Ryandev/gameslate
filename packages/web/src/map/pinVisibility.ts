import { effectiveLandmarkKind } from '@gameslate/sdk';
import type {
    CellView,
    GameState,
    MapLandmark,
    PackData,
    PinCategory,
    PinRule,
} from '@gameslate/sdk';
import { getLandmarkDoneState, isDonePlace, isLandmarkHidden } from '../ai/llm.js';
import type { MapOptions, MapPanelProps } from './map-types.js';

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
    /** the difficulty can't be told, so a difficulty-gated objective is left out of the active
     * ones; its pin then follows its own `hiddenWhen` (MAP-47) */
    difficultyUnknown: boolean;
    isSpotlighted: (lm: MapLandmark) => boolean;
    /** whether the player shows this pin category (the pack's default until they choose) */
    categoryShown: CategoryShown;
    /** what the spoiler level draws of each map cell (MAP-19), for a pin the pack put in one */
    cellView: CellView;
    /** the pack's pin categories: one may stay a place once done (MAP-64) */
    pinCategories: readonly PinCategory[];
}

/** Whether the player shows pins of a category. */
export type CategoryShown = (category: string) => boolean;

/**
 * Whether a pin category shows on the map: the player's choice for this game, else the pack's
 * default. A category the pack doesn't declare shows: n64's Star Fox 64 and Wave Race 64 asset
 * pins carry categories (`rings`, `Buoys`…) that the pack never lists.
 */
export function categoryShownFor(
    p: Pick<MapPanelProps, 'mapOptions' | 'gameId' | 'pinCategories'>,
): CategoryShown {
    return (id: string): boolean =>
        p.mapOptions.pinCategories?.[`${p.gameId ?? ''}:${id}`] ??
        p.pinCategories.find(c => c.id === id)?.shownByDefault ??
        true;
}

/**
 * Which categories chips, the nudge and the AI may offer pins from. Until the pack has loaded
 * (or when it failed to), its defaults are unknown, and unknown isn't "shown": a spoiler
 * category would leak, so no categorised pin is offered.
 */
export function categoryOfferedFor(
    p: Pick<MapPanelProps, 'mapOptions' | 'gameId'> & { pack: PackData | undefined },
): CategoryShown {
    const { pack } = p;
    if (!pack) return () => false;
    return categoryShownFor({ ...p, pinCategories: pack.catalogue.pinCategories ?? [] });
}

/** Whether a pin's category is shown; a pin without a category always is. */
export function inShownCategory(lm: MapLandmark, categoryShown: CategoryShown): boolean {
    return lm.category === undefined || categoryShown(lm.category);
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
    return true;
}

function isEnemyVisible(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    if (!ctx.mapOptions.showEnemies) return false;
    const room = pinRoom(lm);
    return !(ctx.liveCoveredRooms.size > 0 && room !== undefined && ctx.liveCoveredRooms.has(room));
}

function isObjectivePinVisible(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    if (!ctx.mapOptions.showUncollected) return false;
    if (!lm.requiresObjective) return true;
    /* MAP-47: its hiddenWhen has already been asked */
    if (ctx.difficultyUnknown && lm.hiddenWhen !== undefined) return true;
    return ctx.activeObjectiveIds.has(lm.requiresObjective);
}

/* MAP-99: where the level leaves the pin's cell out the cell isn't drawn, so nor is the pin */
function inLeftOutCell(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    return lm.cell !== undefined && ctx.cellView(lm.cell) === 'withheld';
}

/* MAP-64: "Hide completed" takes a done pin, but not a done one that is still a place: it keeps
 * its quieter look */
function hiddenAsDone(
    lm: MapLandmark,
    done: { done: boolean; manual: boolean; auto: boolean },
    ctx: PinVisibilityContext,
): boolean {
    return (
        done.done &&
        ctx.mapOptions.hideCompleted === true &&
        !isDonePlace(lm, done, ctx.pinCategories)
    );
}

/* MAP-99: a pin the game ticked is found, so its left-out cell does not take it, unless it is a
 * place (an opened door, MAP-62), which nobody finds */
function foundForCell(
    lm: MapLandmark,
    done: { done: boolean; manual: boolean; auto: boolean },
    ctx: PinVisibilityContext,
): boolean {
    return done.done && !isDonePlace(lm, done, ctx.pinCategories);
}

export function isPinVisible(lm: MapLandmark, ctx: PinVisibilityContext): boolean {
    const kind = effectiveLandmarkKind(lm);
    if (kind === 'calibration') return false;
    if (ctx.isSpotlighted(lm)) return true;
    /* MAP-05: the pack says it isn't there (a beaten enemy that won't come back, an NPC on another
     * day), whatever its kind. Until 2026-12-09 only NPC pins asked, so beaten enemies stayed. */
    if (isLandmarkHidden(lm, ctx.gameState, ctx.pinRules)) return false;
    const done = getLandmarkDoneState(lm, ctx.gameState, ctx.manualDoneForGame, ctx.pinRules);
    if (hiddenAsDone(lm, done, ctx)) return false;
    if (!foundForCell(lm, done, ctx) && inLeftOutCell(lm, ctx)) return false;
    if (!inShownCategory(lm, ctx.categoryShown)) return false;
    if (kind === 'npc') return isNpcVisible(lm, ctx);
    if (kind === 'enemy') return isEnemyVisible(lm, ctx);
    if (kind === 'entry' || kind === 'exit') return ctx.mapOptions.showEntryExits;
    if (kind === 'objective' || lm.requiresObjective) return isObjectivePinVisible(lm, ctx);
    /* poi: Stray Fairies, Skulltulas, secret walls, caches */
    return ctx.mapOptions.showSecrets;
}
