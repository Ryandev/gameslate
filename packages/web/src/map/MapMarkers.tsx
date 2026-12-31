import type { RefObject } from 'react';
import {
    actorLabelToSlug,
    effectiveLandmarkKind,
    findPinIcon,
    goalPinMarked,
    type CustomMapPin,
    type PlacedActor,
    type GameState,
    type MapLandmark,
    type NextGoal,
    type PinCategory,
    type PinRule,
} from '@mabelguide/sdk';
import { mapPercent, projectWorldToMap3D, type MapView3D } from './map-projection.js';
import { autoDoneWord, isStillAPlace } from './pinDone.js';
import { MapPinButton, NotePin, noteLandmark, pinLabel, pinNumber } from './MapPins.js';
import type { NextPin } from './next-pin.js';
import { LiveActors } from './MapLiveActors.js';
import { actorNotesKey } from '../notes/actorNotes.js';
import type { NoteDraft } from '../notes/note-draft.js';
import { glyphFor } from './map-glyphs.js';
import { bossNotesKeys, foughtBossPins } from './bossPins.js';
import { clearOfPins, clusterPins, type PlacedCluster } from './map-clusters.js';
import { spreadNumbered, type NumberedSpread } from './numbered-pins.js';
import { MapPlaceNames } from './MapPlaceNames.js';
import { PartnerPins } from '../MapPartners.js';
import type { PartnerOnMap } from '../partners.js';
import type { ImageExt } from '../widgets/common.js';
import type { MapPanelProps } from './map-types.js';

/*
 * Everything placed on the map viewport above the base map: the layer's place names, live actors,
 * registry pins, the player's notes (and the one being written), and the player marker (moved by
 * the animation loop).
 */

/** Locally extracted art for the map, by kind; absent until `extract-assets` has run. */
export interface LocalPinArt {
    gameId: string | null | undefined;
    actors: Set<string> | undefined;
    icons: Set<string> | undefined;
    /** the game's image format, which its actors' and icons' pictures share (ITEMS-47) */
    imageExt: ImageExt;
    gameState: GameState | null;
    pinRules: readonly PinRule[];
    /** the objectives active here: a pin that needs one is called by its numbered label (MAP-108) */
    activeObjectives: MapPanelProps['activeObjectives'];
    /** the player's actor notes: an actor that names its own entry draws that entry's picture (MAP-457) */
    actorNotes: MapPanelProps['actorNotes'];
}

/** The map panel's extracted art, for the pins */
export const localPinArt = (
    p: Pick<
        MapPanelProps,
        | 'gameId'
        | 'localActors'
        | 'localIcons'
        | 'localImageExt'
        | 'pinRules'
        | 'activeObjectives'
        | 'actorNotes'
    >,
    gameState: GameState | null,
): LocalPinArt => ({
    gameId: p.gameId,
    actors: p.localActors,
    icons: p.localIcons,
    imageExt: p.localImageExt,
    gameState,
    pinRules: p.pinRules,
    activeObjectives: p.activeObjectives,
    actorNotes: p.actorNotes,
});

type TokenPin = { id: string; kind: string; label: string; notes?: string; category?: string };

/* The built actor picture of a pin: the one kept under its entry's key or its name's (MAP-457), else
 * the one its entry gives as its `picture`, as its card draws (MAP-632). A boss's pin of two bosses
 * has two on its card and room for neither here. */
function findActorPicture(art: LocalPinArt, pin: TokenPin): string | undefined {
    const notes = art.actorNotes ?? {};
    const isActor = pin.kind === 'enemy' || pin.kind === 'npc';
    const own = isActor ? actorNotesKey(notes, pin) : undefined;
    const slug = own ?? actorLabelToSlug(pin.label);
    if (art.actors?.has(slug)) return slug;
    const keys = own === undefined ? bossNotesKeys(notes, pin) : [own];
    const [key] = keys;
    const picture = key !== undefined && keys.length === 1 ? notes[key]?.picture : undefined;
    return picture !== undefined && art.actors?.has(picture) ? picture : undefined;
}

/** A pin's token image: the actor's model render, else the pack's icon for it, else none. */
export function pinTokenUrl(art: LocalPinArt, pin: TokenPin): string | null {
    if (!art.gameId) return null;
    const actor = findActorPicture(art, pin);
    if (actor !== undefined) return `/local-assets/${art.gameId}/actors/${actor}.${art.imageExt}`;
    const icon = art.gameState ? findPinIcon(pin, art.pinRules, art.gameState) : undefined;
    if (icon && art.icons?.has(icon))
        return `/local-assets/${art.gameId}/icons/${icon}.${art.imageExt}`;
    return null;
}

const pct = mapPercent;

