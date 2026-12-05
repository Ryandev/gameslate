/*
 * CLI: build local OoT per-check notes from the SoH source.
 *   yarn vite-node games/ship-of-harkinian/tools/check-notes.ts -- [--soh-src DIR] [--out-dir DIR]
 *       [--cache DIR] [--loc-map FILE]
 * The library lives in notes.ts; this file runs on import, so nothing should import it.
 */
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { OOT_LOC_MAP } from './after-assets.js';
import { readLocMapJson, writeCheckNotes } from './notes.js';

const DATA_ROOT = path.join(os.homedir(), '.local/share/gameslate');

async function main(argv: string[]): Promise<number> {
    const { values } = parseArgs({
        args: argv,
        options: {
            'soh-src': { type: 'string' },
            'out-dir': {
                type: 'string',
                default: path.join(DATA_ROOT, 'local-assets/ship-of-harkinian'),
            },
            cache: { type: 'string', default: path.join(DATA_ROOT, 'cache') },
            'loc-map': { type: 'string' },
        },
    });
    const locMapFile = values['loc-map'];
    const locMap = locMapFile ? readLocMapJson(locMapFile) : OOT_LOC_MAP;
    mkdirSync(values['out-dir'], { recursive: true });
    const written = await writeCheckNotes({
        outDir: values['out-dir'],
        locMap,
        cacheRoot: values.cache,
        sohSrc: values['soh-src'],
    });
    return written === undefined ? 1 : 0;
}

/* `yarn vite-node file -- args` may pass the separator through */
const args = process.argv.slice(2);
process.exitCode = await main(args[0] === '--' ? args.slice(1) : args);
