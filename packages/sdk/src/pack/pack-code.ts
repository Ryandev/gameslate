import type { LocationNames } from '../mission-labels.js';
import type { MissionLabels } from '../mission-labels-schema.js';
import { createPackViewContext } from '../pack-view-context.js';
import type { GameState } from '../types-schema.js';
import type { PackViews } from '../views.js';
import type { GamePack } from './pack.js';
import type { PackData } from './pack-schema.js';

/* What the sandbox guest does with a pack. Apart from `pack.ts`, which holds the schemas, because a
 * module that holds a schema takes zod into every plugin's live.js with it (TEMPLATE-31): this one
 * imports types only. */

/** The data part of a pack, without its code. */
export function packToData(pack: GamePack): PackData {
    return {
        id: pack.id,
        title: pack.title,
        catalogue: pack.catalogue,
        world: pack.world,
        ...(pack.panels ? { panels: pack.panels } : {}),
        ...(pack.theme ? { theme: pack.theme } : {}),
    };
}

/** Runs a pack's code over the live state, with the mission labels extracted for its game (none:
 * the committed titles, as in a plugin's own tests). */
export function packViewsFor(
    pack: GamePack,
    state: GameState,
    missionLabels: MissionLabels = {},
    locationNames: LocationNames = {},
): PackViews {
    const context = createPackViewContext(pack.catalogue, missionLabels, locationNames);
    return {
        facts: pack.describeState?.(state, context) ?? [],
        statusStrip: pack.ui?.statusStrip?.(state, context) ?? null,
        timelines: pack.ui?.timelines?.(state, context) ?? [],
    };
}
