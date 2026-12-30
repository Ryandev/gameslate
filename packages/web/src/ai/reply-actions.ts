import {
    effectiveLandmarkKind,
    selectMapLayer,
    stateWithDrawnActors,
    worldToMapPoint,
    type CustomMapPin,
    type GameManifest,
    type PackData,
    type GameState,
    type MapLandmark,
    type MapTrail,
    type PinRule,
} from '@mabelguide/sdk';
import {
    ASK_TAG_GLOBAL_RE,
    isLandmarkHidden,
    makePinKey,
    nextTier,
    shortenChipText,
    stripTrailTagForDisplay,
    TRAIL_TAG_RE,
    WAYPOINT_TAG_GLOBAL_RE,
    type ReplyAction,
} from './llm.js';
import { playerInRoomUnits } from '../map/room-units.js';
import { chipFor, sentLabel, sentStops, waypointWords } from '../map/route-words.js';
import { inShownCategory, type CategoryShown } from '../map/pinVisibility.js';
import { isSpent, namedItemsLacking, pinShownForReply, replyNamesKept } from './reply-filters.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/*
 * An AI reply turned into what the map and chat show: the route it marks ([[TRAIL:…]], a focused pin,
 * or a pin named in the question) and the buttons under it (Set waypoint…, follow-up questions).
 */

export interface ReplyContext {
    replyText: string;
    userQuery: string;
    manifest: GameManifest | null;
    state: GameState | null;
    maxTier: 1 | 2 | 3;
    focusedLandmark?: MapLandmark;
    manualDoneForGame?: Set<string>;
    customPinsForGame?: CustomMapPin[];
    multiWayfind?: boolean;
    /**
     * The question is about something in a DIFFERENT area. Only this map's exits/entrances may
     * become waypoints — otherwise a same-named pin here (e.g. another "Gold Skulltula") gets
     * picked up from the question/reply text and routes to the wrong thing.
     */
    offMapTarget?: boolean;
    /** Pin rules + AI facts; absent for games without a pack yet. */
    pack?: PackData;
    /** whether pins of this category may be offered (`categoryOfferedFor`); a tapped pin always is */
    categoryShown: CategoryShown;
    /** the game's spoiler level and reveals: no button names what it keeps back (SPOILERS-25) */
    spoilers: SpoilerScope;
}

export interface ReplyResult {
    cleanText: string;
    trail: MapTrail | null;
    trailChip?: string;
    actions: ReplyAction[];
}

/** Something on this map a route or waypoint can point at: a pin, a live NPC or a player note. */
interface Target {
    id: string;
    label: string;
    kind: string;
    world: [number, number, number];
    layerId: string;
    objectiveId?: string;
    done: boolean;
    /** a pin of the map's floors: each screen names it by its id (SPOILERS-62) */
    onMap?: true;
    shown?: boolean;
}
type Targets = Map<string, Target>;
type LocationMap = NonNullable<GameManifest['locations'][string]['map']>;

const MAX_FOLLOWUPS = 2;
const MAX_ACTIONS = 6;
/* Closer than this, a waypoint button would point at where the player already stands. */
const TOO_CLOSE_M = 2.5;
/* Exits whose label names where they lead: "Exit to Clock Town" also matches "Clock Town". */
const EXIT_PREFIX_RE =
    /^(?:Exit|Entrance|Door|Gate|Passage|Path|Stairs)\s+(?:to|into|toward|from)\s+/i;
const GENERIC_GUARD_RE = /^(deku guard|guard|soldier)$/i;
/* Map Nudge ranking: what the pin is, then whether it's ahead of the player. */
const NUDGE_KIND_SCORE: Record<string, number> = {
    objective: 50,
    note: 44,
    poi: 40,
    exit: 36,
    entry: 36,
};
const NUDGE_DEFAULT_KIND_SCORE = 26;

function addLandmarkTargets(map: LocationMap, ctx: ReplyContext, state: GameState, into: Targets) {
    const pinRules: readonly PinRule[] = ctx.pack?.catalogue.pinRules ?? [];
    const pinShown = pinShownForReply(ctx, state);
    const spent = isSpent(ctx, state);
    for (const layer of map.layers) {
        for (const lm of layer.landmarks) {
            const kind = effectiveLandmarkKind(lm);
            if (kind === 'calibration') continue;
            if (ctx.offMapTarget && kind !== 'exit' && kind !== 'entry') continue;
            if (isLandmarkHidden(lm, state, pinRules)) continue;
            const tapped = lm.id === ctx.focusedLandmark?.id;
            /* SPOILERS-25: a pin the map keeps back is never a button, whatever the model guessed */
            const named = pinShown(lm, layer);
            if (!tapped && !(inShownCategory(lm, ctx.categoryShown) && named)) continue;
            into.set(lm.id, {
                id: lm.id,
                label: lm.label,
                kind,
                world: lm.world,
                layerId: layer.id,
                objectiveId: lm.requiresObjective,
                done: spent(lm),
                onMap: true,
                shown: named,
            });
        }
    }
}

