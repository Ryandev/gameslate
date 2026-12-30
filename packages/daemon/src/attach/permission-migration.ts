import fs from 'node:fs';
import path from 'node:path';
import { PluginIdSchema } from '@mabelguide/sdk';
import { z } from 'zod';
import { PluginFeatureSchema, SWITCHES_UNUSABLE, type PluginFeature } from '../plugins/settings.js';
import type { GameRecord, PermissionContent } from './game-permissions.js';
import { readBlocksFile } from './reading-blocks-file.js';
import { parserWords } from './reading-consents.js';

/*
 * Moving today's settings into the per-game store (docs/specs/settings.md, SETTINGS-266 to 271).
 * It may only keep or reduce what is read: a game on the old block list gets its main switch off;
 * a plugin's old "Read the live game" off is held and becomes each of its games' live switch off
 * (`applyHeldLive`); its old maps switch off is held and becomes each folder offered blocked
 * (the caller blocks them, then `dropHeld`). The old files are read, never changed or deleted.
 */

const PLUGINS_FILE = 'plugins.json';
const OffSchema = z.object({
    off: z.record(z.string(), z.array(PluginFeatureSchema)).default({}),
});

/** What the old files held. */
export interface LegacyState {
    kind: 'ok';
    /** the games on the old block list */
    blockedGames: readonly string[];
    /** the features the old `plugins.json` had off, by plugin id */
    off: Readonly<Record<string, readonly PluginFeature[]>>;
}

/** The one sentence for a plugins.json that can't be read or is damaged (SETTINGS-177, 271): the
 * store reports it as its problem, so every game is blocked until the file is fixed or removed. */
export const LEGACY_PLUGINS_DAMAGED = SWITCHES_UNUSABLE;

/**
 * Reads the old files strictly. A file that is absent is a first run; one that can't be read or
 * doesn't parse is a problem, so nothing is guessed from it (SETTINGS-271).
 */
export function readLegacy(
    configDir: string,
): LegacyState | { kind: 'problem'; reason: string; detail: string } {
    const blocks = readBlocksFile(configDir);
    if (blocks.kind === 'problem') return blocks;
    const off = readOff(path.join(configDir, PLUGINS_FILE));
    if (off.kind === 'problem') return off;
    return { kind: 'ok', blockedGames: blocks.games, off: off.off };
}

function readOff(
    file: string,
):
    | { kind: 'ok'; off: Record<string, PluginFeature[]> }
    | { kind: 'problem'; reason: string; detail: string } {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no plugins.json is the first run, nothing switched off */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', off: {} };
        return { kind: 'problem', reason: LEGACY_PLUGINS_DAMAGED, detail: parserWords(e) };
    }
    try {
        const parsed = OffSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', off: parsed.data.off };
    } catch (e) {
        /* Reported: damaged, so the store reports a problem and every game is Blocked */
        return { kind: 'problem', reason: LEGACY_PLUGINS_DAMAGED, detail: parserWords(e) };
    }
    return { kind: 'problem', reason: LEGACY_PLUGINS_DAMAGED, detail: 'does not match' };
}

/** A key of the old `plugins.json` that no plugin can have as its id (a hand-made one): the store's
 * file can't hold it, so it is left out and said (SETTINGS-303). */
export const isPluginId = (id: string): boolean => PluginIdSchema.safeParse(id).success;

/** How many of the old file's keys are no plugin id. */
export const foreignKeyCount = (legacy: LegacyState): number =>
    Object.keys(legacy.off).filter(id => !isPluginId(id)).length;

const BLOCKED_GAME: GameRecord = { read: false, live: true, filesAgain: false };

/** The store the old files make: blocked games off, switched-off plugins held. Pure. */
export function contentFromLegacy(legacy: LegacyState): PermissionContent {
    const held = new Map<string, ReadonlySet<PluginFeature>>();
    for (const [pluginId, features] of Object.entries(legacy.off))
        if (features.length > 0 && isPluginId(pluginId)) held.set(pluginId, new Set(features));
    return {
        games: new Map(legacy.blockedGames.map(id => [id, BLOCKED_GAME])),
        held,
        noMaps: new Set(),
    };
}

/** A plugin that is loaded, with the games it offers. */
export interface LoadedGames {
    pluginId: string;
    gameIds: readonly string[];
}

/** Turns each loaded plugin's held live switch into its games' live switches, off (SETTINGS-267,
 * 270). The hold stays, as the maps hold does (SETTINGS-286, 298): a game a later version of the
 * plugin adds is off too, until the player switches a game on. It never turns anything on. Pure. */
export function applyHeldLive(
    content: PermissionContent,
    plugins: readonly LoadedGames[],
): PermissionContent {
    const games = new Map(content.games);
    for (const { pluginId, gameIds } of plugins) {
        if (!isHeld(content, pluginId, 'live')) continue;
        for (const id of gameIds) {
            const before = games.get(id) ?? { read: true, live: true, filesAgain: false };
            games.set(id, { ...before, live: false });
        }
    }
    return { ...content, games };
}

/** The plugin's `feature` held off (its old plugin-wide switch standing). Pure. */
export function addHeld(
    content: PermissionContent,
    pluginId: string,
    feature: PluginFeature,
): PermissionContent {
    const features = new Set(content.held.get(pluginId) ?? []).add(feature);
    return { ...content, held: new Map(content.held).set(pluginId, features) };
}

/** Whether the game has "build no maps" kept for it (SETTINGS-670). */
export const isNoMaps = (content: PermissionContent, gameId: string) =>
    content.noMaps?.has(gameId) === true;

/** The game's "build no maps" kept (on) or ended (off). Pure. */
export function withNoMaps(
    content: PermissionContent,
    gameId: string,
    on: boolean,
): PermissionContent {
    const noMaps = new Set(content.noMaps ?? []);
    if (on) noMaps.add(gameId);
    else noMaps.delete(gameId);
    return { ...content, noMaps };
}

const withoutFeature = (features: ReadonlySet<PluginFeature>, feature: PluginFeature) =>
    new Set([...features].filter(f => f !== feature));

/** Whether the plugin still has `feature` held (its games' switches are not yet written). */
export const isHeld = (content: PermissionContent, pluginId: string, feature: PluginFeature) =>
    content.held.get(pluginId)?.has(feature) === true;

/** The hold of `feature` for the plugin, once the caller has applied it. Pure. */
export function dropHeld(
    content: PermissionContent,
    pluginId: string,
    feature: PluginFeature,
): PermissionContent {
    const features = content.held.get(pluginId);
    if (!features?.has(feature)) return content;
    return {
        ...content,
        held: new Map(content.held).set(pluginId, withoutFeature(features, feature)),
    };
}
