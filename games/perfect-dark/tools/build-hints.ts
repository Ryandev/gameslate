/*
 * Perfect Dark hint graph builder (TS port of the retired tools/build-pd-hints.py, verified
 * byte-identical). Writes games/perfect-dark/hints.json into the registry (env
 * GAMESLATE_REGISTRY_DIR). channels.json is rehashed by the Zelda builder, which runs last in
 * `yarn registry:build`.
 *
 *   yarn vite-node games/perfect-dark/tools/build-hints.ts
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pyJsonDumps } from '../../shared/tools/py.js';
import { HINTS } from './data/hints.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const REGISTRY_DIR =
    process.env.GAMESLATE_REGISTRY_DIR ?? path.resolve(REPO_ROOT, '../gameslate-registry');
const HINTS_OUT = path.join(REGISTRY_DIR, 'games/perfect-dark/hints.json');

writeFileSync(
    HINTS_OUT,
    `${pyJsonDumps({ schemaVersion: 1, gameId: 'perfect-dark', hints: HINTS }, { indent: 2 })}\n`,
);
console.log(
    `Wrote ${HINTS_OUT} with ${HINTS.length} gated 3-tier hint nodes across all 22 locations!`,
);
