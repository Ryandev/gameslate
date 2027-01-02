import { createEvaluationContext, goalPinMarked } from '@mabelguide/sdk';
import type {
    Catalogue,
    GameState,
    MapLandmark,
    NextGoal,
    ReferenceEntry,
    RowPin,
    SpoilerLevel,
    WalkthroughStep,
} from '@mabelguide/sdk';
import type { LocationMap } from '../chat/nudge.js';
import { isLandmarkHidden } from '../ai/llm.js';
import { mapPieceKeptBack } from '../spoilers/mapPiece.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import type { ActorNotes } from '../notes/actorNotes.js';
import { makeIconUrl, type ImageExt } from '../widgets/common.js';
import type { PlacePicture, StepArt } from '../widgets/step-art.js';
import { drawnPinOnMap, drawnPinWhere, type DrawnPinRules } from './drawn-pin.js';
import { pinPlaceOf, stepArtFor, subjectsOf, type Shows, type StepArtDeps } from './step-art.js';

/** ITEMS-102: the stand-in of a step's pin on a map: a pin there whose `goal` names the step's pin */
export interface RingPin {
    /** the place whose map the stand-in is on */
    placeId: string;
    lm: MapLandmark;
    /** it is on the map being shown: route to it */
    here: boolean;
    /** opens that place's map on it (ITEMS-76), when the player may; null: only its name can be said */
    open: (() => void) | null;
}

/** What the Reference and Walkthrough widgets need from the app, so they stay generic. */
export interface GuideContext {
    /** the in-game icon for a catalogue item, when the player's extracted assets have it */
    iconFor: (itemId: string) => string | null;
    /** a picture by its icon id (a Ref entry's own `icon`), when the player's assets have it */
    iconSrc: (icon: string) => string | null;
    itemLabel: (itemId: string) => string;
    /** the pin on the map the player is on now; null when it's elsewhere or not built */
    pinHere: (pinId: string, locationId: string | undefined) => MapLandmark | null;
    routeTo: (lm: MapLandmark) => void;
    locationName: (locationId: string) => string | undefined;
    /** whether the player is in this location now */
    isHere: (locationId: string) => boolean;
    /** ITEMS-75: how to open the pin on another area's map, wherever the grey text would name the
     * area, when its map has the pin; null (grey text only) otherwise */
    otherArea?: (pinId: string, locationId: string) => (() => void) | null;
    /** ITEMS-102: where a step's pin has a stand-in on a map (the shown map first); null when none */
    ringPin?: (pinId: string, locationId: string) => RingPin | null;
    ask: (prompt: string) => void;
    /** MISSIONS-42 to 44: the picture of a step, the place it is in (the chapter's, when the step
     * names none) and who or what it is about; null when there is none to draw */
    stepArt?: (step: WalkthroughStep, chapterLocationId: string | undefined) => StepArt | null;
    /** SPOILERS-59: whether a step has a picture, said without handing the picture over, for a step
     * whose picture waits for Hint */
    hasStepArt?: (step: WalkthroughStep, chapterLocationId: string | undefined) => boolean;
    /** MISSIONS-51: the built pictures of a `shows` list (a timeline entry's), in order */
    showPictures?: (shows: Shows) => string[];
    /** MISSIONS-59, 62: the piece of map around a row's pin; null when the pin isn't on a built map
     * now, or the level keeps it back there (MISSIONS-61) */
    pinPlace?: (pin: RowPin, row: { scope: SpoilerScope; done: boolean }) => PlacePicture | null;
    /** MISSIONS-61: the items an icon is the picture of */
    itemsWithIcon?: (icon: string) => string[];
    /** the catalogue's item names, picked out in a line of guide text as a game's text box does */
    keyNames: readonly string[];
}

export interface GuideContextDeps {
    catalogue: Catalogue | undefined;
    gameId: string | null;
    localIcons: ReadonlySet<string>;
    imageExt: ImageExt;
    gameState: GameState | null;
    /** the player's spoiler level, for the floors a step's picture may take (MISSIONS-73) */
    level: SpoilerLevel;
    locMap: LocationMap | undefined;
    locationNames:
        Readonly<Record<string, { name?: string; map?: LocationMap } | undefined>> | undefined;
    /** opens the Map on that area's pin (ITEMS-76); absent: no area is opened */
    showInArea?: (locationId: string, lm: MapLandmark, layerId: string) => void;
    /** what Next names, for stand-ins drawn only while it is their goal (MAP-421); null: nothing */
    nextGoal?: NextGoal | null;
    routeTo: (lm: MapLandmark) => void;
    ask: (prompt: string) => void;
    /** what the player's build has made, for a step's picture (MISSIONS-44) */
    art?: {
        rev: string | undefined;
        maps: ReadonlySet<string>;
        actors: Set<string>;
        actorNotes: ActorNotes | null;
    };
}

/* what resolves a `{ mission }` condition; none without a state to read */
const evaluationContextOf = (deps: GuideContextDeps) =>
    deps.catalogue && deps.gameState ? createEvaluationContext(deps.catalogue, deps.gameState) : {};

