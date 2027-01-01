import type { PackViewContext } from '../pack-view-context.js';
import type { GameState } from '../types-schema.js';
import type { StatusStripView, TimelineView } from '../views.js';
import type { PackData } from './pack-schema.js';

/**
 * Everything about one game, as a plugin exports it from its live.ts: its data, plus code the
 * daemon runs over the live state to produce `PackViews`.
 */
export interface GamePack extends PackData {
    /** Facts about the live state for the AI prompt (plain sentences/phrases). Name a mission
     * with `context.missionTitle(id)`, so the AI sees the title the app shows. */
    describeState?: (state: GameState, context?: PackViewContext) => string[];
    /** Optional UI extras that don't fit the generic catalogue (rendered by generic widgets). */
    ui?: PackUi;
}

export interface PackUi {
    statusStrip?: (state: GameState, context?: PackViewContext) => StatusStripView | null;
    timelines?: (state: GameState, context?: PackViewContext) => TimelineView[];
}

/* what the sandbox guest does with a pack is in `pack-code.ts`: it imports no schema (TEMPLATE-31) */
export { packToData, packViewsFor } from './pack-code.js';
