/*
 * The feature list of a game's support record (docs/specs/game-support.md, SUPPORT-22): every
 * feature is its own entry, and its label, group and place in the order live here once, never in a
 * game's file. A new feature of the app adds an entry here, and every game's record then needs it.
 */

export const FEATURE_VALUES = ['yes', 'partial', 'no', 'na'] as const;
export type FeatureValue = (typeof FEATURE_VALUES)[number];

export const FEATURE_GROUPS = ['map', 'items', 'missions', 'ref', 'chat'] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

/** What a group is called where a player reads it. */
export const GROUP_LABEL: Record<FeatureGroup, string> = {
    map: 'Map',
    items: 'Items',
    missions: 'Missions',
    ref: 'Manual',
    chat: 'Chat',
};

/** The Map's four parts, in the order a list shows them; they are scored together as one group. */
export const MAP_SUBGROUPS = ['looks', 'live', 'actors', 'places'] as const;
export type MapSubgroup = (typeof MAP_SUBGROUPS)[number];

export const MAP_SUBGROUP_LABEL: Record<MapSubgroup, string> = {
    looks: 'How it looks',
    live: 'Live',
    actors: 'Enemies and people',
    places: 'Places',
};

export interface FeatureDef {
    id: string;
    /** what a player reads in the popup and the gap table */
    label: string;
    group: FeatureGroup;
    subgroup?: MapSubgroup;
    /** true: the check tells the record's word from the built pack or map (and fails when they
     * disagree). false: nothing in the code can tell, so a `yes` needs a `seen` naming the test or
     * the run that showed it. */
    readFromPack: boolean;
    /** the app gives every game this alike: the sdk fills it in as `yes`, a file may not say otherwise */
    appGives?: true;
}

const map = (
    subgroup: MapSubgroup,
    id: string,
    label: string,
    readFromPack = false,
): FeatureDef => ({
    id: `map.${id}`,
    label,
    group: 'map',
    subgroup,
    readFromPack,
});
const other = (
    group: Exclude<FeatureGroup, 'map'>,
    id: string,
    label: string,
    readFromPack = false,
): FeatureDef => ({
    id: `${group}.${id}`,
    label,
    group,
    readFromPack,
});

