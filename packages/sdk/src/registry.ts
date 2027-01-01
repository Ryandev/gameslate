import { z } from 'zod';
import { CELL_ID_PATTERN } from './cell-id.js';
import { ConditionSchema } from './condition-schema.js';
import { CloseUpSchema, closeUpBoxProblems } from './map/close-up.js';
import { RoomShiftSchema, roomShiftProblems } from './map/room-shift.js';
import { CameraSchema } from './map/camera-schema.js';
import { levelProblems } from './map/levels.js';
import { RoomThingSchema } from './map/room-things.js';
import { placeLinkProblems } from './map/place-links.js';
import { boundedId } from './state/state-limits.js';
import { GameCapabilitySchema } from './types.js';

// --- Registry Schemas (C1, C7, H6, H11) ---

export const LandmarkKindSchema = z.enum([
    'calibration',
    'entry',
    'objective',
    'poi',
    'npc',
    'enemy',
    'exit',
    'note',
]);
export type LandmarkKind = z.infer<typeof LandmarkKindSchema>;

/**
 * A pin's kind with the registry default applied: the one default the map, chat, replies, pin
 * rules and the support check all use. `ref_` ids are calibration points, then a pin that waits
 * on an objective is an objective, a spoiler-free one an entry, the rest points of interest.
 * One reader keeps the stated kind on purpose: the web's Map Nudge fallback (nudge.ts
 * `pickNudgeTarget`), so a pin waiting on an inactive or complete objective isn't nudged to.
 */
export function effectiveLandmarkKind(
    pin: Pick<MapLandmark, 'id' | 'kind' | 'requiresObjective' | 'spoilerFree'>,
): LandmarkKind {
    if (pin.kind) return pin.kind;
    if (pin.id.startsWith('ref_')) return 'calibration';
    if (pin.requiresObjective) return 'objective';
    return pin.spoilerFree ? 'entry' : 'poi';
}

/* refused, not stripped: a pin still written with one would parse and silently lose tracking */
const retiredPinField = (name: string) =>
    z
        .never({
            message: `${name} was retired in contract 4 (sdk 0.4.0): track the pin by collectedBy and regenerate it`,
        })
        .optional();

