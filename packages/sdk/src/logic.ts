import type {
    GameManifest,
    HintGraph,
    HintNode,
    LocationMapConfig,
    MapLayer,
    ObjectiveMeta,
} from './registry-schema.js';
import type { ConditionResult } from './condition.js';
import { evaluate } from './condition.js';
import type { GameState, ObjectiveStatus, Position3D } from './types-schema.js';
import { guard } from './guard.js';
import { findWorldOnCamera, projectOnCamera } from './map/camera-floor.js';
import { roomPlaceOn } from './map/room-shift.js';

const DIFFICULTY_RANK: Record<string, number> = {
    easy: -1,
    normal: 0,
    master_quest: 1,
    hard: 2,
    agent: 0,
    special_agent: 1,
    perfect_agent: 2,
    perfect_dark: 3,
};

export interface FilteredHint {
    id: string;
    reveals: string[];
    isPlotSpoiler: boolean;
    availableTiers: {
        1: string;
        2?: string;
        3?: string;
    };
}

interface HintContext {
    state: GameState;
    diffRank: number;
    difficultyRanks: Record<string, number>;
    /** undefined: the caller has no manifest, so only what the state reports counts */
    objectives: ReadonlyMap<string, ObjectiveMeta> | undefined;
}

/* Hints are only offered in unshuffled runs, so an objective's items count. With the manifest's
 * objectives given, an id it doesn't declare is unknown, not "not done". */
function objectiveStatus(ctx: HintContext, id: string): ObjectiveView {
    if (!ctx.objectives) return getObjectiveStatus({ id, label: id }, ctx.state, false);
    const meta = ctx.objectives.get(id);
    /* one the manifest doesn't declare is only what the game itself reports */
    return meta
        ? getObjectiveStatus(meta, ctx.state, false)
        : (ctx.state.objectives[id] ?? 'unknown');
}
/* an objective that might be complete (its items unread) is not known incomplete */
const isKnownIncomplete = (ctx: HintContext, id: string) => {
    const status = objectiveStatus(ctx, id);
    return status !== 'complete' && status !== 'unknown';
};
const mayBeComplete = (ctx: HintContext, id: string) => !isKnownIncomplete(ctx, id);
const isComplete = (ctx: HintContext, id: string) => objectiveStatus(ctx, id) === 'complete';

/**
 * Every objective the manifest's locations declare, by id: locations that share an id share the
 * objective (GameManifestSchema refuses a manifest whose copies disagree on what completes it).
 */
export function objectivesById(
    manifest: Pick<GameManifest, 'locations'>,
): Map<string, ObjectiveMeta> {
    const out = new Map<string, ObjectiveMeta>();
    for (const loc of Object.values(manifest.locations)) {
        for (const obj of loc.objectives ?? []) if (!out.has(obj.id)) out.set(obj.id, obj);
    }
    return out;
}

/** The flags a hint's `requires.age` reads: either one set meets it. */
export function hintAgeFlags(age: string): [string, string] {
    return [`age_${age}`, `is_${age}`];
}

/* Difficulty (or MM day/night) and Link's age gates. */
function meetsGates(req: HintNode['requires'], ctx: HintContext): boolean {
    const { state } = ctx;
    if (req.difficulties && state.difficulty && !req.difficulties.includes(state.difficulty)) {
        return false;
    }
    if (
        req.minDifficulty !== undefined &&
        ctx.diffRank < (ctx.difficultyRanks[req.minDifficulty] ?? 0)
    ) {
        return false;
    }
    return !req.age || hintAgeFlags(req.age).some(f => state.flags[f]);
}

/** The hint's prerequisites all hold in the current state (an unread inventory proves no item). */
function meetsRequirements(req: HintNode['requires'], ctx: HintContext): boolean {
    const { state } = ctx;
    if (!meetsGates(req, ctx)) return false;
    return (
        (req.objectivesIncomplete ?? []).every(id => isKnownIncomplete(ctx, id)) &&
        (req.objectivesComplete ?? []).every(id => isComplete(ctx, id)) &&
        (req.inventory ?? []).every(item => evaluate({ has: item }, state) === 'met') &&
        (req.flags ?? []).every(flag => Boolean(state.flags[flag])) &&
        (req.when === undefined || evaluate(req.when, state) === 'met')
    );
}

/** No places means anywhere, but only for a hint with a `when` (CHAT-33). */
function appliesHere(node: HintNode, locationId: string): boolean {
    if (node.locationIds.length === 0) return node.requires.when !== undefined;
    return node.locationIds.includes(locationId);
}

