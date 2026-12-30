/**
 * What the nightly mutation run mutates (docs/specs/mutation.md): its scopes, each a package, the
 * parts each is run in, and the file holding their score floors. Kept apart from
 * mutation-floor.mjs, a script, so the Stryker and Vitest configs can import it.
 *
 *   node tools/mutation-scopes.mjs [scope]   the workflow's matrix, as JSON: every part to run
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FLOOR_FILE = 'mutation-score-floor.json';
export const SCOPES = {
    sdk: 'packages/sdk',
    daemon: 'packages/daemon',
    web: 'packages/web',
};
/* Jobs per scope: a part must finish from nothing well inside the job's two hours, because Stryker
 * saves no verdict from a run that was cut short. From nothing the sdk's took up to 17 minutes and
 * the daemon's 67; in ten parts two of the web's ran out (run 52658157911, 2026-12-30). */
export const PARTS = { sdk: 4, daemon: 6, web: 20 };

/** The matrix entries for one scope, or for every scope ('' or 'all'). */
export function partsToRun(scope) {
    const scopes = scope === '' || scope === 'all' ? Object.keys(SCOPES) : [scope];
    return scopes.flatMap(name => {
        const parts = PARTS[name];
        if (parts === undefined) throw new Error(`no mutation scope is called "${name}"`);
        return Array.from({ length: parts }, (_, i) => ({ scope: name, part: i + 1, parts }));
    });
}

/**
 * The part, from 1, a file belongs to. It hangs on the file's path alone, so a file added
 * elsewhere never moves it to a part whose saved verdicts don't hold it.
 */
export function partOf(file, parts) {
    return (createHash('sha256').update(file).digest().readUInt32BE(0) % parts) + 1;
}

/** Where one part's reports go, and its artifact's name. */
export const partName = (scope, part) => `${scope}-${part}`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log(JSON.stringify({ include: partsToRun(process.argv[2] ?? '') }));
}