export const LandmarkSchema = z.object({
    id: z.string(),
    label: z.string(),
    world: z.tuple([z.number(), z.number(), z.number()]),
    kind: LandmarkKindSchema.optional(),
    spoilerFree: z.boolean().optional(),
    requiresObjective: z.string().optional(),
    /** When the pin's spot is collected or done (a chest's opened flag, a token's bit). */
    collectedBy: ConditionSchema.optional(),
    /** v3: the pin isn't there in this state (e.g. a Doom thing absent on the current skill). */
    hiddenWhen: ConditionSchema.optional(),
    /** safe to name before it's collected once this holds (SPOILERS-06, sdk 0.6.0) */
    revealWhen: ConditionSchema.optional(),
    /** its `context` (what a chest holds) is safe to show before it's collected once this holds
     * (SPOILERS-19, sdk 0.6.0) */
    contextRevealWhen: ConditionSchema.optional(),
    /** the area (location id) it is in or leads to, where one map spans several (a sea chart's
     * islands): unvisited, the pin is unseen (SPOILERS-12, sdk 0.6.0) */
    area: z.string().min(1).optional(),
    /** the map cell (`data-cell`, `exploredWhen`) it is in, named by the pack: where the layer
     * hides that cell at "Only what I've found" the pin is not drawn, named or counted until it is found (MAP-99, sdk 0.31.0) */
    cell: z.string().regex(CELL_ID_PATTERN, 'a cell id').optional(),
    /** which story layer of the area it belongs to (the characters of one chapter), for a pack's
     * pin rule to match (`match.storyLayer`) and hide while another layer is live (sdk 0.6.0) */
    storyLayer: z.string().min(1).optional(),
    /** a live actor's own entry in the actor notes (MAP-457, #626): carried from its state entry
     * to its card, which falls back to its label's key */
    notes: boundedId().min(1).optional(),
    /** the walkthrough goal this pin stands for (the goal's place and pin id, as a step names
     * them): drawn only while Next is that goal (MAP-420, sdk 0.42.0); with `always` it is drawn
     * by the normal rules and only marked while Next is that goal (MAP-427) */
    goal: z
        .object({
            locationId: z.string().min(1),
            pinId: z.string().min(1),
            always: z.boolean().optional(),
        })
        .optional(),
    /** the place (a location id of the game) the pin's card opens as a visited place, with no route:
     * checked against the game's places when the manifest is read (MAP-490, MAP-491, #794) */
    opensPlace: z.string().min(1).optional(),
    /** the floor (a floor id) a way out leads to, in the place of `opensPlace` or with none in its own
     * place; checked when the manifest is read. A tap shows that floor and the route is unchanged
     * (MAP-637, MAP-638, #1409) */
    opensFloor: z.string().min(1).optional(),
    /** an exit that leads back the way the player came, for a place shared by several doors (a shop,
     * a fairy fountain, a grotto) whose way out the game only knows from where they came in: it
     * names no place, and a tap on it opens the place the player tapped in from; reached any other
     * way it opens its card (MAP-553, #832). The core never reads the label. */
    backTo: z.literal('came-from').optional(),
    /** more places (location ids of the game) the pin speaks for, where Next or the player is in a
     * place with no pin of its own on this picture (MAP-503, #794) */
    standsFor: z.array(z.string().min(1)).min(1).optional(),
    /** Which of the pack's pin categories it is in (the player filters by these). */
    category: z.string().optional(),
    /** How this pin connects to others on the map, e.g. a switch "Opens" a door, a door is
     * "Opened by" a switch: `to` is the other pin's id. Shown on the card and given to the AI. */
    links: z.array(z.object({ label: z.string(), to: z.string() })).optional(),
    /** A colour the pin is coded by (a locked door and its key), from a fixed palette. */
    tint: z.enum(['red', 'blue', 'yellow', 'green', 'purple', 'orange', 'grey']).optional(),
    /** What the pack knows about this spot, for the AI and the spot card: which one it is among
     * similar pins, where it is relative to other pins, how it's reached (plain sentences). */
    context: z.string().optional(),
    /** a line of the pin apart from its `context`, held back (what a sealed chest holds): shown, and
     * given to the AI, once the pin is found, its `holdsRevealWhen` holds, or the player reveals
     * it (SPOILERS-45, sdk 0.36.0) */
    holds: z.string().optional(),
    /** `holds` is safe to show before the pin is found once this holds (SPOILERS-45, sdk 0.36.0) */
    holdsRevealWhen: ConditionSchema.optional(),
    chestFlag: retiredPinField('chestFlag'),
    gsFlag: retiredPinField('gsFlag'),
});
export type MapLandmark = z.infer<typeof LandmarkSchema>;

/** A map cell's id, as a drawing tags its shapes and a map layer's `exploredWhen` names it. */
export const MapCellIdSchema = z.string().regex(CELL_ID_PATTERN, 'a cell id');

/**
 * A place's name, drawn as text over its part of the map rather than as a pin (MAP-31, sdk
 * 0.12.0): never grouped, never tapped. With an `area` (a location id) it waits, below spoiler
 * level 3, for the player to reach that area; without one it is drawn unless it names something
 * unseen.
 */
export const PlaceNameSchema = z.object({
    label: z.string().min(1),
    world: z.tuple([z.number(), z.number(), z.number()]),
    area: z.string().min(1).optional(),
});
export type PlaceName = z.infer<typeof PlaceNameSchema>;

/**
 * A place's or a floor's levels, broadest first, its own last (MAP-36, sdk 0.16.0). Optional:
 * a plugin that gives none keeps its names as they are.
 */
export const LEVELS_MAX = 8;
export const LEVEL_MAX_CHARS = 64;
export const LevelsSchema = z
    .array(z.string().trim().min(1).max(LEVEL_MAX_CHARS))
    .min(1)
    .max(LEVELS_MAX);

