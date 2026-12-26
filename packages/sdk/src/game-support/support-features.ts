/*
 * Which fields of a support record are features (yes, partial, not_yet, not_in_this_game), by
 * dotted path, and the group each one is scored in (support-stars.ts). The list is explicit: the
 * record has plain words of its own (`map.status: 'partial'`) that a walk over the values would
 * take for a feature.
 */

export const FEATURE_VALUES = ['yes', 'partial', 'not_yet', 'not_in_this_game'] as const;
export type FeatureValue = (typeof FEATURE_VALUES)[number];

export const FEATURE_GROUPS = ['map', 'items', 'missions', 'ref', 'chat'] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

interface FeatureField {
    path: string;
    /** what a player reads in the popup and the gap table */
    name: string;
    group: FeatureGroup;
}

/** Every field of the record that is a feature, in the order a table lists them. */
export const FEATURE_FIELDS: readonly FeatureField[] = [
    { path: 'map.controls.panZoom', name: 'Pan and zoom', group: 'map' },
    { path: 'map.controls.rotate2d', name: '2D rotation', group: 'map' },
    { path: 'map.controls.tilt3d', name: '3D tilt', group: 'map' },
    { path: 'map.player.position', name: 'Player position', group: 'map' },
    { path: 'map.player.heading', name: 'Player heading', group: 'map' },
    { path: 'map.player.roomOrFloor', name: 'Room or floor', group: 'map' },
    { path: 'map.pins.exits', name: 'Exit pins', group: 'map' },
    { path: 'map.pins.collectiblesOrItems', name: 'Collectible pins', group: 'map' },
    { path: 'map.pins.objectives', name: 'Objective pins', group: 'map' },
    { path: 'map.pins.pointsOfInterest', name: 'Points of interest', group: 'map' },
    { path: 'map.pins.autoHideCollected', name: 'Hiding found pins', group: 'map' },
    { path: 'map.pins.customNotes', name: 'Your own notes on the map', group: 'map' },
    { path: 'map.pins.wayfinding', name: 'Wayfinding', group: 'map' },
    { path: 'mapType.outline', name: 'Outline map', group: 'map' },
    { path: 'mapType.flatColour', name: 'Flat-colour map', group: 'map' },
    { path: 'mapType.tilt3d', name: '3D map', group: 'map' },
    { path: 'fogOfWar', name: 'Fog of war', group: 'map' },
    { path: 'panels.inventory.equipment', name: 'Equipment', group: 'items' },
    { path: 'panels.inventory.counters', name: 'Counters', group: 'items' },
    { path: 'panels.missions.main', name: 'Main missions', group: 'missions' },
    { path: 'panels.missions.side', name: 'Side missions', group: 'missions' },
    { path: 'panels.missions.collectibles', name: 'Collectibles', group: 'missions' },
    { path: 'panels.timelines', name: 'Timelines', group: 'missions' },
    { path: 'panels.ai.stateFacts', name: 'Chat knows the game state', group: 'chat' },
    { path: 'panels.ai.chips', name: 'Chat chips', group: 'chat' },
    { path: 'panels.ai.curatedHints', name: 'Written hints', group: 'chat' },
    { path: 'panels.ai.wayfindNudges', name: 'Wayfinding in chat', group: 'chat' },
];

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

const isFeatureValue = (v: unknown): v is FeatureValue => FEATURE_VALUES.some(value => value === v);

function valueAt(record: unknown, path: string): unknown {
    let node = record;
    for (const key of path.split('.')) {
        if (!isRecord(node)) return undefined;
        node = node[key];
    }
    return node;
}

export interface FeatureEntry {
    path: string;
    name: string;
    group: FeatureGroup;
    value: FeatureValue;
}

/** The features a record marks, in table order. A field the record doesn't have (`mapType`,
 * `fogOfWar`: not recorded yet) is left out, never read as `not_yet`. */
export function featureEntries(record: unknown): FeatureEntry[] {
    const entries: FeatureEntry[] = [];
    for (const field of FEATURE_FIELDS) {
        const value = valueAt(record, field.path);
        if (isFeatureValue(value)) entries.push({ ...field, value });
    }
    return entries;
}