function addNpcTargets(map: LocationMap, state: GameState, into: Targets): void {
    for (const np of state.npcs ?? []) {
        if (into.has(np.id)) continue;
        into.set(np.id, {
            id: np.id,
            label: np.label,
            kind: 'npc',
            world: [np.x, np.y, np.z],
            layerId: selectMapLayer(map, { ...np, headingDeg: 0 }, null, 0).layerId,
            done: false,
        });
    }
}

function collectTargets(ctx: ReplyContext, state: GameState, map: LocationMap | undefined) {
    const targets: Targets = new Map();
    if (map) {
        addLandmarkTargets(map, ctx, state, targets);
        /* MAP-152: no button names an actor the level keeps off the Map */
        addNpcTargets(map, stateWithDrawnActors(state, map.layers, ctx.spoilers.level), targets);
    }
    for (const cp of ctx.customPinsForGame ?? []) {
        if (cp.locationId !== state.locationId) continue;
        targets.set(cp.id, {
            id: cp.id,
            label: cp.label,
            kind: 'note',
            world: cp.world,
            layerId: cp.layerId,
            done: Boolean(ctx.manualDoneForGame?.has(makePinKey(cp.locationId, cp.id))),
        });
    }
    return targets;
}

/** A route from where the player stands (when known) through the given stops. */
function routeTo(
    state: GameState,
    stops: Target[],
    label: string,
    objectiveId: string | undefined,
): MapTrail {
    const start: MapTrail['waypoints'] = state.position
        ? [{ world: [state.position.x, state.position.y, state.position.z], label: 'Start' }]
        : [];
    return {
        label: sentLabel(label, stops),
        objectiveId,
        waypoints: [...start, ...sentStops(stops, state.locationId)],
    };
}

/* A focused pin wins; then a [[TRAIL:ids|label]] tag (even if none of its ids resolve); then, from
 * hint tier 2, the first pin whose label the question names. */
