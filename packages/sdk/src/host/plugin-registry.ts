import fs from 'node:fs';
import path from 'node:path';
import type { z } from 'zod';
import type { GamePack } from '../pack/pack.js';
import { pinCellProblems } from '../map/cells.js';
import { declaredPinCategories, undeclaredPinCategories } from '../map/pin-categories.js';
import { conditionReferenceProblems } from '../catalogue/catalogue.js';
import { HINT_WHEN_SDK, type PluginManifest } from '../plugin-package/manifest.js';
import { compareVersions } from '../plugin-package/permissions.js';
import {
    GameManifestSchema,
    HintGraphSchema,
    type GameManifest,
    type HintGraph,
} from '../registry.js';

/*
 * A plugin's registry data: the committed, simplified map data for its games, served by the core
 * at `/registry/games/<gameId>/…` (docs/plugin-architecture.md). In a plugin folder and in its
 * build it is
 *
 *   registry/games/<gameId>/manifest.json   GameManifestSchema (a layer's `svg` is
 *                                           `games/<gameId>/maps/<file>.svg`)
 *   registry/games/<gameId>/hints.json      HintGraphSchema, optional
 *   registry/games/<gameId>/maps/*.svg      schematic floorplans, from a fixed set of tags
 *
 * Nothing else. It is untrusted input, so the core checks it here before serving any of it.
 */

export const REGISTRY_DIR = 'registry';

/* Shapes and text only: the web app draws these, so no script, links, styles or embedded content. */
const SVG_TAGS = new Set([
    'svg',
    'g',
    'path',
    'polygon',
    'polyline',
    'rect',
    'circle',
    'line',
    'text',
    'title',
]);
const UNSAFE_SVG = [/\son[a-z]+\s*=/i, /javascript:/i, /<!DOCTYPE/i, /<!ENTITY/i, /href\s*=/i];
const BARE_AMPERSAND = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

/** Why an SVG can't be served (a tag outside the set, a script hook, a bare `&`), or null. */
export function svgProblem(text: string): string | null {
    const unsafe = UNSAFE_SVG.find(re => re.test(text));
    if (unsafe) return `matches ${unsafe.source}`;
    if (BARE_AMPERSAND.test(text)) return 'has a bare &';
    for (const m of text.matchAll(/<\/?([a-zA-Z][\w:.-]*)/g)) {
        const tag = m[1] ?? '';
        if (!SVG_TAGS.has(tag)) return `has a <${tag}> tag`;
    }
    return null;
}

function readJson<O, I>(file: string, schema: z.ZodType<O, z.ZodTypeDef, I>): O | string {
    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        /* Recovered: the result is the problem text (the `O | string` this returns). */
        return `unreadable (${e instanceof Error ? e.message : String(e)})`;
    }
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;
    return parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ');
}

const entriesOf = (dir: string) => fs.readdirSync(dir, { withFileTypes: true });

/** Why a game's maps can't be served (an unsafe SVG, a layer naming one that isn't there), or null. */
function mapsProblem(dir: string, manifest: GameManifest): string | null {
    const mapsDir = path.join(dir, 'maps');
    const maps = fs.existsSync(mapsDir) ? entriesOf(mapsDir) : [];
    for (const e of maps) {
        if (!e.isFile() || !e.name.endsWith('.svg')) return `unexpected maps/${e.name}`;
        const problem = svgProblem(fs.readFileSync(path.join(mapsDir, e.name), 'utf8'));
        if (problem) return `maps/${e.name} ${problem}`;
    }
    const svgs = new Set(maps.map(e => `games/${manifest.gameId}/maps/${e.name}`));
    for (const [locationId, location] of Object.entries(manifest.locations)) {
        const missing = location.map?.layers.find(layer => !svgs.has(layer.svg));
        if (missing) {
            return `${locationId}'s layer ${missing.id} names ${missing.svg}, which isn't in its maps/`;
        }
    }
    /* MAP-644: a shared floor names a file of the game's own maps/, as a place's floor does */
    const sharedMissing = (manifest.sharedLayers ?? []).find(layer => !svgs.has(layer.svg));
    if (sharedMissing) {
        return `shared layer ${sharedMissing.id} names ${sharedMissing.svg}, which isn't in its maps/`;
    }
    return null;
}

/* A hint gated on an objective the manifest doesn't declare can only read it from the state, which
 * the sdk can't tell from a typo: the manifest declares every one a hint names. */
function undeclaredHintObjectives(hints: HintGraph, manifest: GameManifest): string[] {
    const declared = new Set(
        Object.values(manifest.locations).flatMap(l => (l.objectives ?? []).map(o => o.id)),
    );
    const named = hints.hints.flatMap(h => [
        ...(h.requires.objectivesComplete ?? []),
        ...(h.requires.objectivesIncomplete ?? []),
        ...(h.excludes.objectivesComplete ?? []),
    ]);
    return [...new Set(named.filter(id => !declared.has(id)))];
}

/** One game's manifest, or why its folder can't be served. */
function inspectGame(gamesDir: string, gameId: string): GameManifest | string {
    const dir = path.join(gamesDir, gameId);
    const stray = entriesOf(dir)
        .filter(e =>
            e.isDirectory() ? e.name !== 'maps' : !['manifest.json', 'hints.json'].includes(e.name),
        )
        .map(e => e.name);
    if (stray.length) return `unexpected ${stray.join(', ')}`;
    const manifest = readJson(path.join(dir, 'manifest.json'), GameManifestSchema);
    if (typeof manifest === 'string') return `manifest.json: ${manifest}`;
    if (manifest.gameId !== gameId) return `manifest.json says it is ${manifest.gameId}`;
    if (fs.existsSync(path.join(dir, 'hints.json'))) {
        const hints = readJson(path.join(dir, 'hints.json'), HintGraphSchema);
        if (typeof hints === 'string') return `hints.json: ${hints}`;
        if (hints.gameId !== gameId) return `hints.json says it is ${hints.gameId}`;
        const undeclared = undeclaredHintObjectives(hints, manifest);
        if (undeclared.length)
            return `hints.json gates on objectives manifest.json doesn't declare: ${undeclared.join(', ')}`;
    }
    return mapsProblem(dir, manifest) ?? manifest;
}

