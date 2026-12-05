/*
 * Builds the TimeSplitters 2 registry entry (Homefront x86_64 native port + TS2 Redux v0.2.7):
 * walkable floor outlines per portal section (roomId 1..N) from the 10 Story levels' .xbr
 * binaries, bounded by pad/data pathing nodes, rendered as multi-floor schematic SVGs, plus
 * manifest.json, hints.json, the index.json entry and channels.json SHA-256s.
 *
 * Run: yarn vite-node games/timesplitters-2/tools/build-registry.ts
 * Env (or .env.local): TS2_PAKS_DIR (the player's extracted Story paks, required),
 * GAMESLATE_REGISTRY_DIR.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLocalEnv } from '../../../tools/local-env.mjs';
import { HINTS } from './data/hints.js';
import { ITEMS_CATALOG } from './data/items.js';
import { CAPABILITIES, CHIPS, DIFFICULTIES, GAME_ID, INDEX_ENTRY, TITLE } from './data/manifest.js';
import { ARCADE_LOCATIONS, STORY_MISSIONS } from './data/stages.js';
import type { Objective } from './data/stages.js';
import { extractStoryLevelGeometry } from './geometry.js';
import { refreshChannels, updateIndexEntry, writeJson } from './registry-files.js';
import { buildSvgMapForLevel } from './svg-map.js';
import type { MapConfig } from './svg-map.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

interface Location {
    name: string;
    act: string;
    objectives: readonly Objective[];
    map?: MapConfig;
}

function buildStoryLocations(
    paksDir: string,
    mapsDir: string,
    locations: Map<string, Location>,
): void {
    console.log(
        '==> Extracting .xbr geometry & rendering multi-floor SVGs for all 10 TS2 Story missions...',
    );
    for (const { levelId, locationId, name, act, objectives } of STORY_MISSIONS) {
        const geom = extractStoryLevelGeometry(paksDir, levelId);
        const map = buildSvgMapForLevel({ levelId, locationId, geom, mapsDir });
        locations.set(locationId, { name, act, objectives, map });
        console.log(
            `  [L${String(levelId).padStart(2, '0')}] ${locationId.padEnd(15)}: ${map.layers.length} layers, ` +
                `${geom.rooms.size}/${geom.allRooms.length} sections rendered`,
        );
    }
}

function main(): void {
    const paksDir = requireLocalEnv('TS2_PAKS_DIR', "the player's extracted TS2 Story paks");
    const registryDir = resolve(
        process.env.GAMESLATE_REGISTRY_DIR ?? join(REPO_ROOT, '../gameslate-registry'),
    );
    const gameDir = join(registryDir, 'games', GAME_ID);
    const mapsDir = join(gameDir, 'maps');
    mkdirSync(mapsDir, { recursive: true });

    const locations = new Map<string, Location>();
    buildStoryLocations(paksDir, mapsDir, locations);
    for (const { locationId, name, act } of ARCADE_LOCATIONS) {
        locations.set(locationId, { name, act, objectives: [] });
    }

    writeJson(join(gameDir, 'manifest.json'), {
        schemaVersion: 1,
        gameId: GAME_ID,
        requiresStateSchema: 1,
        title: TITLE,
        capabilities: CAPABILITIES,
        difficulties: DIFFICULTIES,
        chips: CHIPS,
        locations,
        items: ITEMS_CATALOG,
    });
    writeJson(join(gameDir, 'hints.json'), { schemaVersion: 1, gameId: GAME_ID, hints: HINTS });
    updateIndexEntry(registryDir, GAME_ID, INDEX_ENTRY);
    const hashed = refreshChannels(registryDir);
    console.log(`==> Wrote ${GAME_ID} registry (${hashed} total hashed files in channels.json).`);
}

main();
