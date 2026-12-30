import fs from 'node:fs';
import path from 'node:path';
import {
    LocalManifestSchema,
    mergeLocalAssets,
    objectivesById,
    variantShuffling,
    usesRetiredPinFields,
    type Catalogue,
    type GameManifest,
    type GameState,
    type LocalManifest,
    type ObjectiveMeta,
} from '@mabelguide/sdk';
import type { ObjectiveRules } from './views.js';

/*
 * A game's objectives as the app sees them: its registry manifest with the maps extracted on this
 * PC over it. The daemon needs them to tell, from items and flags, when an objective is finished
 * (session events), as the web app does for its panels.
 */

/** What the player hears of extracted maps the registry can't use as they are. */
export const STALE_MAPS = 'maps built by an older plugin; rebuild them';

/* The extracted manifest, or why it can't be read. An extraction writes it in place, so a read
 * can catch it half written: that is a problem to report, not a crash. */
function readLocalManifest(file: string): LocalManifest | string {
    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        /* Recovered: an unreadable objectives file is returned as a problem text for the caller
         * to show, not read as empty */
        return `unreadable (${e instanceof Error ? e.message : String(e)})`;
    }
    if (usesRetiredPinFields(raw)) return STALE_MAPS;
    const parsed = LocalManifestSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.map(i => `${i.path.join('.') || '(root)'} ${i.message}`);
    return `fails its schema: ${issues.join('; ')}`;
}

/**
 * The game's objectives by id: none without a registry manifest (a game without one yet). The
 * registry manifest is the one the plugin loader checked. Extracted maps that can't be read, or
 * that disagree with it, are reported through `log` and the registry's stand.
 */
export function loadGameObjectives(
    registryManifest: GameManifest | undefined,
    localAssetsDir: string | undefined,
    gameId: string,
    log: (line: string) => void,
): Map<string, ObjectiveMeta> {
    if (!registryManifest) return new Map();
    const localFile = localAssetsDir && path.join(localAssetsDir, gameId, 'manifest.json');
    if (!localFile || !fs.existsSync(localFile)) return objectivesById(registryManifest);
    const local = readLocalManifest(localFile);
    if (typeof local === 'string') {
        log(`[objectives] ${gameId}: local-assets manifest.json ${local}; the registry's stand`);
        return objectivesById(registryManifest);
    }
    const merged = mergeLocalAssets(registryManifest, local, '');
    if (merged.staleObjectives.length > 0)
        log(`[objectives] ${gameId}: ${STALE_MAPS} (${merged.staleObjectives.join(', ')})`);
    for (const problem of merged.conflicts) log(`[objectives] ${gameId}: ${problem}`);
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
