import fs from 'node:fs';
import path from 'node:path';
import { linkProblems } from './links-in.mjs';
import { buildRecordFor } from './pack-show-plan.mjs';

const RECORD_FILE = '.last-build.json';

/**
 * Puts a copy of the maps folder the caller named at `<assetsDir>/<gameId>`, where the daemon of its own reads
 * it, with the build record of `manifest`'s plugin beside it (PACKSHOW-18). `maps` itself is never written to,
 * and a folder holding a link, or being one, is refused before anything is copied: a link could lead into the
 * player's own folders, and a copy that follows it would read them (PACKSHOW-19, 21).
 */
export function stageMaps({
    maps,
    assetsDir,
    gameId,
    manifest,
    builtAt = new Date().toISOString(),
}) {
    const links = linkProblems('--maps', maps);
    if (links.length > 0) throw new Error(links.join('\n'));
    const copy = path.join(assetsDir, gameId);
    fs.cpSync(maps, copy, { recursive: true });
    const built = buildRecordFor(manifest, builtAt);
    if (built.kind === 'none') return;
    const file = path.join(copy, RECORD_FILE);
    fs.rmSync(file, {
        force: true,
    }); /* a record the folder held is replaced, as PACKSHOW-18 says */
    fs.writeFileSync(file, JSON.stringify(built.record));
}