const pointOf = (lm: MapLandmark, view: MapView3D) =>
    projectWorldToMap3D(view, {
        x: lm.world[0],
        y: lm.world[1],
        z: lm.world[2],
        headingDeg: 0,
    });

/** A registry pin, placed by projecting its world position. */
function LandmarkPin(props: {
    lm: MapLandmark;
    view: MapView3D;
    art: LocalPinArt;
    categories: readonly PinCategory[];
    isSpotlighted: boolean;
    isOpen: boolean;
    /** the pin NEXT names (MAP-388) */
    next: NextPin | undefined;
    here?: boolean;
    lit?: boolean;
    onCard?: (() => void) | undefined;
    done: { done: boolean; auto: boolean; manual: boolean };
    onOpen: (lm: MapLandmark) => void;
    /** a boss pin whose boss is live (MAP-366) */
    fought: readonly string[] | undefined;
    /** a "?" pin: no picture or glyph that could say what it is (SPOILERS-12) */
    unseen: boolean;
    /** where it is drawn when that isn't its own point (MAP-514) */
    drawnAt: { u: number; v: number } | undefined;
}) {
    const { lm, view, unseen } = props;
    const p = props.drawnAt ?? pointOf(lm, view);
    if ('behindCamera' in p && p.behindCamera) return null;
    const kind = effectiveLandmarkKind(lm);
    return (
        <MapPinButton
            lm={lm}
            label={pinLabel(lm, props.art.activeObjectives)}
            objective={pinNumber(lm, props.art.activeObjectives)}
            kind={kind}
            left={`${((p.u / view.vbW) * 100).toFixed(2)}%`}
            top={`${((p.v / view.vbH) * 100).toFixed(2)}%`}
            tokenUrl={unseen ? null : pinTokenUrl(props.art, { ...lm, kind })}
            isSpotlighted={props.isSpotlighted}
            isOpen={props.isOpen}
            next={props.next}
            here={props.here}
            lit={props.lit}
            onCard={props.onCard}
            done={props.done}
            doneWord={autoDoneWord(props.categories, lm)}
            stillAPlace={isStillAPlace(props.categories, lm)}
            onOpen={props.onOpen}
            glyph={unseen ? null : glyphFor(lm, kind, props.categories)}
            fought={unseen ? undefined : props.fought}
        />
    );
}

/* Pins that are never grouped, and draw above the rest. */
const PRIORITY_GLYPHS = new Set(['secret', 'key']);
const PRIORITY_KINDS = new Set(['entry', 'exit', 'objective']);

/* A bubble's centre keeps this share of the group radius (40 px) from a kept pin: 30 px, its
 * own radius (13 px) and a token's with padding (17 px). */
const BUBBLE_CLEARANCE_OF_RADIUS = 0.75;

/* zoomed in, every pin is on its own point */
const NO_SPREAD: NumberedSpread = { drawnAt: new Map(), numbers: [] };

/** Grouping pins at overview zoom: the radius in viewBox units, and what a tap on a group does. */
export interface PinGrouping {
    radius: number;
    onZoomTo: (u: number, v: number) => void;
}

/**
 * The pins to draw one by one (priority pins last, so they sit on top) and the groups the rest
 * fall into at this zoom (none without `grouping`).
 */
export function layoutLandmarks({
    landmarks,
    view,
    categories,
    isSpotlit,
    grouping,
    nextId,
    nextGoal,
    placeMarks,
    art,
}: {
    landmarks: readonly MapLandmark[];
    view: MapView3D;
    categories: readonly PinCategory[];
    isSpotlit: (lm: MapLandmark) => boolean;
    grouping: Pick<PinGrouping, 'radius'> | null;
    /** the pin NEXT names: never in a group (MAP-390) */
    nextId?: string;
    /** a pin that stands for the goal NEXT names is never in a group either (MAP-442) */
    nextGoal?: NextGoal | null;
    /** the pins that open places: Next's and the player's (MAP-502, MAP-504); a pin that opens a
     * place is never in a group itself (MAP-510) */
    placeMarks?: PlaceMarks;
    /** whose numbers the pins carry (MAP-512) */
    art: Pick<LocalPinArt, 'activeObjectives'>;
}): {
    singles: MapLandmark[];
    clusters: PlacedCluster[];
    /** where a numbered pin is drawn off its own point (MAP-514) */
    drawnAt: NumberedSpread['drawnAt'];
} {
    const isPriority = (lm: MapLandmark) => {
        const kind = effectiveLandmarkKind(lm);
        const glyph = glyphFor(lm, kind, categories)?.glyph;
        return (
            isSpotlit(lm) ||
            lm.opensPlace !== undefined ||
            isNextPin(lm, { nextPinId: nextId, nextGoal, placeMarks }) ||
            PRIORITY_KINDS.has(kind) ||
            (glyph !== undefined && PRIORITY_GLYPHS.has(glyph))
        );
    };
    /* MAP-549: a place behind its floor's camera is not drawn */
    const points = landmarks.flatMap(lm => {
        const p = pointOf(lm, view);
        return p.behindCamera ? [] : [{ lm, id: lm.id, u: p.u, v: p.v, keep: isPriority(lm) }];
    });
    const groups = grouping ? clusterPins(points, grouping.radius) : [];
    const grouped = new Set(groups.flatMap(c => c.ids));
    const shown = points.filter(p => !grouped.has(p.id));
    /* the spotlight and a route end at the true point, so a pin they mark stays on it */
    const { drawnAt, numbers } = grouping
        ? spreadNumbered(
              shown.map(p => ({ ...p, fixed: isSpotlit(p.lm) })),
              art.activeObjectives,
              grouping.radius,
          )
        : NO_SPREAD;
    const kept = shown.filter(p => p.keep).map(p => drawnAt.get(p.id) ?? p);
    const clusters = grouping
        ? clearOfPins(groups, [...kept, ...numbers], grouping.radius * BUBBLE_CLEARANCE_OF_RADIUS)
        : [];
    const singles = [...shown.filter(p => !p.keep), ...shown.filter(p => p.keep)].map(p => p.lm);
    return { singles, clusters, drawnAt };
}