export const MapLayerSchema = z.object({
    id: z.string(),
    name: z.string(),
    priority: z.number().int(),
    rooms: z.array(z.number().int()),
    yRange: z.tuple([z.number(), z.number()]).optional(),
    svg: z.string(),
    affine: z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]),
    headingOffsetDeg: z.number(),
    headingSign: z.union([z.literal(1), z.literal(-1)]),
    /** the picture's own camera, for a floor painted from an angle: rows of a 3x4 matrix.
     * `[pu, pv, w] = camera * [x, y, z, 1]`; `u = pu / w`, `v = pv / w`, in the floor's viewBox
     * units. `w <= 0` is behind the camera: nothing is drawn there. Used instead of `affine` to
     * place anything on the floor; none, `affine` (MAP-544, #829) */
    camera: CameraSchema.optional(),
    landmarks: z.array(LandmarkSchema).min(3),
    /** the shape of this floor's own canvas, width and height: a Whole map is wide, the places are
     * not; none, the place's `viewBox` (MAP-494, #794) */
    viewBox: z.tuple([z.number().positive(), z.number().positive()]).optional(),
    /** when each cell of its drawing (a shape's `data-cell`, `FloorplanLayer.cells`) is explored:
     * below spoiler level 3 a cell not explored is a fog (level 2) or not drawn (level 1); a
     * cell it doesn't name, or whose condition isn't read, is drawn (MAP-19, sdk 0.7.0) */
    exploredWhen: z.record(MapCellIdSchema, ConditionSchema).optional(),
    /** cells that are nothing at all, at every level but Everything, until their condition holds:
     * no fog, no outline, no pin (MAP-170, sdk change #412); a condition not read keeps it out */
    secretWhen: z.record(MapCellIdSchema, ConditionSchema).optional(),
    /** cells drawn only while their condition is met, at every level, Everything too: a mark the
     * game itself makes (a door scribbled shut, the same door open); a condition not read draws
     * nothing (MAP-579 to MAP-581, sdk change #1064) */
    drawnWhen: z.record(MapCellIdSchema, ConditionSchema).optional(),
    /** the mode a map with a picture opens in until the player picks one on such a map: a picture whose
     * places don't line up with the player's, say. Left out, Render, as every map (MAP-591, sdk
     * 0.55.0) */
    opensAs: z.literal('outline').optional(),
    /** the names of the places it draws, as text over each (MAP-31, sdk 0.12.0) */
    placeNames: z.array(PlaceNameSchema).optional(),
    /** where the floor is, broadest first, its own level last ("Lea Monde", "Wine Cellar",
     * "Gallows"); the floor's button shows the last and the caption the one above (MAP-37) */
    levels: LevelsSchema.optional(),
    /** below spoiler level 3 the floor is left out of the Map's floor list until this holds, so a
     * floor's name gives nothing away early (SPOILERS-36, sdk 0.31.0); the floor shown is always
     * listed */
    revealWhen: ConditionSchema.optional(),
    /** the things to use in its rooms, by the catalogue's `roomThings` kinds: never drawn, told to
     * the player's AI when they ask from that room (CHAT-20, sdk 0.58.0) */
    things: z.array(RoomThingSchema).max(2000).optional(),
    /** a close picture of each cell, drawn in the place of its flat drawing once the Map is zoomed
     * in (MAP-603, MAP-604, sdk NEXT); an older core drops it and draws as before */
    closeUp: CloseUpSchema.optional(),
    /** how far each room (a key of `rooms`) lies from where the floor's one scale and shift put it,
     * for a game that reports a room's number and a spot in its own units (MAP-621, sdk NEXT); an
     * older core drops it and draws as before */
    roomShift: RoomShiftSchema.optional(),
});
export type MapLayer = z.infer<typeof MapLayerSchema>;

export const LocationMapConfigSchema = z.object({
    viewBox: z.tuple([z.number().positive(), z.number().positive()]),
    hysteresisMs: z.number().int().nonnegative().default(500),
    layers: z.array(MapLayerSchema).min(1),
});
export type LocationMapConfig = z.infer<typeof LocationMapConfigSchema>;

/** A floor the game declares once for its places (MAP-495, #794): `places` lists the places
 * it is offered in; left out, every place that has a map. */
export const SharedLayerSchema = MapLayerSchema.extend({
    places: z.array(z.string().min(1)).optional(),
});
export type SharedLayer = z.infer<typeof SharedLayerSchema>;

export const ObjectiveMetaSchema = z.object({
    id: z.string(),
    label: z.string(),
    minDifficulty: z.string().optional(),
    difficulties: z.array(z.string()).optional(),
    completedByItems: z.array(z.string()).optional(),
    completedByFlags: z.array(z.string()).optional(),
    /** what completes it, as one condition of the pack language (MISSIONS-27, sdk 0.21.0) */
    completedBy: ConditionSchema.optional(),
    /** a sentence more than the label, shown under it in Missions and given to the AI
     * (MISSIONS-28, sdk 0.21.0) */
    detail: z.string().min(1).optional(),
});
export type ObjectiveMeta = z.infer<typeof ObjectiveMetaSchema>;

