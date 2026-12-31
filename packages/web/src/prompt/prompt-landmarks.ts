import {
    effectiveLandmarkKind,
    namesMatcher,
    selectMapLayer,
    type GameManifest,
    type MapLandmark,
    type MapLayer,
    type PinRule,
} from '@mabelguide/sdk';
import { playerWorld } from '../map/room-units.js';
import { getLandmarkDoneState, isDonePlace, isLandmarkHidden, makePinKey } from '../ai/llm.js';
import { inShownCategory, leftOutOfList } from '../map/pinVisibility.js';
import { noteLayer } from '../map/map-focus.js';
import { autoDoneWord } from '../map/pinDone.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';
import { inLayer, pinAsShown, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import { boundedActorText, promptAreaName } from './prompt-names.js';
import { boundedName, fitList, isLongText, isSendableId, PROMPT_LIMITS } from './prompt-limits.js';
import type { SystemPromptParams } from './prompt-params.js';
import { PROMPT_ACTORS_MAX } from './prompt-state.js';

/* The prompt's MAP_LANDMARKS and the player's notes: which pins go, by what name. */

type LocationMap = NonNullable<GameManifest['locations'][string]['map']>;

export interface PromptLandmark {
    id: string;
    label: string;
    kind: string;
    floor: string;
    /** none for a person whose room the floor does not place (MAP-625) */
    coords?: [number, number, number];
    objectiveId?: string;
    note?: string;
    /** the player wrote more than a question carries */
    noteLeftOut?: string;
    /** what the pack says about the spot (which one it is, where, how it's reached) */
    context?: string;
    /** a line of the pin the level gives (SPOILERS-45) */
    holds?: string;
    /** how it connects to other pins: e.g. "Opened by" → a switch's id */
    links?: Array<{ label: string; to: string }>;
    /** the game has marked it done and it's still a place to go: "Opened" (MAP-63) */
    state?: string;
}

/** A pin as the prompt lists it, with what the pack says about it and its links. */
function promptLandmark(lm: MapLandmark, kind: string, floor: string): PromptLandmark {
    return {
        id: lm.id,
        label: lm.label,
        kind,
        floor,
        coords: lm.world,
        ...(lm.requiresObjective ? { objectiveId: lm.requiresObjective } : {}),
        ...(lm.context ? { context: lm.context } : {}),
        ...(lm.holds ? { holds: lm.holds } : {}),
        ...(lm.links?.length ? { links: lm.links } : {}),
    };
}

/* MAP-63: a done pin leaves the list, unless the game ticked it and its category is still a place;
 * a hidden pin leaves it either way */
function doneListing(
    lm: MapLandmark,
    p: SystemPromptParams,
    pinRules: readonly PinRule[],
): 'gone' | 'place' | 'open' {
    const done = getLandmarkDoneState(lm, p.state, p.manualDoneForGame, pinRules);
    if (!done.done) return isLandmarkHidden(lm, p.state, pinRules) ? 'gone' : 'open';
    if (!isDonePlace(lm, done, p.pack?.catalogue.pinCategories)) return 'gone';
    return isLandmarkHidden(lm, p.state, pinRules) ? 'gone' : 'place';
}

/* Pins worth routing to: not calibration or enemies, for an active objective, not done or hidden,
 * not in a category the player hides.
 * Live NPCs are added once per label. */
export function mapLandmarksFor(
    p: SystemPromptParams,
    activeObjSet: Set<string>,
    pinRules: readonly PinRule[],
): { mapLandmarks: PromptLandmark[]; npcsLeftOut: number; unseenPins: number } {
    const { state, manualDoneForGame } = p;
    const loc = p.manifest.locations[state.locationId];
    const mapLandmarks: PromptLandmark[] = [];
    let npcsLeftOut = 0;
    let unseenPins = 0;
    const pinCategories = p.pack?.catalogue.pinCategories;
    const sc = { scope: p.spoilers, state, pinRules, manualDoneForGame, pinCategories };
    if (loc?.map) {
        for (const layer of loc.map.layers) {
            /* SPOILERS-36: a floor the Map leaves out is no name for the model, nor its pins */
            const floorLeftOut = floorWithheld(layer, p.spoilers.level, state);
            for (const lm of layer.landmarks) {
                const kind = effectiveLandmarkKind(lm);
                if (kind === 'calibration' || kind === 'enemy') continue;
                if (leftOutOfList(lm, activeObjSet, p.spoilers.nextGoal)) continue;
                const done = doneListing(lm, p, pinRules);
                if (done === 'gone') continue;
                if (!inShownCategory(lm, p.categoryShown)) continue;
                /* SPOILERS-15: only the pins the map draws by name, their context as it draws it */
                if (
                    floorLeftOut ||
                    pinSpoilerView(lm, state.locationId, inLayer(sc, layer)) !== 'shown'
                ) {
                    unseenPins += 1;
                    continue;
                }
                const listed = promptLandmark(
                    pinAsShown(lm, state.locationId, sc),
                    kind,
                    boundedName(layer.name) ?? '',
                );
                mapLandmarks.push(
                    done === 'place'
                        ? { ...listed, state: autoDoneWord(pinCategories, lm) }
                        : listed,
                );
            }
        }
        npcsLeftOut = addNpcLandmarks(loc.map, p, mapLandmarks);
    }
    return { mapLandmarks, npcsLeftOut, unseenPins };
}

/* A floor's name for the model: none where the Map leaves the floor out (SPOILERS-36). */
function floorNameFor(p: SystemPromptParams, layer: MapLayer | undefined): string {
    if (!layer || floorWithheld(layer, p.spoilers.level, p.state)) return '';
    return boundedName(layer.name) ?? '';
}

/* Live NPCs join the pins once per label (a pin may already name them). Their labels and ids are
 * the plugin's own text, so only a few short ones go (CHAT-08); returns how many were left out. */
function addNpcLandmarks(map: LocationMap, p: SystemPromptParams, into: PromptLandmark[]): number {
    const { state } = p;
    const existingNpcLabels = new Set(
        into.filter(m => m.kind === 'npc').map(m => m.label.toLowerCase()),
    );
    const fits = (text: string) => boundedActorText(text) !== undefined;
    let added = 0;
    let leftOut = 0;
    for (const np of state.npcs ?? []) {
        if (existingNpcLabels.has(np.label.toLowerCase())) continue;
        existingNpcLabels.add(np.label.toLowerCase());
        if (added >= PROMPT_ACTORS_MAX || !fits(np.label) || !fits(np.id)) {
            leftOut += 1;
            continue;
        }
        added += 1;
        const sel = selectMapLayer(
            map,
            { x: np.x, y: np.y, z: np.z, headingDeg: 0, roomId: np.roomId },
            null,
            0,
        );
        const layerMeta = map.layers.find(l => l.id === sel.layerId) ?? map.layers[0];
        /* MAP-625: a person's spot is in their room's units; the pins are in the world */
        const at = playerWorld(map, {
            x: np.x,
            y: np.y,
            z: np.z,
            headingDeg: 0,
            roomId: np.roomId,
        });
        into.push({
            id: np.id,
            label: np.label,
            kind: 'npc',
            floor: floorNameFor(p, layerMeta),
            ...(at ? { coords: [at.x, at.y, at.z] } : {}),
        });
    }
    return leftOut;
}

/** A note of the player's in another area. */
export interface OtherNote {
    location: string;
    label: string;
    note?: string;
    /** the player wrote more than a question carries */
    noteLeftOut?: string;
}

/** The player's own notes: here they join the map pins; elsewhere they're listed by area. */
export function addPlayerNotes(p: SystemPromptParams, mapLandmarks: PromptLandmark[]): OtherNote[] {
    const { manifest, state, customPinsForGame, manualDoneForGame } = p;
    const loc = manifest.locations[state.locationId];
    const otherLocationNotes: OtherNote[] = [];
    if (customPinsForGame && customPinsForGame.length > 0) {
        for (const cp of customPinsForGame) {
            const doneKey = makePinKey(cp.locationId, cp.id);
            if (manualDoneForGame?.has(doneKey)) continue;
            if (cp.locationId === state.locationId) {
                const layerMeta = loc?.map ? noteLayer(cp, loc.map.layers) : undefined;
                /* SPOILERS-36: a note on a floor the Map leaves out doesn't name it */
                const floor = layerMeta ? floorNameFor(p, layerMeta) : cp.layerId;
                mapLandmarks.push({
                    id: cp.id,
                    label: cp.label,
                    kind: 'note',
                    floor,
                    coords: cp.world,
                    ...(cp.note ? { note: cp.note } : {}),
                });
            } else {
                const otherLocName = promptAreaName(manifest, cp.locationId);
                otherLocationNotes.push({
                    location: otherLocName,
                    label: cp.label,
                    ...(cp.note ? { note: cp.note } : {}),
                });
            }
        }
    }
    return otherLocationNotes;
}

/* how many pins the question's own words may bring to the front (CHAT-25) */
const NAMED_MAX = 8;

/* Nearest first, the player's floor before the others; the tapped pin, Next's and those the
 * question names before all of them. */
function nearestFirst(p: SystemPromptParams, pins: readonly PromptLandmark[]): PromptLandmark[] {
    const { state, question = '', focusedLandmark, spoilers } = p;
    const map = p.manifest.locations[state.locationId]?.map;
    const player = state.position;
    /* MAP-624: nearness is in the world the pins are in; none where the room isn't placed */
    const at = playerWorld(map, player);
    const floorId = map && player && selectMapLayer(map, player, null, 0).layerId;
    const floor = floorNameFor(
        p,
        map?.layers.find(l => l.id === floorId),
    );
    const away = ({ coords }: PromptLandmark) => {
        if (!coords) return Infinity;
        return at ? Math.hypot(coords[0] - at.x, coords[1] - at.y, coords[2] - at.z) : 0;
    };
    const byNearness = [...pins].sort(
        (a, b) => Number(b.floor === floor) - Number(a.floor === floor) || away(a) - away(b),
    );
    const goal = spoilers.nextGoal;
    const nextId = goal?.locationId === state.locationId ? goal.pinId : undefined;
    const named = byNearness.filter(pin => namesMatcher([pin.label])(question));
    const first = [
        ...byNearness.filter(pin => pin.id === focusedLandmark?.id),
        ...byNearness.filter(pin => pin.id === nextId),
        ...named.slice(0, NAMED_MAX),
    ];
    return [...new Set([...first, ...byNearness])];
}

const NOTE_LEFT_OUT = 'over the size limit';

/* the player's own text whole, or that it was too long to send */
function boundedNote(note: string | undefined): Pick<PromptLandmark, 'note' | 'noteLeftOut'> {
    if (note === undefined) return {};
    return isLongText(note) ? { noteLeftOut: NOTE_LEFT_OUT } : { note };
}

/** A note elsewhere as it may be sent; none for one whose label is too long. */
export const shortNote = ({ note, ...rest }: OtherNote): OtherNote[] =>
    isLongText(rest.label) ? [] : [{ ...rest, ...boundedNote(note) }];

/** The pins that go, in the order they matter, within the section's limit (CHAT-24, CHAT-25). */
export function landmarksThatFit(p: SystemPromptParams, pins: readonly PromptLandmark[]) {
    const short = nearestFirst(p, pins).flatMap((pin): PromptLandmark[] => {
        const { context, holds, note, links, objectiveId, ...rest } = pin;
        if (isLongText(rest.label) || !isSendableId(rest.id)) return [];
        const sent = links?.filter(l => !isLongText(l.label) && isSendableId(l.to));
        const keep = (key: 'context' | 'holds', text: string | undefined) =>
            text === undefined || isLongText(text) ? {} : { [key]: text };
        return [
            {
                ...rest,
                ...(objectiveId !== undefined && isSendableId(objectiveId) ? { objectiveId } : {}),
                ...(sent?.length ? { links: sent } : {}),
                ...boundedNote(note),
                ...keep('context', context),
                ...keep('holds', holds),
            },
        ];
    });
    return fitList(short, PROMPT_LIMITS.landmarks).kept;
}