/** Something the player already has or has done rules the hint out; with the inventory (or that
 * item) unread, an item that might be held does too (no hint toward an item the player may have). */
function isExcluded(exc: HintNode['excludes'], ctx: HintContext): boolean {
    return (
        (exc.inventory ?? []).some(item => evaluate({ has: item }, ctx.state) !== 'unmet') ||
        (exc.flags ?? []).some(flag => Boolean(ctx.state.flags[flag])) ||
        (exc.objectivesComplete ?? []).some(id => mayBeComplete(ctx, id))
    );
}

/* Plot spoilers never go past tier 2, whatever the player asked for. */
function availableTiersFor(node: HintNode, maxTier: 1 | 2 | 3): FilteredHint['availableTiers'] {
    const effectiveTier = node.isPlotSpoiler && maxTier === 3 ? 2 : maxTier;
    const tiers: FilteredHint['availableTiers'] = { 1: node.tiers['1'] };
    if (effectiveTier >= 2) tiers[2] = node.tiers['2'];
    if (effectiveTier >= 3 && node.tiers['3']) tiers[3] = node.tiers['3'];
    return tiers;
}

/**
 * Spoiler-safe-by-construction filter (C7):
 * Evaluates hint conditions strictly on the client BEFORE constructing any LLM prompt,
 * stripping higher tiers and excluding any hints whose prerequisites are not yet met.
 */
export function filterHintGraph(
    graph: HintGraph,
    state: GameState,
    maxTier: 1 | 2 | 3,
    opts: {
        /** item locations randomised or not known yet (`variantShuffling` isn't `plain`): curated hints don't hold (C7) */
        shuffled: boolean;
        difficultyRanks?: Record<string, number> | undefined;
        /** the manifest's objectives (`objectivesById`), whose items and flags complete them;
         * absent, an objective is only what the state reports (sdk < 0.3.36 callers) */
        objectives?: ReadonlyMap<string, ObjectiveMeta> | undefined;
    },
): FilteredHint[] {
    if (opts.shuffled) return [];
    const difficultyRanks = opts.difficultyRanks ?? DIFFICULTY_RANK;
    const ctx: HintContext = {
        state,
        diffRank: state.difficulty ? (difficultyRanks[state.difficulty] ?? 0) : 0,
        difficultyRanks,
        objectives: opts.objectives,
    };
    return graph.hints
        .filter(
            node =>
                appliesHere(node, state.locationId) &&
                meetsRequirements(node.requires, ctx) &&
                !isExcluded(node.excludes, ctx),
        )
        .map(node => ({
            id: node.id,
            reveals: node.reveals,
            isPlotSpoiler: node.isPlotSpoiler,
            availableTiers: availableTiersFor(node, maxTier),
        }));
}

export interface LayerSelectionState {
    layerId: string;
    switchedAtMs: number;
}

type MapLayerConfig = LocationMapConfig['layers'][number];

const inYRange = (l: MapLayerConfig, y: number) =>
    l.yRange !== undefined && y >= l.yRange[0] && y <= l.yRange[1];

/**
 * Layers the player could be on: the one listing their room; among several, those whose height
 * range holds them (else all of them); with no room match, any whose height range holds them;
 * failing all that, every layer.
 */
function layerCandidates(
    layers: readonly MapLayerConfig[],
    position: Position3D,
): readonly MapLayerConfig[] {
    const roomId = position.roomId;
    const roomMatches = roomId === undefined ? [] : layers.filter(l => l.rooms.includes(roomId));
    if (roomMatches.length === 1) return roomMatches;
    if (roomMatches.length > 1) {
        const yMatches = roomMatches.filter(l => !l.yRange || inYRange(l, position.y));
        return yMatches.length > 0 ? yMatches : roomMatches;
    }
    const yMatches = layers.filter(l => inYRange(l, position.y));
    return yMatches.length > 0 ? yMatches : layers;
}

/**
 * Room-first map layer selector with Y-range tiebreaking and hysteresis (H6, M6).
 */