export const LocationMetaSchema = z.object({
    name: z.string(),
    act: z.string().optional(),
    /** where the place is, broadest first, its own level last (MAP-36, sdk 0.16.0) */
    levels: LevelsSchema.optional(),
    /** the save has reached the place: counted as visited beside what the device has seen
     * (`reachedAreas`, SPOILERS-46, sdk 0.37.0); unmet or unknown adds nothing */
    reachedWhen: ConditionSchema.optional(),
    objectives: z.array(ObjectiveMetaSchema).optional(),
    map: LocationMapConfigSchema.optional(),
});
export type LocationMeta = z.infer<typeof LocationMetaSchema>;

type CompletionRule = Pick<ObjectiveMeta, 'completedByItems' | 'completedByFlags' | 'completedBy'>;

/* what completes an objective, as one comparable value */
const completionRule = (obj: CompletionRule) =>
    JSON.stringify([
        obj.completedByItems ?? [],
        obj.completedByFlags ?? [],
        obj.completedBy ?? null,
    ]);

/**
 * Locations that share an objective id share the objective, so they must agree on what completes
 * it: one problem per location that disagrees with the first to list the id.
 */
export function objectiveConflicts(locations: Record<string, LocationMeta>): string[] {
    const first = new Map<string, string>();
    const problems: string[] = [];
    for (const [locationId, loc] of Object.entries(locations)) {
        for (const obj of loc.objectives ?? []) {
            const rule = completionRule(obj);
            const seen = first.get(obj.id);
            if (seen === undefined) first.set(obj.id, rule);
            else if (seen !== rule)
                problems.push(
                    `objective "${obj.id}" at ${locationId} is completed differently elsewhere`,
                );
        }
    }
    return problems;
}

const GameManifestObjectSchema = z.object({
    schemaVersion: z.literal(1),
    gameId: z.string(),
    requiresStateSchema: z.number().int(),
    title: z.string(),
    capabilities: z.array(GameCapabilitySchema),
    difficulties: z
        .record(z.string(), z.object({ label: z.string(), rank: z.number().int() }))
        .optional(),
    locations: z.record(z.string(), LocationMetaSchema),
    /** floors declared once for the game and offered in its places, not copied into each (MAP-495,
     * sdk 0.49.0) */
    sharedLayers: z.array(SharedLayerSchema).optional(),
    items: z.record(z.string(), z.object({ name: z.string(), category: z.string() })),
    chips: z
        .array(
            z.object({
                id: z.string(),
                label: z.string(),
                prompt: z.string(),
            }),
        )
        .optional(),
});
export const GameManifestSchema = GameManifestObjectSchema.superRefine((m, ctx) => {
    for (const message of objectiveConflicts(m.locations))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['locations'], message });
    for (const message of levelProblems(m.locations))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['locations'], message });
    for (const message of placeLinkProblems(m))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['locations'], message });
    for (const message of manifestCloseUpProblems(m))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['locations'], message });
});

/* MAP-604: a close picture's box lies inside its floor's canvas (a floor's own, else its place's);
 * a shared floor with no canvas of its own has no place's to hold it to here */
function manifestCloseUpProblems(
    m: Pick<z.infer<typeof GameManifestObjectSchema>, 'locations' | 'sharedLayers'>,
): string[] {
    const own = Object.entries(m.locations).flatMap(([placeId, loc]) =>
        (loc.map?.layers ?? []).flatMap(layer => {
            const viewBox = layer.viewBox ?? loc.map?.viewBox;
            return layer.closeUp && viewBox
                ? closeUpBoxProblems(layer.closeUp, viewBox, `${placeId} ${layer.id}`)
                : [];
        }),
    );
    const shared = (m.sharedLayers ?? []).flatMap(layer =>
        layer.closeUp && layer.viewBox
            ? closeUpBoxProblems(layer.closeUp, layer.viewBox, `shared ${layer.id}`)
            : [],
    );
    return [...own, ...shared, ...manifestRoomShiftProblems(m)];
}

