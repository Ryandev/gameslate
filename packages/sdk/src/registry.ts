import type { z } from 'zod';
import { closeUpBoxProblems } from './map/close-up.js';
import { roomShiftProblems } from './map/room-shift.js';
import type {
    GameManifest,
    GameManifestObjectSchema,
    LandmarkKind,
    LocalManifest,
    LocationMeta,
    MapLandmark,
    ObjectiveMeta,
    SharedLayer,
} from './registry-schema.js';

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

/**
 * A place's or a floor's levels, broadest first, its own last (MAP-36, sdk 0.16.0). Optional:
 * a plugin that gives none keeps its names as they are.
 */
export const LEVELS_MAX = 8;
export const LEVEL_MAX_CHARS = 64;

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

/* MAP-604: a close picture's box lies inside its floor's canvas (a floor's own, else its place's);
 * a shared floor with no canvas of its own has no place's to hold it to here */
export function manifestCloseUpProblems(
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

/* Pin fields contract 4 (sdk 0.4.0) retired. Parsing drops them like any unknown key, so a
 * manifest built by an older plugin would show those pins as never collected; nothing else in the
 * manifest changed meaning, so one without them reads as it is. */
export const RETIRED_PIN_FIELDS = ['chestFlag', 'gsFlag'];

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