export function selectMapLayer(
    mapConfig: LocationMapConfig,
    position: Position3D | null,
    previous: LayerSelectionState | null,
    nowMs: number,
): LayerSelectionState {
    const defaultLayer = [...mapConfig.layers].sort((a, b) => a.priority - b.priority)[0];
    guard(defaultLayer, 'Map config has no layers: invalid registry data');
    if (!position) {
        return previous ?? { layerId: defaultLayer.id, switchedAtMs: nowMs };
    }

    const candidates = layerCandidates(mapConfig.layers, position);
    const chosen = [...candidates].sort((a, b) => a.priority - b.priority)[0] ?? defaultLayer;

    if (previous && previous.layerId !== chosen.id) {
        /* a floor this map lacks (left from another place) is never held (MAP-595) */
        const heldFloorIsHere = mapConfig.layers.some(l => l.id === previous.layerId);
        if (heldFloorIsHere && nowMs - previous.switchedAtMs < mapConfig.hysteresisMs) {
            return previous;
        }
    }

    if (previous && previous.layerId === chosen.id) {
        return previous;
    }
    return { layerId: chosen.id, switchedAtMs: nowMs };
}

export interface ProjectedPin {
    /** a floor with a `camera`: the point is behind it, so it has no u, v (NaN) and is not drawn (MAP-549) */
    behindCamera?: true;
    u: number;
    v: number;
    screenHeadingDeg: number;
}

/**
 * Projects 3D world position + heading onto 2D SVG map space with handedness sign (H6, M5).
 */
export function worldToMapPoint(
    layer: MapLayer,
    pos: Omit<Position3D, 'roomId'> & { roomId?: number | null },
): ProjectedPin {
    /* MAP-623, MAP-624: a thing in a room's own units is moved by its room's shift (in those
     * units, before the floor's affine), and is not placed at all where the floor has a table
     * without that room (`behindCamera` is reused for "not on this picture", which the callers already
     * skip, though no camera is involved on this floor).
     * mapPointToWorld below is the plain inverse: a tap cannot know the room, so it never undoes a shift. */
    const place = roomPlaceOn(layer, pos);
    if (place.kind === 'unplaced') {
        return { u: Number.NaN, v: Number.NaN, screenHeadingDeg: Number.NaN, behindCamera: true };
    }
    return flatProjection(layer, place.spot);
}

function flatProjection(layer: MapLayer, pos: Omit<Position3D, 'roomId'>): ProjectedPin {
    if (layer.camera) return projectOnCamera(layer, layer.camera, pos);
    const [a, b, tx, c, d, ty] = layer.affine;
    const u = a * pos.x + b * pos.z + tx;
    const v = c * pos.x + d * pos.z + ty;
    const rawHeading = layer.headingSign * pos.headingDeg + layer.headingOffsetDeg;
    const screenHeadingDeg = ((rawHeading % 360) + 360) % 360;
    return { u, v, screenHeadingDeg };
}

/**
 * Inverse 2D map-to-world projection: converts SVG (u, v) coordinates on a layer back into 3D world [x, y, z].
 */
export function mapPointToWorld(
    layer: MapLayer,
    u: number,
    v: number,
    fallbackY = 0,
): [number, number, number] {
    guard(!layer.camera, 'a floor with a camera may miss the plane: ask findMapPointToWorld');
    const [a, b, tx, c, d, ty] = layer.affine;
    const det = a * d - b * c;
    const y = layer.yRange ? 0.5 * (layer.yRange[0] + layer.yRange[1]) : fallbackY;
    if (Math.abs(det) < 1e-9) {
        return [0, Math.round(y * 10) / 10, 0];
    }
    const du = u - tx;
    const dv = v - ty;
    const x = (d * du - b * dv) / det;
    const z = (-c * du + a * dv) / det;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(z * 10) / 10];
}

/**
 * `mapPointToWorld` for any floor: on one with a `camera`, the point where the line through the
 * pixel meets the plane `y = fallbackY`, and none where it doesn't in front of the camera
 * (MAP-546). The player's own height is the plane there; a floor's `yRange` doesn't set it.
 */
export function findMapPointToWorld(
    layer: MapLayer,
    u: number,
    v: number,
    fallbackY = 0,
): [number, number, number] | undefined {
    if (!layer.camera) return mapPointToWorld(layer, u, v, fallbackY);
    return findWorldOnCamera(layer.camera, u, v, fallbackY);
}

/**
 * Signed 2D triangle area helper for Layer-2 CI orientation tests (M7).
 */
export function signedTriangleArea2D(
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    p3: { x: number; y: number },
): number {
    return 0.5 * ((p2.x - p1.x) * (p3.y - p1.y) - (p3.x - p1.x) * (p2.y - p1.y));
}

const difficultyRanks = (manifest: GameManifest): Record<string, number> =>
    manifest.difficulties
        ? Object.fromEntries(Object.entries(manifest.difficulties).map(([k, v]) => [k, v.rank]))
        : DIFFICULTY_RANK;

