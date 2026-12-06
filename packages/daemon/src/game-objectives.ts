import fs from 'node:fs';
import path from 'node:path';
import {
    GameManifestSchema,
    LocalManifestSchema,
    mergeLocalOrRegistry,
    objectivesById,
    variantShuffling,
    type Catalogue,
    type GameState,
    type ObjectiveMeta,
} from '@gameslate/sdk';
import { registryFile } from './http-routes.js';
import type { ObjectiveRules } from './views.js';

/*
 * A game's objectives as the app sees them: its registry manifest with the maps extracted on this
 * PC over it. The daemon needs them to tell, from items and flags, when an objective is finished
 * (session events), as the web app does for its panels.
 */

const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The game's objectives by id; none when it has no registry entry (a game without one yet). */
export function loadGameObjectives(
    registry: ReadonlyMap<string, string>,
    localAssetsDir: string | undefined,
    gameId: string,
): Map<string, ObjectiveMeta> {
    const file = registryFile(registry, `games/${gameId}/manifest.json`);
    if (!file) return new Map();
    /* the plugin loader validated it; a registry that fails now is broken: throw */
    const manifest = GameManifestSchema.parse(readJson(file));
    const localFile = localAssetsDir && path.join(localAssetsDir, gameId, 'manifest.json');
    if (!localFile || !fs.existsSync(localFile)) return objectivesById(manifest);
    const local = LocalManifestSchema.safeParse(readJson(localFile));
    /* a broken extraction is reported, and the registry stands, as the web app does */
    if (!local.success) {
        console.error(`[objectives] ${gameId}: local-assets manifest.json is invalid`);
        return objectivesById(manifest);
    }
    const merged = mergeLocalOrRegistry(manifest, local.data, '');
    for (const problem of merged.problems) console.error(`[objectives] ${gameId}: ${problem}`);
    return objectivesById(merged.manifest);
}

/** Each game's objective rules, its manifest loaded when first needed and again once forgotten. */
export class GameObjectiveRules {
    private readonly loaded = new Map<string, ReadonlyMap<string, ObjectiveMeta>>();

    constructor(
        private readonly load: (gameId: string) => ReadonlyMap<string, ObjectiveMeta>,
        private readonly catalogueOf: (gameId: string) => Catalogue | undefined,
    ) {}

    /** What decides the game's objectives beyond its own report, for this state's variant. */
    of(gameId: string, state: GameState): ObjectiveRules {
        let objectives = this.loaded.get(gameId);
        if (!objectives) {
            objectives = this.load(gameId);
            this.loaded.set(gameId, objectives);
        }
        return { objectives, shuffling: variantShuffling(state, this.catalogueOf(gameId)) };
    }

    /** New local maps for one game (an extraction ran). */
    forget(gameId: string): void {
        this.loaded.delete(gameId);
    }

    /** A new registry (plugins reloaded). */
    forgetAll(): void {
        this.loaded.clear();
    }
}