/** A group of nearby pins at overview zoom: its count; a tap zooms in on its members' centroid. */
function ClusterBubble(props: {
    cluster: PlacedCluster;
    view: MapView3D;
    onZoomTo: PinGrouping['onZoomTo'];
}) {
    const { cluster, view } = props;
    const n = cluster.ids.length;
    return (
        <button
            type="button"
            className="map-cluster"
            data-count={n}
            aria-label={`${n} pins here: zoom in`}
            style={{ left: pct(cluster.drawn.u, view.vbW), top: pct(cluster.drawn.v, view.vbH) }}
            onClick={() => props.onZoomTo(cluster.u, cluster.v)}
        >
            {n}
        </button>
    );
}

/** The player: a compass arrow, positioned every frame by the animation loop. */
function PlayerPin({ pinRef }: { pinRef: RefObject<HTMLDivElement | null> }) {
    return (
        <div ref={pinRef} className="player-pin" style={{ opacity: 0 }}>
            <svg viewBox="0 0 28 28" width="26" height="26">
                <circle cx="14" cy="14" r="12" fill="rgba(200, 62, 43, 0.16)" />
                <polygon
                    points="14,2 23,23 14,18 5,23"
                    fill="#C83E2B"
                    stroke="#FCFBF8"
                    strokeWidth="2"
                />
            </svg>
        </div>
    );
}

/** The player's own notes on this floor. */
function NotePins(props: {
    notes: readonly CustomMapPin[];
    view: MapView3D;
    isSpotlit: (lm: MapLandmark) => boolean;
    openId?: string;
    doneState: (lm: MapLandmark) => { done: boolean };
    onOpen: (lm: MapLandmark, note: CustomMapPin) => void;
}) {
    return props.notes.map(cp => {
        const lm = noteLandmark(cp);
        return (
            <NotePin
                key={cp.id}
                note={cp}
                view={props.view}
                isSpotlighted={props.isSpotlit(lm)}
                isOpen={cp.id === props.openId}
                done={props.doneState(lm).done}
                onOpen={props.onOpen}
            />
        );
    });
}

/** What the pins that open places mark: where Next's step is, and where the player is. */
export interface PlaceMarks {
    next: (lm: MapLandmark) => boolean;
    here: (lm: MapLandmark) => boolean;
    /** the exit back to the place just left, for a moment (MAP-519) */
    lit?: (lm: MapLandmark) => boolean;
    /** a pin whose tap goes elsewhere (MAP-518): what a long press or right click opens */
    card?: (lm: MapLandmark) => (() => void) | undefined;
    /** whether the level lets this place be marked or opened (`placeReached`) */
    reached: (placeId: string) => boolean;
    /** whether "Open map" is offered for this place (`placeOpenable`) */
    openable: (placeId: string) => boolean;
}

/** Whether Next marks this pin: the pin of the step on this place, or one standing for its goal. */
const isNextPin = (
    lm: MapLandmark,
    p: {
        nextPinId?: string | undefined;
        nextGoal?: NextGoal | null | undefined;
        placeMarks?: PlaceMarks | undefined;
    },
): boolean =>
    lm.id === p.nextPinId || goalPinMarked(lm, p.nextGoal) || (p.placeMarks?.next(lm) ?? false);