/**
 * The games a built (or source) plugin folder carries registry data for, with their manifests
 * (checked, so the core can keep them), or why it can't be used: a game its manifest doesn't
 * list, a file that fails its schema, an SVG outside the safe set.
 */
export function inspectPluginRegistry(
    dir: string,
    manifest: PluginManifest,
): { games: string[]; manifests: Record<string, GameManifest> } | string {
    const root = path.join(dir, REGISTRY_DIR);
    if (!fs.existsSync(root)) return { games: [], manifests: {} };
    const stray = entriesOf(root)
        .filter(e => !(e.isDirectory() && e.name === 'games'))
        .map(e => e.name);
    if (stray.length) return `registry: unexpected ${stray.join(', ')}`;
    const gamesDir = path.join(root, 'games');
    const listed = new Set(manifest.games.map(g => g.id));
    const manifests: Record<string, GameManifest> = {};
    for (const e of entriesOf(gamesDir)) {
        if (!e.isDirectory()) return `registry: unexpected games/${e.name}`;
        if (!listed.has(e.name)) {
            return `registry: carries ${e.name}, which its manifest doesn't list`;
        }
        const game = inspectGame(gamesDir, e.name);
        if (typeof game === 'string') return `registry/games/${e.name}: ${game}`;
        manifests[e.name] = game;
    }
    return { games: Object.keys(manifests).sort(), manifests };
}

/** A game's registry manifest from a plugin folder `inspectPluginRegistry` passed; throws if it
 * no longer parses. */
export function readRegistryManifest(dir: string, gameId: string): GameManifest {
    const file = path.join(dir, REGISTRY_DIR, 'games', gameId, 'manifest.json');
    const manifest = readJson(file, GameManifestSchema);
    /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed string itself; a guard() closure can't narrow it */
    if (typeof manifest === 'string') throw new Error(`${file}: ${manifest}`);
    return manifest;
}

/**
 * Registry pins in a category their game's pack doesn't declare, one line per category
 * (`undeclaredPinCategories`), for `mabel-plugin validate`. `games` are the ones
 * `inspectPluginRegistry` passed. The core's loader doesn't refuse these (the pins still draw,
 * and a whole plugin shouldn't fail to load over a toggle), so the author hears it here.
 */
export function registryPinCategoryProblems(
    dir: string,
    games: readonly string[],
    packs: readonly Pick<GamePack, 'id' | 'catalogue'>[],
): string[] {
    return games.flatMap(gameId => {
        const manifest = readRegistryManifest(dir, gameId);
        const declared = declaredPinCategories(packs, gameId);
        return undeclaredPinCategories(gameId, manifest.locations, declared);
    });
}

/** Registry pins naming a map cell their layer's `exploredWhen` doesn't (MAP-124), for
 * `mabel-plugin validate`; the loader accepts them, and the map draws such a pin. */
export function registryPinCellProblems(dir: string, games: readonly string[]): string[] {
    return games.flatMap(gameId =>
        pinCellProblems(gameId, readRegistryManifest(dir, gameId).locations),
    );
}

/**
 * Problems with the `requires.when` of a game's written hints, for `mabel-plugin validate`
 * (CHAT-34, CHAT-35): a `when` reading an item, counter, mission, flag set or variant the game's
 * pack doesn't declare, a game with a `when` and no pack to check it against, and a plugin whose
 * `minSdk` is below `HINT_WHEN_SDK` (an older core drops the field). `games` are the ones
 * `inspectPluginRegistry` passed. Flags are not declared by a pack, so none is checked.
 */
export function registryHintWhenProblems(
    dir: string,
    games: readonly string[],
    packs: readonly Pick<GamePack, 'id' | 'catalogue'>[],
    minSdk: string | undefined,
): string[] {
    return games.flatMap(gameId => {
        const file = path.join(dir, REGISTRY_DIR, 'games', gameId, 'hints.json');
        if (!fs.existsSync(file)) return [];
        const hints = readJson(file, HintGraphSchema);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed string itself; a guard() closure can't narrow it */
        if (typeof hints === 'string') throw new Error(`${file}: ${hints}`);
        const withWhen = hints.hints.flatMap(h =>
            h.requires.when ? [{ id: h.id, when: h.requires.when }] : [],
        );
        if (withWhen.length === 0) return [];
        const sdkProblems =
            minSdk !== undefined && compareVersions(minSdk, HINT_WHEN_SDK) >= 0
                ? []
                : [
                      `${gameId}: its hints use \`when\`, which an older app drops: set "minSdk": "${HINT_WHEN_SDK}" or later in manifest.json (it says ${minSdk ?? 'none'})`,
                  ];
        const pack = packs.find(p => p.id === gameId);
        if (!pack) {
            return [
                ...sdkProblems,
                `${gameId}: its hints use \`when\` and no loaded pack is for ${gameId}, so what they read can't be checked`,
            ];
        }
        return [
            ...sdkProblems,
            ...withWhen.flatMap(({ id, when }) =>
                conditionReferenceProblems(pack.catalogue, `${gameId} hint "${id}" when`, when),
            ),
        ];
    });
}
