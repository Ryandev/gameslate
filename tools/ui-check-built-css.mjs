/*
 * The built stylesheet a standalone ui-check measures (DEMO-62): the newest .css in the build's
 * assets, refused when it is older than the source it was built from. Shared by
 * ui-check-map-bars.mjs and ui-check-pad-phone.mjs, so the two cannot disagree.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Returns the stylesheet's text; throws, naming `yarn build:web`, when there is none or it is stale. */
export function builtStylesheet(assetsDir, sourceCss) {
    const sheets = fs
        .readdirSync(assetsDir)
        .filter(f => f.endsWith('.css'))
        .map(f => ({
            file: path.join(assetsDir, f),
            mtimeMs: fs.statSync(path.join(assetsDir, f)).mtimeMs,
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
    const newest = sheets[0];
    if (!newest) throw new Error('no built stylesheet: run `yarn build:web` first');
    if (newest.mtimeMs < fs.statSync(sourceCss).mtimeMs)
        throw new Error(
            `the built stylesheet is older than ${path.basename(sourceCss)}: run \`yarn build:web\` first`,
        );
    return fs.readFileSync(newest.file, 'utf8');
}
