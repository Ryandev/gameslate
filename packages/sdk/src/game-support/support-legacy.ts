import type { GameSupport } from './game-support.js';
import type { FeatureValue } from './support-features.js';

/*
 * The README YAML's old flags and the feature list's ids, in one place (docs/specs/game-support.md,
 * SUPPORT-23): `move-support` turns the flags into ids, and the code check reads the ids back as
 * the flags it compares with the built pack. Two flags with no id of their own (pan and zoom, which
 * every map has) are the app's, alike for every game.
 */

type Flags = {
    map: Pick<GameSupport['map'], 'controls' | 'player' | 'pins'>;
    panels: Pick<GameSupport['panels'], 'inventory' | 'missions' | 'timelines' | 'ai'>;
};

interface LegacyRow {
    id: string;
    /** the flag in the YAML */
    flag: string;
    read: (s: GameSupport) => boolean;
    /** false: the id is read back into this flag, but never written from it (two flags, one id) */
    writes?: false;
}

/** Each old flag and the id it is now. */
export const LEGACY_FLAGS: readonly LegacyRow[] = [
    { id: 'map.rotate', flag: 'map.controls.rotate2d', read: s => s.map.controls.rotate2d },
    { id: 'map.tilt3d', flag: 'map.controls.tilt3d', read: s => s.map.controls.tilt3d },
    { id: 'map.playerPosition', flag: 'map.player.position', read: s => s.map.player.position },
    { id: 'map.playerHeading', flag: 'map.player.heading', read: s => s.map.player.heading },
    { id: 'map.floors', flag: 'map.player.roomOrFloor', read: s => s.map.player.roomOrFloor },
    { id: 'map.exits', flag: 'map.pins.exits', read: s => s.map.pins.exits },
    {
        id: 'map.items',
        flag: 'map.pins.collectiblesOrItems',
        read: s => s.map.pins.collectiblesOrItems,
    },
    { id: 'missions.showOnMap', flag: 'map.pins.objectives', read: s => s.map.pins.objectives },
    {
        id: 'map.pointsOfInterest',
        flag: 'map.pins.pointsOfInterest',
        read: s => s.map.pins.pointsOfInterest,
    },
    {
        id: 'map.clearsFound',
        flag: 'map.pins.autoHideCollected',
        read: s => s.map.pins.autoHideCollected,
    },
    { id: 'map.notes', flag: 'map.pins.customNotes', read: s => s.map.pins.customNotes },
    { id: 'map.routes', flag: 'map.pins.wayfinding', read: s => s.map.pins.wayfinding },
    {
        id: 'items.equipment',
        flag: 'panels.inventory.equipment',
        read: s => s.panels.inventory.equipment,
    },
    {
        id: 'items.counts',
        flag: 'panels.inventory.counters',
        read: s => s.panels.inventory.counters,
    },
    { id: 'missions.main', flag: 'panels.missions.main', read: s => s.panels.missions.main },
    { id: 'missions.side', flag: 'panels.missions.side', read: s => s.panels.missions.side },
    {
        id: 'missions.collectibles',
        flag: 'panels.missions.collectibles',
        read: s => s.panels.missions.collectibles,
    },
    { id: 'missions.timeline', flag: 'panels.timelines', read: s => s.panels.timelines },
    { id: 'chat.knowsYourGame', flag: 'panels.ai.stateFacts', read: s => s.panels.ai.stateFacts },
    { id: 'chat.suggestions', flag: 'panels.ai.chips', read: s => s.panels.ai.chips },
    { id: 'chat.hints', flag: 'panels.ai.curatedHints', read: s => s.panels.ai.curatedHints },
    {
        id: 'map.routes',
        flag: 'panels.ai.wayfindNudges',
        read: s => s.panels.ai.wayfindNudges,
        writes: false,
    },
    {
        id: 'items.carried',
        flag: 'panels.inventory.items',
        read: s => s.panels.inventory.items !== 'none',
    },
];

/** The ids a YAML's flags set to `yes` or `no` (a flag true is `yes`, false is `no`); the rest are
 * not in the YAML and are the caller's to start as `no`. */
export function statesFromFlags(support: GameSupport): Map<string, FeatureValue> {
    const states = new Map<string, FeatureValue>();
    for (const row of LEGACY_FLAGS) {
        if (row.writes !== false) states.set(row.id, row.read(support) ? 'yes' : 'no');
    }
    const items = support.panels.inventory.items;
    if (items === 'partial') states.set('items.carried', 'partial');
    return states;
}

/** `yes` and `partial` are a feature the pack has: the flag the code check compares it with is true. */
const has = (states: ReadonlyMap<string, FeatureValue>, id: string): boolean => {
    const state = states.get(id);
    return state === 'yes' || state === 'partial';
};

/** The old flags the code check compares with the built pack, from the states of the ids. */
export function flagsFromStates(states: ReadonlyMap<string, FeatureValue>): Flags {
    const g = (id: string) => has(states, id);
    return {
        map: {
            /* pan and zoom: every map of the app has them */
            controls: { panZoom: true, rotate2d: g('map.rotate'), tilt3d: g('map.tilt3d') },
            player: {
                position: g('map.playerPosition'),
                heading: g('map.playerHeading'),
                roomOrFloor: g('map.floors'),
            },
            pins: {
                exits: g('map.exits'),
                collectiblesOrItems: g('map.items'),
                objectives: g('missions.showOnMap'),
                pointsOfInterest: g('map.pointsOfInterest'),
                autoHideCollected: g('map.clearsFound'),
                customNotes: g('map.notes'),
                wayfinding: g('map.routes'),
            },
        },
        panels: {
            inventory: {
                items: itemsWord(states.get('items.carried')),
                equipment: g('items.equipment'),
                counters: g('items.counts'),
                icons: 'none',
            },
            missions: {
                main: g('missions.main'),
                side: g('missions.side'),
                collectibles: g('missions.collectibles'),
            },
            timelines: g('missions.timeline'),
            ai: {
                stateFacts: g('chat.knowsYourGame'),
                chips: g('chat.suggestions'),
                curatedHints: g('chat.hints'),
                wayfindNudges: g('map.routes'),
            },
        },
    };
}

function itemsWord(state: FeatureValue | undefined): 'full' | 'partial' | 'none' {
    if (state === 'yes') return 'full';
    return state === 'partial' ? 'partial' : 'none';
}

export type PinFlag = keyof GameSupport['map']['pins'];

/* the id each pin flag is, as in the rows above; a test holds the two lists together */
const PIN_FEATURE_IDS: Record<PinFlag, string> = {
    exits: 'map.exits',
    collectiblesOrItems: 'map.items',
    objectives: 'missions.showOnMap',
    pointsOfInterest: 'map.pointsOfInterest',
    autoHideCollected: 'map.clearsFound',
    customNotes: 'map.notes',
    wayfinding: 'map.routes',
};

const isPinFlag = (key: string): key is PinFlag => key in PIN_FEATURE_IDS;

/** The pin flags whose feature the record marks `partial`: `flagsFromStates` makes them true like a
 * `yes`, and the README's table says which is which (SUPPORT-67). */
export function partialPinFlags(file: {
    features: Readonly<Record<string, { state: FeatureValue }>>;
}): ReadonlySet<PinFlag> {
    const flags = new Set<PinFlag>();
    for (const [flag, id] of Object.entries(PIN_FEATURE_IDS)) {
        if (isPinFlag(flag) && file.features[id]?.state === 'partial') flags.add(flag);
    }
    return flags;
}