/** The pins drawn one by one, each knowing whether its boss is live (MAP-366). */
function LandmarkPins(
    props: Pick<
        Parameters<typeof MapMarkers>[0],
        | 'view'
        | 'art'
        | 'categories'
        | 'isSpotlit'
        | 'openId'
        | 'doneState'
        | 'onOpen'
        | 'unseen'
        | 'nextPinId'
        | 'nextGoal'
        | 'placeMarks'
    > & {
        singles: readonly MapLandmark[];
        fought: ReadonlyMap<string, readonly string[]>;
        drawnAt: NumberedSpread['drawnAt'];
    },
) {
    /* a "?" pin is marked "Next" alone: its name is the level's to keep (MAP-392) */
    const nextOf = (lm: MapLandmark): NextPin | undefined =>
        !isNextPin(lm, props) ? undefined : props.unseen.has(lm.id) ? 'unnamed' : 'named';
    return props.singles.map(lm => (
        <LandmarkPin
            key={lm.id}
            lm={lm}
            view={props.view}
            art={props.art}
            categories={props.categories}
            isSpotlighted={props.isSpotlit(lm)}
            isOpen={lm.id === props.openId}
            next={nextOf(lm)}
            here={props.placeMarks?.here(lm)}
            lit={props.placeMarks?.lit?.(lm)}
            onCard={props.placeMarks?.card?.(lm)}
            done={props.doneState(lm)}
            onOpen={props.onOpen}
            fought={props.fought.get(lm.id)}
            unseen={props.unseen.has(lm.id)}
            drawnAt={props.drawnAt.get(lm.id)}
        />
    ));
}

export function MapMarkers(props: {
    view: MapView3D;
    npcs: readonly PlacedActor[];
    enemies: readonly PlacedActor[];
    /** co-op partners on this floor (COOP-05) */
    partners: readonly PartnerOnMap[];
    landmarks: readonly MapLandmark[];
    notes: readonly CustomMapPin[];
    /** the note being written, when it is on this floor (`draftOnFloor`) */
    noteDraft: NoteDraft | null;
    art: LocalPinArt;
    /** the pack's pin categories (their glyphs) */
    categories: readonly PinCategory[];
    isSpotlit: (lm: MapLandmark) => boolean;
    /** the id of the pin whose card is open, if any (MAP-372) */
    openId?: string;
    doneState: (lm: MapLandmark) => { done: boolean; auto: boolean; manual: boolean };
    onOpen: (lm: MapLandmark, note?: CustomMapPin) => void;
    playerPinRef: RefObject<HTMLDivElement | null>;
    /** null: every pin drawn on its own (zoomed in) */
    grouping: PinGrouping | null;
    /** the "?" pins' ids (SPOILERS-12) */
    unseen: ReadonlySet<string>;
    /** whether the layer's place names are drawn: Map Options' "Area names" (MAP-33) */
    placeNames: boolean;
    /** the pin NEXT names, where the Map is to mark it (MAP-388): none when the switch is off */
    nextPinId?: string;
    /** what NEXT names, for the pins that stand for a goal (MAP-442); none: none is marked */
    nextGoal?: NextGoal | null;
    placeMarks?: PlaceMarks;
    /** the live actors that carry the mark where a pin of Next's is left out for them (MAP-399, MAP-597) */
    nextActorIds?: ReadonlySet<string>;
}) {
    const { view, art, onOpen, noteDraft, grouping } = props;
    const { singles, clusters, drawnAt } = layoutLandmarks({ ...props, nextId: props.nextPinId });
    const fought = foughtBossPins(singles, props.enemies, view);
    const token = (id: string, kind: string, label: string, notes?: string) =>
        pinTokenUrl(art, { id, kind, label, notes });
    return (
        <>
            {props.placeNames && <MapPlaceNames view={view} />}
            <LiveActors
                npcs={props.npcs}
                enemies={props.enemies}
                nextActorIds={props.nextActorIds}
                view={view}
                token={token}
                onOpen={onOpen}
                openId={props.openId}
            />
            {grouping &&
                clusters.map(c => (
                    <ClusterBubble
                        key={c.ids[0]}
                        cluster={c}
                        view={view}
                        onZoomTo={grouping.onZoomTo}
                    />
                ))}
            <LandmarkPins
                {...props}
                singles={singles}
                drawnAt={drawnAt}
                view={view}
                art={art}
                fought={fought}
                onOpen={onOpen}
            />

            <NotePins
                notes={props.notes}
                view={view}
                isSpotlit={props.isSpotlit}
                openId={props.openId}
                doneState={props.doneState}
                onOpen={onOpen}
            />

            {/* Where the note being written will go */}
            {noteDraft && (
                <div
                    className="custom-pin-preview"
                    style={{ left: pct(noteDraft.u, view.vbW), top: pct(noteDraft.v, view.vbH) }}
                />
            )}

            <PartnerPins partners={props.partners} view={view} />
            <PlayerPin pinRef={props.playerPinRef} />
        </>
    );
}