export function guideContext(deps: GuideContextDeps): GuideContext {
    const items = new Map((deps.catalogue?.items ?? []).map(i => [i.id, i]));
    const iconSrc = makeIconUrl(deps.gameId, deps.localIcons, deps.imageExt);
    const evalCtx = evaluationContextOf(deps);
    /* MAP-381, ITEMS-75: a pin the pack hides now is not there, as on the Map, here or elsewhere */
    const isHidden = (lm: MapLandmark) =>
        isLandmarkHidden(lm, deps.gameState, deps.catalogue?.pinRules ?? []);
    const artDeps = (here: string | undefined): StepArtDeps => ({
        gameId: deps.gameId,
        imageExt: deps.imageExt,
        rev: deps.art?.rev,
        localMaps: deps.art?.maps,
        localActors: deps.art?.actors,
        actorNotes: deps.art?.actorNotes,
        iconFor: id => iconSrc(items.get(id)?.icon),
        iconSrc,
        mapOf: id => (id === here ? deps.locMap : deps.locationNames?.[id ?? '']?.map),
        state: deps.gameState ?? null,
        level: deps.level,
        ctx: evalCtx,
        isHidden,
    });
    const stepArt = (step: WalkthroughStep, chapterLocationId: string | undefined) => {
        const here = deps.gameState?.locationId;
        return stepArtFor(artDeps(here), step, step.locationId ?? chapterLocationId ?? here);
    };
    const { level, gameState: state } = deps;
    const drawnRules = (standsHere: boolean): DrawnPinRules => ({
        isHidden,
        level,
        state,
        ctx: evalCtx,
        standsHere,
    });
    return {
        iconFor: itemId => iconSrc(items.get(itemId)?.icon),
        iconSrc,
        itemLabel: itemId => items.get(itemId)?.label ?? itemId,
        pinHere: (pinId, locationId) => {
            const here = deps.gameState?.locationId;
            if (!deps.locMap || (locationId !== undefined && locationId !== here)) return null;
            return drawnPinOnMap(deps.locMap, pinId, drawnRules(true))?.lm ?? null;
        },
        otherArea: (pinId, locationId) => {
            const area = deps.locationNames?.[locationId];
            const { showInArea } = deps;
            if (!showInArea || !area?.map || !area.name) return null;
            if (deps.gameState?.locationId === locationId) return null;
            const found = drawnPinOnMap(area.map, pinId, drawnRules(false));
            if (!found) return null;
            return () => showInArea(locationId, found.lm, found.layerId);
        },
        ringPin: (pinId, locationId) => ringPinOf(deps, drawnRules, { pinId, locationId }),
        routeTo: deps.routeTo,
        locationName: id => deps.locationNames?.[id]?.name,
        isHere: id => deps.gameState?.locationId === id,
        ask: deps.ask,
        stepArt,
        hasStepArt: (step, chapterLocationId) => stepArt(step, chapterLocationId) !== null,
        showPictures: shows => subjectsOf(artDeps(deps.gameState?.locationId), shows),
        pinPlace: (pin, { scope, done }) =>
            pinPlaceOf(
                artDeps(deps.gameState?.locationId),
                pin,
                (lm, layer) =>
                    isHidden(lm) ||
                    mapPieceKeptBack(
                        { lm, layer, locationId: pin.locationId },
                        {
                            scope,
                            done,
                            state: deps.gameState,
                            pinRules: deps.catalogue?.pinRules ?? [],
                            ctx: evalCtx,
                        },
                    ),
            ),
        itemsWithIcon: icon => [...items.values()].filter(i => i.icon === icon).map(i => i.id),
        keyNames: (deps.catalogue?.items ?? []).map(i => i.label),
    };
}

/**
 * ITEMS-102: the pin whose `goal` names the step's pin, drawn now: on the map shown first, else on
 * the first other place's map that has it.
 */
function ringPinOf(
    deps: GuideContextDeps,
    rulesFor: (standsHere: boolean) => DrawnPinRules,
    step: { pinId: string; locationId: string },
): RingPin | null {
    /* a ring pin is drawn as any pin is: not hidden, on a floor the Map lists (ITEMS-110) */
    const standsIn = (lm: MapLandmark) =>
        lm.goal?.locationId === step.locationId &&
        lm.goal.pinId === step.pinId &&
        goalPinMarked(lm, deps.nextGoal);
    const here = deps.gameState?.locationId;
    const onShown = deps.locMap && drawnPinWhere(deps.locMap, rulesFor(true), standsIn);
    if (here !== undefined && onShown) {
        return { placeId: here, lm: onShown.lm, here: true, open: null };
    }
    for (const [placeId, area] of Object.entries(deps.locationNames ?? {})) {
        /* a map with no name can neither be opened from here nor named: the next one may be */
        if (placeId === here || !area?.name || !area.map) continue;
        const found = drawnPinWhere(area.map, rulesFor(false), standsIn);
        if (!found) continue;
        const { showInArea } = deps;
        const open = showInArea ? () => showInArea(placeId, found.lm, found.layerId) : null;
        return { placeId, lm: found.lm, here: false, open };
    }
    return null;
}

/** A Ref entry's picture: its item's, else its own `icon`; an item's wins even when the player's
 * assets lack it, as the schema says (QUEST-08). */
export function entryIconSrc(
    guide: GuideContext,
    entry: Pick<ReferenceEntry, 'item' | 'icon'>,
): string | null {
    if (entry.item !== undefined) return guide.iconFor(entry.item);
    return entry.icon === undefined ? null : guide.iconSrc(entry.icon);
}