/** All 66 features, in the order a list or table shows them. */
export const FEATURE_LIST = [
    map('looks', 'render', 'Picture of the rooms'),
    map('looks', 'outline', 'Outline map'),
    map('looks', 'hybrid', 'Outline over the picture'),
    map('looks', 'tilt3d', '3D tilt', true),
    map('looks', 'rotate', 'Rotate'),
    map('looks', 'heightShading', 'Height shading'),
    map('looks', 'floors', 'Switch floors'),
    map('looks', 'floorNames', 'Floor names as in the game'),
    map('looks', 'floorsBelow', 'Other floors shown faintly'),
    map('looks', 'wholeMap', 'Whole map'),
    map('looks', 'everyArea', 'Every area'),
    map('live', 'playerPosition', 'Player position'),
    map('live', 'playerHeading', 'Player heading'),
    { ...map('live', 'follow', 'Follows the player'), appGives: true },
    map('live', 'fogOfWar', 'Fog of war'),
    map('live', 'secretAreasHidden', 'Secret areas hidden until found'),
    map('actors', 'enemies', 'Enemies'),
    map('actors', 'enemyPictures', 'Enemy pictures'),
    map('actors', 'enemyHealthBars', 'Enemy health bars'),
    map('actors', 'enemyTips', 'How to beat each enemy'),
    map('actors', 'bosses', 'Bosses'),
    map('actors', 'bossTips', 'How to beat each boss'),
    map('actors', 'people', 'People'),
    map('actors', 'rivals', 'Rivals and other players'),
    map('places', 'items', 'Items and collectibles'),
    map('places', 'exits', 'Exits'),
    map('places', 'stairLinks', 'Tap a stair to change floor'),
    map('places', 'pointsOfInterest', 'Points of interest'),
    map('places', 'clearsFound', 'Found things cleared'),
    map('places', 'nextMarked', 'Where to go next marked'),
    map('places', 'routes', 'Routes'),
    { ...map('places', 'notes', 'Your own notes'), appGives: true },
    other('items', 'carried', 'Items carried', true),
    other('items', 'equipment', 'Equipment'),
    other('items', 'counts', 'Counts'),
    other('items', 'vitals', 'Vitals'),
    other('items', 'level', 'Level and experience'),
    other('items', 'gamePictures', "The game's own pictures"),
    other('items', 'details', 'Tap an item for what it does'),
    other('items', 'whereToFind', 'Where to find each item'),
    other('items', 'showOnMap', 'Show an item on the map'),
    other('missions', 'main', 'Main missions', true),
    other('missions', 'walkthrough', 'Step-by-step walkthrough'),
    other('missions', 'side', 'Side missions', true),
    other('missions', 'optionalBosses', 'Optional bosses'),
    other('missions', 'requirements', 'What you need first'),
    other('missions', 'collectibles', 'Collectibles', true),
    other('missions', 'showOnMap', 'Show a mission on the map'),
    other('missions', 'timeline', 'Timeline or best results', true),
    other('ref', 'controls', 'Controls'),
    other('ref', 'controllerPicture', 'Controls on a picture of the controller'),
    other('ref', 'onScreen', "What's on screen"),
    other('ref', 'howToPlay', 'How to play'),
    other('ref', 'moves', 'Moves, spells or songs'),
    other('ref', 'moveButtons', 'Buttons for each move'),
    other('ref', 'enemies', 'Enemies'),
    other('ref', 'enemyPictures', 'Enemy pictures'),
    other('ref', 'enemyWeaknesses', 'Enemy weaknesses'),
    other('ref', 'enemyFilters', 'Enemy filters'),
    other('ref', 'storySoFar', 'The story so far'),
    other('ref', 'backstory', 'Backstory'),
    other('ref', 'people', 'People'),
    other('ref', 'fillsInAsYouPlay', 'Fills in as you play'),
    other('chat', 'knowsYourGame', 'Knows your game'),
    other('chat', 'suggestions', 'Suggested questions', true),
    other('chat', 'hints', 'Written hints'),
] as const satisfies readonly FeatureDef[];

export type FeatureId = (typeof FEATURE_LIST)[number]['id'];

export const FEATURE_IDS: readonly string[] = FEATURE_LIST.map(f => f.id);

/** The ids the app marks `yes` in every game, so a builder can't mark them otherwise: the ones the
 * sdk fills in (`appGives`) and `map.rotate`, the two-finger turn, which is the app's gesture
 * whatever the game (#1284 step 2; a file's `no` there is a note until a later step refuses it). */
export const APP_GIVES_IDS: readonly string[] = [
    ...FEATURE_LIST.filter(f => 'appGives' in f).map(f => f.id),
    'map.rotate',
];

/** The features no pack can tell: a `yes` for any of these names what showed it. */
export const IDS_NOT_READ_FROM_PACK: readonly string[] = FEATURE_LIST.filter(
    f => !f.readFromPack,
).map(f => f.id);

export interface FeatureEntry {
    id: string;
    label: string;
    group: FeatureGroup;
    subgroup?: MapSubgroup;
    state: FeatureValue;
    note?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

const isValue = (v: unknown): v is FeatureValue => FEATURE_VALUES.some(value => value === v);

/** The features a record marks, in list order. An id a record lacks is not skipped: the schema
 * refuses such a record, so here there is none; it reads as `no` for a record built by hand. */
export function featureEntries(record: { features: unknown }): FeatureEntry[] {
    const features = isRecord(record.features) ? record.features : {};
    return FEATURE_LIST.map(def => {
        const entry = features[def.id];
        const state = isRecord(entry) && isValue(entry.state) ? entry.state : 'no';
        const note = isRecord(entry) && typeof entry.note === 'string' ? entry.note : undefined;
        const base: FeatureEntry = { id: def.id, label: def.label, group: def.group, state };
        const sub = 'subgroup' in def ? { subgroup: def.subgroup } : {};
        return { ...base, ...sub, ...(note !== undefined ? { note } : {}) };
    });
}
