import { actorLabelToSlug } from '../../map/actor-slug.js';
import { BOSS_CATEGORY, findPinPicture, hasBossPicture } from '../../map/pin-picture.js';
import type { Condition } from '../../condition.js';
import { pinRuleMatchesAt } from '../../map/pins.js';
import { effectiveLandmarkKind, type LandmarkKind, type MapLandmark } from '../../registry.js';
import {
    tally,
    tallyNames,
    type BuiltGame,
    type FoundCounts,
    type FullCountInput,
} from './count-input.js';

/* The Map's features that its pins settle (SUPPORT-50). */

interface PlacedPin {
    pin: MapLandmark;
    floor: string;
    kind: LandmarkKind;
    /** the place it is drawn in; undefined on a floor every place shares */
    place: string | undefined;
    placeName: string | undefined;
}

/* every floor of the build, a shared one once */
const floorsOf = (built: BuiltGame) => [
    ...Object.values(built.locations).flatMap(({ map }) => map?.layers ?? []),
    ...built.sharedLayers,
];

/** The ids of every pin a built map holds. */
export const builtPinIds = (built: BuiltGame): ReadonlySet<string> =>
    new Set(floorsOf(built).flatMap(layer => layer.landmarks.map(pin => pin.id)));

/** The first mark of an enemy on a built map. */
export const findEnemyPin = (built: BuiltGame): MapLandmark | undefined =>
    floorsOf(built)
        .flatMap(layer => layer.landmarks)
        .find(pin => effectiveLandmarkKind(pin) === 'enemy');

/* every pin once: a floor drawn in several places repeats its own */
function pinsOf(built: BuiltGame): PlacedPin[] {
    const seen = new Map<string, PlacedPin>();
    const add = (pin: MapLandmark, floor: string, place?: string, placeName?: string) => {
        const key = `${floor}\n${pin.id}`;
        /* a goal's mark stands for the step, beside the thing's own */
        if (pin.goal === undefined && !seen.has(key))
            seen.set(key, { pin, floor, kind: effectiveLandmarkKind(pin), place, placeName });
    };
    for (const [place, { map, name }] of Object.entries(built.locations))
        for (const layer of map?.layers ?? [])
            for (const pin of layer.landmarks) add(pin, layer.id, place, name);
    for (const layer of built.sharedLayers) for (const pin of layer.landmarks) add(pin, layer.id);
    return [...seen.values()];
}

const sameCondition = (first: Condition, second: Condition): boolean =>
    JSON.stringify(first) === JSON.stringify(second);
const shutOutBy = (first: Condition, second: Condition): boolean =>
    ('not' in first && sameCondition(first.not, second)) ||
    ('not' in second && sameCondition(second.not, first));

/* What a person is counted under. Two pins at one spot, one hidden when the other shows (a seller's
   "Shop" before you meet them, their name after), are one person, counted under the name shown after the meeting (the pin whose `hiddenWhen` is the
   `not`), so two sellers who are both "Shop" before it stay two. */
function personName(placed: PlacedPin, all: readonly PlacedPin[]): string {
    const { hiddenWhen } = placed.pin;
    if (hiddenWhen === undefined) return placed.pin.label;
    const twin = all.find(
        other =>
            other.floor === placed.floor &&
            other.pin.world.every((coordinate, axis) => coordinate === placed.pin.world[axis]) &&
            other.pin.hiddenWhen !== undefined &&
            shutOutBy(hiddenWhen, other.pin.hiddenWhen),
    );
    if (twin === undefined) return placed.pin.label;
    /* the name shown after the meeting is the pin that shows once the other is shut out: the `not` */
    return 'not' in hiddenWhen ? placed.pin.label : twin.pin.label;
}

/* a category whose pins are marked with one of these is of things to take, not of doors or levers */
const TAKEN_WORDS: readonly string[] = ['Collected', 'Found'];
const isChest = (label: string): boolean => /^(boss_)?chest$/.test(actorLabelToSlug(label));
/* "Compass Chest" and "Chest (Tonic)" say what is inside; "Chest" and "Large chest" don't */
const PLAIN_CHEST = /^((treasure|big|large|small|wooden|locked)\s+)*chest$/i;
const namesContents = ({ label, holds, context }: MapLandmark): boolean =>
    holds !== undefined || context !== undefined || !PLAIN_CHEST.test(label);

/** What is counted of the Map: nothing without a built map. */
export function countPins({ catalogue, built }: FullCountInput): FoundCounts {
    if (built === undefined) return {};
    const pins = pinsOf(built);
    const { pinRules } = catalogue;
    const categories = new Map((catalogue.pinCategories ?? []).map(c => [c.id, c]));
    const label = (p: PlacedPin) => p.pin.label;
    const where = (p: PlacedPin) =>
        p.placeName === undefined ? label(p) : `${label(p)}, ${p.placeName}`;
    const hasPicture = ({ pin, kind, place }: PlacedPin) =>
        findPinPicture({ ...pin, kind }, built, { pinRules, locationId: place }) !== undefined;
    const isTaken = ({ pin, kind, place }: PlacedPin): boolean => {
        if (kind !== 'poi' && kind !== 'objective') return false;
        const category = pin.category === undefined ? undefined : categories.get(pin.category);
        if (category?.stillAPlace || pin.category === BOSS_CATEGORY) return false;
        if (category && !TAKEN_WORDS.includes(category.doneWord ?? '')) return false;
        return (
            pin.collectedBy !== undefined ||
            pinRules.some(r => r.collectedBy && pinRuleMatchesAt(r, { ...pin, kind }, place))
        );
    };
    const ofKind = (kind: LandmarkKind) => pins.filter(p => p.kind === kind);
    const bosses = pins.filter(p => p.pin.category === BOSS_CATEGORY);
    const people = ofKind('npc');
    const named = (placed: PlacedPin) => personName(placed, people);
    const spots = pins.filter(p => p.kind === 'poi' || p.kind === 'objective');
    return {
        'map.bosses': tallyNames(bosses, label, () => true),
        'map.bossPictures': tallyNames(bosses, label, ({ pin, kind, place }) =>
            hasBossPicture({ ...pin, kind }, built, { pinRules, locationId: place }),
        ),
        'map.people': tallyNames(people, named, () => true),
        'map.peoplePictures': tallyNames(people, named, hasPicture),
        'map.itemPictures': tally(pins.filter(isTaken), where, hasPicture),
        'map.holds': tally(
            pins.filter(p => p.pin.holds !== undefined || isChest(p.pin.label)),
            where,
            p => namesContents(p.pin),
        ),
        'map.tapExit': tally(
            ofKind('exit'),
            where,
            p => (p.pin.opensPlace ?? p.pin.opensFloor ?? p.pin.area ?? p.pin.backTo) !== undefined,
        ),
        'map.pinGroups': tally(
            spots,
            where,
            p => p.pin.category !== undefined && categories.has(p.pin.category),
        ),
    };
}
