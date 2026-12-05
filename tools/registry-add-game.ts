/*
 * Adds or updates one plugin game's registry entry from a spec, the way the overnight N64 games
 * were first added by hand. A plugin repo writes the spec from its own data (gameslate-n64:
 * tools/registry-specs.ts).
 *
 *   yarn vite-node tools/registry-add-game.ts <spec.json> [registry dir]
 *
 * The registry dir defaults to GAMESLATE_REGISTRY_DIR, then ../gameslate-registry.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addGame } from './registry-game.js';

/* vite-node drops the script's own path from argv, so the arguments start at 2 */
const [specPath, dirArg] = process.argv.slice(2);
if (!specPath) throw new Error('usage: registry-add-game.ts <spec.json> [registry dir]');
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const registryDir =
    dirArg ?? process.env.GAMESLATE_REGISTRY_DIR ?? resolve(repoRoot, '../gameslate-registry');
const hashed = addGame(registryDir, JSON.parse(readFileSync(specPath, 'utf8')));
console.log(`wrote ${specPath} into ${registryDir} (${hashed} files hashed in channels.json)`);
