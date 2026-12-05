/*
 * Registry builder for both Zelda N64 PC ports: schematic multi-floor SVG maps, map pins and
 * spoiler-safe hints for Ship of Harkinian (Ocarina of Time) and 2 Ship 2 Harkinian (Majora's
 * Mask), then index.json and the channels.json hashes.
 *
 *   yarn vite-node games/zelda/tools/build-registry.ts
 *
 * Inputs (extracted locally from the player's oot.o2r / mm.o2r, never committed), from the
 * environment or .env.local:
 *   ZELDA_GEOM    walkable collision loops per room (zelda-geom.json), required
 *   ZELDA_ACTORS  actor spawns per room (zelda-actors-raw.json), optional
 * Output: GAMESLATE_REGISTRY_DIR (default ../gameslate-registry beside the repo).
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLocalEnv, requireLocalEnv } from '../../../tools/local-env.mjs';
import { MM_HEADER, OOT_HEADER } from './data/headers.js';
import { MM_HINTS } from './data/mm-hints.js';
import { MM_EXTRA_LOCATIONS, MM_ITEMS, MM_SCENES } from './data/mm-scenes.js';
import { OOT_HINTS } from './data/oot-hints.js';
import { OOT_EXTRA_LOCATIONS, OOT_ITEMS, OOT_SCENES } from './data/oot-scenes.js';
import { updateChannels, updateIndex } from './index-channels.js';
import { readActorsBundle, readGeomBundle } from './inputs.js';
import { buildGameRegistry } from './manifest.js';
import type { BuildInputs, GameSpec } from './manifest.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const OOT: GameSpec = {
    gameId: 'ship-of-harkinian',
    shortName: 'SoH',
    bank: 'oot',
    header: OOT_HEADER,
    scenes: OOT_SCENES,
    extraLocations: OOT_EXTRA_LOCATIONS,
    items: OOT_ITEMS,
    hints: OOT_HINTS,
    manifestEnsureAscii: true,
};

const MM: GameSpec = {
    gameId: '2ship2harkinian',
    shortName: '2S2H',
    bank: 'mm',
    header: MM_HEADER,
    scenes: MM_SCENES,
    extraLocations: MM_EXTRA_LOCATIONS,
    items: MM_ITEMS,
    hints: MM_HINTS,
    manifestEnsureAscii: false,
};

function main(): void {
    const env = process.env;
    const inputs: BuildInputs = {
        registryDir: resolve(
            env['GAMESLATE_REGISTRY_DIR'] ?? resolve(REPO_ROOT, '../gameslate-registry'),
        ),
        geom: readGeomBundle(requireLocalEnv('ZELDA_GEOM', 'the extracted zelda-geom.json')),
        actors: readActorsBundle(findLocalEnv('ZELDA_ACTORS')),
    };
    buildGameRegistry(OOT, inputs);
    buildGameRegistry(MM, inputs);
    updateIndex(inputs.registryDir);
    const hashed = updateChannels(inputs.registryDir);
    console.log(
        `Updated index.json (3 games) and channels.json (${hashed} SHA-256 verified files)!`,
    );
}

main();
