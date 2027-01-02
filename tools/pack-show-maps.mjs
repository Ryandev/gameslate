import fs from 'node:fs';
import path from 'node:path';
import { buildRecordFor } from './pack-show-plan.mjs';

const RECORD_FILE = '.last-build.json';

/**
 * Puts a copy of the maps folder the caller named at `<assetsDir>/<gameId>`, where the daemon of its own reads
 * it, with the build record of `manifest`'s plugin beside it (PACKSHOW-18). `maps` itself is never written to:
 * the copy follows links, so none of it points back out, and a record it held is removed before ours is written,
 * so a record that was a link is not written through (PACKSHOW-19).
 */
export function stageMaps({
    maps,
    assetsDir,
    gameId,
    manifest,
    builtAt = new Date().toISOString(),
}) {
    const copy = path.join(assetsDir, gameId);
    fs.cpSync(maps, copy, { recursive: true, dereference: true });
    const built = buildRecordFor(manifest, builtAt);
    if (built.kind === 'none') return;
    const file = path.join(copy, RECORD_FILE);
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, JSON.stringify(built.record));
}