function resolveTrail(ctx: ReplyContext, state: GameState, targets: Targets): MapTrail | null {
    const focused = ctx.focusedLandmark ? targets.get(ctx.focusedLandmark.id) : undefined;
    if (focused) return routeTo(state, [focused], `Route to ${focused.label}`, focused.objectiveId);
    const tag = TRAIL_TAG_RE.exec(ctx.replyText);
    if (tag) {
        const stops = (tag[1] ?? '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .flatMap(id => targets.get(id) ?? []);
        const last = stops.at(-1);
        if (!last) return null;
        return routeTo(state, stops, (tag[2] ?? '').trim() || 'Marked Route', last.objectiveId);
    }
    if (ctx.maxTier < 2) return null;
    const query = ctx.userQuery.toLowerCase();
    for (const t of targets.values()) {
        if (t.kind === 'enemy') continue;
        const label = t.label.toLowerCase();
        if (label.length >= 5 && query.includes(label.replace(/ chest$/i, ''))) {
            return routeTo(state, [t], `Route to ${t.label}`, t.objectiveId);
        }
    }
    return null;
}

/** The "Set waypoint to …" buttons: at most `max`, one per target and label, none at the player. */
class WaypointButtons {
    readonly actions: ReplyAction[] = [];
    private readonly seen = new Set<string>();

    constructor(
        private readonly max: number,
        private readonly isTooClose: (world: [number, number, number]) => boolean,
        private readonly focusedId: string | undefined,
    ) {}

    get full(): boolean {
        return this.actions.length >= this.max;
    }

    add(t: Target, customLabel?: string): void {
        if (this.full) return;
        if (this.isTooClose(t.world) && t.id !== this.focusedId) return;
        const labelKey = t.label.toLowerCase();
        const key = `${t.id}:${labelKey}`;
        if (this.seen.has(key) || this.seen.has(labelKey)) return;
        this.seen.add(key);
        this.seen.add(labelKey);
        this.actions.push({
            kind: 'waypoint',
            id: `wp-${t.id}`,
            ...waypointWords(t, customLabel),
            landmarkId: t.id,
            world: t.world,
            layerId: t.layerId,
            objectiveId: t.objectiveId,
        });
    }
}

interface WaypointScope {
    ctx: ReplyContext;
    state: GameState;
    manifest: GameManifest;
    map: LocationMap | undefined;
    targets: Targets;
    cleanText: string;
    trail: MapTrail | null;
    buttons: WaypointButtons;
    /** NPCs named just "Guard" are noise when the map has real places to go. */
    isGenericGuard: (t: Target) => boolean;
    isTooClose: (world: [number, number, number]) => boolean;
}

/* [[WAYPOINT:id|label]] tags; an unknown id may be a pin's exact label. */
function addTaggedWaypoints({ ctx, targets, buttons, isGenericGuard }: WaypointScope): void {
    for (const wm of ctx.replyText.matchAll(WAYPOINT_TAG_GLOBAL_RE)) {
        const rawId = (wm[1] ?? '').trim();
        const lower = rawId.toLowerCase();
        const hit =
            targets.get(rawId) ??
            [...targets.values()].find(
                c => c.kind !== 'enemy' && !c.done && c.label.toLowerCase() === lower,
            );
        if (hit && !isGenericGuard(hit)) buttons.add(hit, (wm[2] ?? '').trim());
    }
}

/* Pins the reply or question names, by label or by an exit's destination. */
function addNamedWaypoints({ ctx, targets, cleanText, buttons, isGenericGuard }: WaypointScope) {
    const text = `${cleanText}\n${ctx.userQuery}`.toLowerCase();
    for (const t of targets.values()) {
        if (buttons.full) return;
        if (t.kind === 'enemy' || t.done || isGenericGuard(t)) continue;
        const base = t.label.replace(/\s*Chest$/i, '').trim();
        const destination = t.label.replace(EXIT_PREFIX_RE, '').trim();
        const namesBase = base.length >= 4 && text.includes(base.toLowerCase());
        const namesDestination =
            destination.length >= 4 &&
            destination !== t.label &&
            text.includes(destination.toLowerCase());
        if (namesBase || namesDestination) buttons.add(t);
    }
}

/* The reply sends the player to another area and no exit matched by name: offer the exits. */
function addExitWaypoints({ state, manifest, targets, cleanText, buttons }: WaypointScope) {
    const reply = cleanText.toLowerCase();
    const mentionsOtherLoc = Object.entries(manifest.locations).some(
        ([id, meta]) =>
            id !== state.locationId &&
            meta.name.length >= 5 &&
            reply.includes(meta.name.toLowerCase()),
    );
    const hasExitButton = buttons.actions.some(
        a => a.kind === 'waypoint' && /^Exit to /i.test(a.targetName),
    );
    if (!mentionsOtherLoc || hasExitButton) return;
    for (const t of targets.values()) {
        if (buttons.full) return;
        if ((t.kind === 'exit' || t.kind === 'entry') && t.label !== 'Owl Statue') buttons.add(t);
    }
}

/*
 * Map Nudge always offers several position-aware choices, so the player is never left with one
 * checkpoint they've already passed: ahead of their heading first, then uncollected
 * objectives/notes/POIs/exits, nearer and on the same floor preferred.
 */
function addNudgeWaypoints(scope: WaypointScope, map: LocationMap): void {
    const { state, targets, buttons, isGenericGuard, isTooClose } = scope;
    const unitsPerMeter = scope.ctx.pack?.world.unitsPerMeter;
    const position = state.position;
    const activeLayer =
        (position
            ? map.layers.find(l => l.id === selectMapLayer(map, position, null, 0).layerId)
            : undefined) ?? map.layers[0];
    if (!activeLayer) return;
    /* MAP-618: no bearing on a floor with roomShift: the player is in a room's own units there */
    const playerUv =
        position && !activeLayer.roomShift ? worldToMapPoint(activeLayer, position) : null;
    const headRad = playerUv ? (playerUv.screenHeadingDeg * Math.PI) / 180 : 0;
    const fwdU = Math.sin(headRad);
    const fwdV = -Math.cos(headRad);
    const score = (c: Target): number => {
        const layer = map.layers.find(l => l.id === c.layerId) ?? activeLayer;
        let forwardDot = 0;
        let distM = 50;
        if (position && playerUv && unitsPerMeter !== undefined) {
            distM = Math.hypot(c.world[0] - position.x, c.world[2] - position.z) / unitsPerMeter;
            const uv = worldToMapPoint(layer, {
                x: c.world[0],
                y: c.world[1],
                z: c.world[2],
                headingDeg: 0,
            });
            const du = uv.u - playerUv.u;
            const dv = uv.v - playerUv.v;
            const len = Math.hypot(du, dv);
            if (len > 1e-3) forwardDot = (du * fwdU + dv * fwdV) / len;
        }
        const kindScore = NUDGE_KIND_SCORE[c.kind] ?? NUDGE_DEFAULT_KIND_SCORE;
        const aheadBonus = forwardDot >= 0.1 ? 18 : forwardDot >= -0.2 ? 6 : -10;
        const sameLayerBonus = c.layerId === activeLayer.id ? 8 : 0;
        return kindScore + aheadBonus + sameLayerBonus - Math.min(20, distM * 0.12);
    };
    const ranked = [...targets.values()]
        .filter(c => c.kind !== 'enemy' && !c.done && !isGenericGuard(c) && !isTooClose(c.world))
        .map(c => ({ c, score: score(c) }))
        .sort((a, b) => b.score - a.score);
    for (const { c } of ranked) {
        if (buttons.full) return;
        buttons.add(c);
    }
}

function waypointActions(scope: Omit<WaypointScope, 'buttons' | 'isGenericGuard' | 'isTooClose'>) {
    const { ctx, state, targets, trail, map } = scope;
    const unitsPerMeter = ctx.pack?.world.unitsPerMeter;
    /* No pack → no world scale: no distance filtering. */
    const isTooClose = (world: [number, number, number]) => {
        const p = state.position;
        if (!p || unitsPerMeter === undefined) return false;
        return Math.hypot(world[0] - p.x, world[2] - p.z) / unitsPerMeter < TOO_CLOSE_M;
    };
    const hasRealPlaces = [...targets.values()].some(
        c => ['exit', 'entry', 'objective', 'poi'].includes(c.kind) && !c.done,
    );
    const full: WaypointScope = {
        ...scope,
        isTooClose,
        isGenericGuard: t =>
            hasRealPlaces && t.kind === 'npc' && GENERIC_GUARD_RE.test(t.label.trim()),
        buttons: new WaypointButtons(ctx.multiWayfind ? 4 : 3, isTooClose, ctx.focusedLandmark?.id),
    };
    addTaggedWaypoints(full);
    const destination = trail?.waypoints.at(-1)?.landmarkId;
    const destTarget = destination === undefined ? undefined : targets.get(destination);
    if (destTarget) full.buttons.add(destTarget);
    if (!full.buttons.full && targets.size > 0) {
        addNamedWaypoints(full);
        addExitWaypoints(full);
    }
    if (ctx.multiWayfind && !full.buttons.full && map) addNudgeWaypoints(full, map);
    return full.buttons.actions;
}

/* [[ASK:label|prompt]] tags, else follow-ups the app can always offer: items the reply names that
 * the player lacks, a more specific hint, what comes next. */
function followupActions(
    ctx: ReplyContext,
    state: GameState,
    manifest: GameManifest,
    cleanText: string,
): ReplyAction[] {
    const namesKept = replyNamesKept(ctx, state);
    const actions: ReplyAction[] = [];
    const seen = new Set<string>();
    const add = (label: string, prompt: string, tierOverride?: 1 | 2 | 3) => {
        if (actions.length >= MAX_FOLLOWUPS) return;
        /* SPOILERS-25: no follow-up names something the level keeps back */
        if (namesKept(label) || namesKept(prompt)) return;
        const short = shortenChipText(label, 34);
        const key = short.toLowerCase();
        if (!short || !prompt.trim() || seen.has(key)) return;
        seen.add(key);
        actions.push({
            kind: 'followup',
            id: `ask-${actions.length}-${key.replace(/[^a-z0-9]+/g, '-')}`,
            label: short,
            prompt: prompt.trim(),
            ...(tierOverride ? { tierOverride } : {}),
        });
    };
    for (const am of ctx.replyText.matchAll(ASK_TAG_GLOBAL_RE)) {
        add((am[1] ?? '').trim(), (am[2] ?? '').trim());
    }
    const locName = manifest.locations[state.locationId]?.name;
    const reply = cleanText.toLowerCase();
    for (const item of namedItemsLacking(manifest, state, reply)) {
        add(
            `More info on ${item.name}`,
            `How do I obtain ${item.name} from my current progress in ${locName ?? manifest.title}?`,
        );
    }
    if (ctx.maxTier < 3) {
        add(
            ctx.maxTier === 1 ? 'More specific hint' : 'Step-by-step guide',
            'Give me clearer, step-by-step instructions for what you just explained.',
            nextTier(ctx.maxTier),
        );
    }
    add(
        'What comes after this?',
        `Once I finish that in ${locName ?? 'this area'}, what should I do next?`,
    );
    return actions;
}

export function resolveTrailFromReplyOrQuery(ctx: ReplyContext): ReplyResult {
    const cleanText = stripTrailTagForDisplay(ctx.replyText);
    const { manifest, state } = ctx;
    if (!manifest || !state) return { cleanText, trail: null, actions: [] };
    const map = manifest.locations[state.locationId]?.map;
    const targets = collectTargets(ctx, state, map);
    /* MAP-618: from a room's own units there is no start to a world point: the route has none */
    const routeState = playerInRoomUnits(map, state.position)
        ? { ...state, position: null }
        : state;
    const trail = map ? resolveTrail(ctx, routeState, targets) : null;
    const waypoints = waypointActions({ ctx, state, manifest, map, targets, cleanText, trail });
    const followups = followupActions(ctx, state, manifest, cleanText);
    const actions = [...waypoints, ...followups].slice(0, MAX_ACTIONS);
    return { cleanText, trail, ...chipFor(trail, targets, ctx), actions };
}