/* MAP-622: a shifted room is one of its floor's rooms */
function manifestRoomShiftProblems(
    m: Pick<z.infer<typeof GameManifestObjectSchema>, 'locations' | 'sharedLayers'>,
): string[] {
    const own = Object.entries(m.locations).flatMap(([placeId, loc]) =>
        (loc.map?.layers ?? []).flatMap(layer =>
            layer.roomShift
                ? roomShiftProblems(layer.roomShift, layer.rooms, `${placeId} ${layer.id}`)
                : [],
        ),
    );
    const shared = (m.sharedLayers ?? []).flatMap(layer =>
        layer.roomShift
            ? roomShiftProblems(layer.roomShift, layer.rooms, `shared ${layer.id}`)
            : [],
    );
    return [...own, ...shared];
}
export type GameManifest = z.infer<typeof GameManifestSchema>;

export const HintNodeSchema = z
    .object({
        id: z.string(),
        /** the places it shows in; empty means anywhere, and only with `requires.when` (CHAT-33) */
        locationIds: z.array(z.string()),
        requires: z.object({
            /** only `met` shows the hint (CHAT-32, sdk 0.63.0; an older core drops it) */
            when: ConditionSchema.optional(),
            minDifficulty: z.string().optional(),
            difficulties: z.array(z.string()).optional(),
            age: z.string().optional(),
            objectivesIncomplete: z.array(z.string()).optional(),
            objectivesComplete: z.array(z.string()).optional(),
            inventory: z.array(z.string()).optional(),
            flags: z.array(z.string()).optional(),
        }),
        excludes: z.object({
            inventory: z.array(z.string()).optional(),
            flags: z.array(z.string()).optional(),
            objectivesComplete: z.array(z.string()).optional(),
        }),
        reveals: z.array(z.string()),
        isPlotSpoiler: z.boolean(),
        tiers: z.object({
            '1': z.string(),
            '2': z.string(),
            '3': z.string().optional(),
        }),
    })
    .refine(h => h.locationIds.length > 0 || h.requires.when !== undefined, {
        message:
            'a hint with no locationIds would never show: name its places, or give it a requires.when to show anywhere',
        path: ['locationIds'],
    });
export type HintNode = z.infer<typeof HintNodeSchema>;

export const HintGraphSchema = z.object({
    schemaVersion: z.literal(1),
    gameId: z.string(),
    hints: z.array(HintNodeSchema),
});
export type HintGraph = z.infer<typeof HintGraphSchema>;

/**
 * Locations extracted on the player's PC from their own game files (`local-assets/<id>/manifest.json`),
 * e.g. Doom maps from the player's WAD. Never committed (data-licensing.md).
 */
export const LocalManifestSchema = z.object({
    schemaVersion: z.literal(1),
    locations: z.record(z.string(), LocationMetaSchema),
    /** floors the player's own files give every place (an asset's `sharedLayers` output, MAP-507) */
    sharedLayers: z.array(SharedLayerSchema).optional(),
});
export type LocalManifest = z.infer<typeof LocalManifestSchema>;

/* Pin fields contract 4 (sdk 0.4.0) retired. Parsing drops them like any unknown key, so a
 * manifest built by an older plugin would show those pins as never collected; nothing else in the
 * manifest changed meaning, so one without them reads as it is. */
const RETIRED_PIN_FIELDS = ['chestFlag', 'gsFlag'];
const RawPinsSchema = z.object({
    locations: z.record(
        z.string(),
        z.object({
            map: z
                .object({
                    layers: z.array(
                        z.object({ landmarks: z.array(z.record(z.string(), z.unknown())) }),
                    ),
                })
                .optional(),
        }),
    ),
});

/**
 * Whether built maps carry pin fields this core can no longer evaluate: they are rebuilt, not
 * read. A file of another shape says no, and its schema then says what is wrong with it.
 */
export function usesRetiredPinFields(raw: unknown): boolean {
    const parsed = RawPinsSchema.safeParse(raw);
    if (!parsed.success) return false;
    const pins = Object.values(parsed.data.locations).flatMap(loc =>
        (loc.map?.layers ?? []).flatMap(layer => layer.landmarks),
    );
    return pins.some(pin => RETIRED_PIN_FIELDS.some(f => Object.hasOwn(pin, f)));
}

/* what completes an objective; an empty list completes nothing, so it is no rule */
function ruleOf({
    completedByItems,
    completedByFlags,
    completedBy,
}: CompletionRule): CompletionRule {
    return {
        ...(completedByItems?.length ? { completedByItems } : {}),
        ...(completedByFlags?.length ? { completedByFlags } : {}),
        ...(completedBy ? { completedBy } : {}),
    };
}