/** Whether the difficulty can't be told: one the game doesn't list, or none read yet from a game
 * that lists some (MISSIONS-24). */
export function isDifficultyUnknown(manifest: GameManifest, difficulty?: string): boolean {
    return difficulty
        ? difficultyRanks(manifest)[difficulty] === undefined
        : !!manifest.difficulties;
}

/**
 * Filters manifest objectives down to those active for the current difficulty. A difficulty the
 * game doesn't list (a raw `difficulty_7`), or none yet read from a game that lists some, is
 * unknown, not the lowest: an objective that depends on difficulty is left out, since showing the
 * lowest one's would say what isn't known (MISSIONS-24, #40).
 */
export function getActiveObjectivesForDifficulty(
    manifest: GameManifest,
    locationId: string,
    difficulty?: string,
) {
    const loc = manifest.locations[locationId];
    if (!loc?.objectives) return [];
    const diffRanks = difficultyRanks(manifest);
    const unknown = isDifficultyUnknown(manifest, difficulty);
    const currentRank = difficulty ? (diffRanks[difficulty] ?? 0) : 0;
    return loc.objectives.filter(o => {
        if (o.difficulties && difficulty) return o.difficulties.includes(difficulty);
        if (unknown && (o.difficulties || o.minDifficulty)) return false;
        if (!o.minDifficulty) return true;
        const reqRank = diffRanks[o.minDifficulty] ?? 0;
        return currentRank >= reqRank;
    });
}

/** An objective's status, or `unknown` when only items could complete it and the inventory isn't
 * read now: unknown, not "incomplete". */
export type ObjectiveView = ObjectiveStatus | 'unknown';

/* whether the objective's items complete it: an unread inventory, or an unread item, can't say */
function itemsComplete(obj: ObjectiveMeta, state: GameState): ConditionResult | 'none' {
    if (!obj.completedByItems || obj.completedByItems.length === 0) return 'none';
    return evaluate({ all: obj.completedByItems.map(has => ({ has })) }, state);
}

const hasCompletionRule = (obj: ObjectiveMeta) =>
    !!obj.completedByItems?.length || !!obj.completedByFlags?.length || !!obj.completedBy;

/* The flags and the condition: the rules the state's flags decide. All flags set is met; one unset
 * is unmet; none of them streamed, unknown (MISSIONS-25). */
function flagRulesComplete(obj: ObjectiveMeta, state: GameState): ConditionResult | 'none' {
    const parts: ConditionResult[] = [];
    if (obj.completedByFlags?.length)
        parts.push(evaluate({ all: obj.completedByFlags.map(flag => ({ flag })) }, state));
    if (obj.completedBy) parts.push(evaluate(obj.completedBy, state));
    if (parts.length === 0) return 'none';
    if (parts.includes('met')) return 'met';
    return parts.includes('unknown') ? 'unknown' : 'unmet';
}

/* Whether the rules complete it. Items decide as they always did (an objective with items is not
 * made unknown by flags that aren't streamed); its flags and condition can only add "complete". */
function rulesComplete(obj: ObjectiveMeta, state: GameState): ConditionResult | 'none' {
    const byItems = itemsComplete(obj, state);
    const byFlags = flagRulesComplete(obj, state);
    if (byItems === 'met' || byFlags === 'met') return 'met';
    return byItems === 'none' ? byFlags : byItems;
}

/**
 * Evaluates effective completion status for a stage goal, honoring direct `state.objectives[obj.id]`
 * as well as live inventory/flag completion rules (`completedByItems` / `completedByFlags` /
 * `completedBy`) in a plain run. A rule the state can't answer (flags not streamed, an unread
 * item) makes the objective unknown, not incomplete. Where items may be shuffled, those rules
 * prove nothing either way: an objective they decide is what the game reports, else unknown
 * (`objectiveStatusUnder` takes `variantShuffling`).
 */
export function getObjectiveStatus(
    obj: ObjectiveMeta,
    state: GameState | null | undefined,
    /** item locations may be randomised (`variantShuffling` isn't `plain`) */
    shuffled: boolean,
): ObjectiveView {
    if (!state) return 'incomplete';
    const direct = state.objectives[obj.id];
    if (direct === 'complete' || direct === 'failed') return direct;
    if (shuffled) return direct ?? (hasCompletionRule(obj) ? 'unknown' : 'incomplete');
    const complete = rulesComplete(obj, state);
    if (complete === 'met') return 'complete';
    if (complete === 'unknown') return direct ?? 'unknown';
    return direct ?? 'incomplete';
}
