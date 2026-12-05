import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pyJsonDumps } from '../../shared/tools/py.js';
import { toHintNode } from './hints.js';
import type { HintSpec } from './hints.js';
import type { ActorsBundle, Bank, GeomBundle } from './inputs.js';
import { preserveExternalLandmarks } from './preserve.js';
import { readPyJson } from '../../shared/tools/py-json.js';
import { buildSceneMap } from './scene-map.js';
import type { SceneMap } from './scene-map.js';

export interface Objective {
    id: string;
    label: string;
    completedByItems?: string[];
    completedByFlags?: string[];
}

export interface SceneSpec {
    id: string;
    name: string;
    act: string;
    /** Scene key in the extracted geometry and actor dumps. */
    scene: string;
    objectives?: Objective[];
}

export interface ExtraLocationSpec {
    id: string;
    name: string;
    act: string;
}

export interface ItemSpec {
    name: string;
    category: string;
}

export interface ManifestHeader {
    title: string;
    capabilities: string[];
    difficulties: Record<string, { label: string; rank: number }>;
    chips: Array<{ id: string; label: string; prompt: string }>;
}

export interface GameSpec {
    gameId: string;
    /** Short name for progress output. */
    shortName: string;
    bank: Bank;
    header: ManifestHeader;
    scenes: readonly SceneSpec[];
    extraLocations: readonly ExtraLocationSpec[];
    items: Readonly<Record<string, ItemSpec>>;
    hints: readonly HintSpec[];
    /** json.dumps(ensure_ascii=…) as the published manifest was written. */
    manifestEnsureAscii: boolean;
}

export interface Location {
    name: string;
    act: string;
    objectives?: Objective[];
    map?: SceneMap;
}

export interface Manifest {
    schemaVersion: 1;
    gameId: string;
    requiresStateSchema: 1;
    title: string;
    capabilities: string[];
    difficulties: ManifestHeader['difficulties'];
    locations: Record<string, Location>;
    items: Readonly<Record<string, ItemSpec>>;
    chips: ManifestHeader['chips'];
}

export interface BuildInputs {
    registryDir: string;
    geom: GeomBundle;
    actors: ActorsBundle;
}

function buildLocations(
    game: GameSpec,
    inputs: BuildInputs,
    mapsDir: string,
): Record<string, Location> {
    const locations: Record<string, Location> = {};
    for (const { id, name, act, scene, objectives } of game.scenes) {
        const geom = inputs.geom[game.bank][scene];
        if (!geom) throw new Error(`${game.gameId}: no geometry for scene ${scene}`);
        const loc: Location = { name, act };
        if (objectives?.length) loc.objectives = objectives;
        loc.map = buildSceneMap({
            gameSlug: game.gameId,
            bank: game.bank,
            locId: id,
            sceneKey: scene,
            scene: geom,
            sceneActors: inputs.actors[game.bank][scene],
            mapsDir,
        });
        locations[id] = loc;
    }
    for (const { id, name, act } of game.extraLocations) locations[id] = { name, act };
    return locations;
}

const writeJson = (path: string, value: unknown, ensureAscii = true): void =>
    writeFileSync(path, `${pyJsonDumps(value, { indent: 2, ensureAscii })}\n`);

/** Writes games/<id>/{manifest.json,hints.json,maps/*.svg} for one Zelda port. */
export function buildGameRegistry(game: GameSpec, inputs: BuildInputs): void {
    const gameDir = join(inputs.registryDir, 'games', game.gameId);
    const mapsDir = join(gameDir, 'maps');
    mkdirSync(mapsDir, { recursive: true });
    const locations = buildLocations(game, inputs, mapsDir);
    const manifest: Manifest = {
        schemaVersion: 1,
        gameId: game.gameId,
        requiresStateSchema: 1,
        title: game.header.title,
        capabilities: game.header.capabilities,
        difficulties: game.header.difficulties,
        locations,
        items: game.items,
        chips: game.header.chips,
    };
    const manifestPath = join(gameDir, 'manifest.json');
    if (existsSync(manifestPath)) {
        const kept = preserveExternalLandmarks(manifest, readPyJson(manifestPath));
        if (kept) {
            console.log(
                `Preserved ${kept} externally-added ${game.shortName} landmarks from the existing manifest.`,
            );
        }
    }
    writeJson(manifestPath, manifest, game.manifestEnsureAscii);
    writeJson(join(gameDir, 'hints.json'), {
        schemaVersion: 1,
        gameId: game.gameId,
        hints: game.hints.map(toHintNode),
    });
    console.log(
        `Wrote ${game.shortName} manifest (${Object.keys(locations).length} locations, ` +
            `${Object.keys(game.items).length} items) and ${game.hints.length} hints!`,
    );
}