/* what completes each objective the registry declares, by id (the schema has them agree) */
function registryRules(locations: Record<string, LocationMeta>): Map<string, CompletionRule> {
    const rules = new Map<string, CompletionRule>();
    for (const loc of Object.values(locations)) {
        for (const obj of loc.objectives ?? [])
            if (!rules.has(obj.id)) rules.set(obj.id, ruleOf(obj));
    }
    return rules;
}

/** The registry with the player's extracted locations over it, and what the player should hear. */
export interface LocalMerge {
    manifest: GameManifest;
    /** local objectives whose rule differed from the registry's (maps built by an older plugin):
     * the registry's replaced it, and a rebuild brings them in step */
    staleObjectives: string[];
    /** objectives only the local maps declare that disagree on what completes them: the local
     * maps are left out and the registry stands alone */
    conflicts: string[];
}

/* The registry's shared floors, with the local ones over any of the same id (their `svg` under
 * the local-assets dir, as a local location's layers are). */
function mergedSharedLayers(
    registry: SharedLayer[] | undefined,
    local: SharedLayer[] | undefined,
    base: string,
): SharedLayer[] | undefined {
    if (!local?.length) return registry;
    const own = local.map(l => ({ ...l, svg: `${base}/${l.svg.replace(/^\/+/, '')}` }));
    const ids = new Set(own.map(l => l.id));
    return [...(registry ?? []).filter(l => !ids.has(l.id)), ...own];
}

/**
 * Overlays local locations on the registry manifest. For an objective id the registry declares,
 * the registry's rule (`completedByItems` / `completedByFlags`) replaces the local one wherever it
 * appears: a plugin update changes the registry before the player rebuilds their maps. A local
 * layer's `svg` is relative to the local-assets game dir, so it is rewritten to an absolute URL
 * under `localBaseUrl`.
 */
export function mergeLocalAssets(
    manifest: GameManifest,
    local: LocalManifest,
    localBaseUrl: string,
): LocalMerge {
    const base = localBaseUrl.replace(/\/+$/, '');
    const locations = { ...manifest.locations };
    const rules = registryRules(manifest.locations);
    const stale = new Set<string>();
    const withRegistryRule = (obj: ObjectiveMeta): ObjectiveMeta => {
        const rule = rules.get(obj.id);
        if (!rule) return obj;
        if (completionRule(obj) !== completionRule(rule)) stale.add(obj.id);
        const {
            completedByItems: _items,
            completedByFlags: _flags,
            completedBy: _by,
            ...rest
        } = obj;
        return { ...rest, ...rule };
    };
    for (const [id, loc] of Object.entries(local.locations)) {
        const map = loc.map && {
            ...loc.map,
            layers: loc.map.layers.map(l => ({
                ...l,
                svg: `${base}/${l.svg.replace(/^\/+/, '')}`,
            })),
        };
        const objectives = loc.objectives?.map(withRegistryRule);
        locations[id] = {
            ...locations[id],
            ...loc,
            ...(map ? { map } : {}),
            ...(objectives ? { objectives } : {}),
        };
    }
    const conflicts = objectiveConflicts(locations);
    const shared = mergedSharedLayers(manifest.sharedLayers, local.sharedLayers, base);
    return conflicts.length > 0
        ? { manifest, staleObjectives: [], conflicts }
        : {
              manifest: { ...manifest, locations, ...(shared ? { sharedLayers: shared } : {}) },
              staleObjectives: [...stale],
              conflicts,
          };
}

/** `mergeLocalAssets`'s manifest, for a caller with no one to tell of stale or conflicting maps. */
export function mergeLocalManifest(
    manifest: GameManifest,
    local: LocalManifest,
    localBaseUrl: string,
): GameManifest {
    return mergeLocalAssets(manifest, local, localBaseUrl).manifest;
}

/** A layer's SVG URL: registry-relative, or already absolute (local overlays). */
export function resolveLayerSvgUrl(registryBaseUrl: string, svg: string): string {
    if (svg.startsWith('/') || /^[a-z]+:/i.test(svg)) return svg;
    return `${registryBaseUrl.replace(/\/+$/, '')}/${svg}`;
}
