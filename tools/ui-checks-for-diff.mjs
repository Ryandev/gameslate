/**
 * The standalone ui-checks (ui-check-standalone.mjs) a diff touches, and a run of exactly those
 * (DEMO-65..67, #853). A check is touched when a changed path is its own script or a file it
 * loads: the relative imports of the script, followed through .mjs/.ts/.tsx files, and the
 * `./packages/...` paths in the page it builds as text (they are relative to the repo's root).
 *
 *   node tools/ui-checks-for-diff.mjs --list <base>   names them, one per line
 *   node tools/ui-checks-for-diff.mjs --list-webkit <base>   names those that open WebKit
 *   node tools/ui-checks-for-diff.mjs <base>          runs them; exits 1 when one fails
 *
 * `<base>` is a commit: the diff is `<base>...HEAD`. Needs the web build (`yarn build:web`) first
 * when it runs any.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STANDALONE_CHECKS, runStandaloneChecks } from './ui-check-standalone.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* a change to these can change what every check does or whether it runs at all */
const RUNNER_FILES = ['tools/ui-check-standalone.mjs', 'tools/ui-checks-for-diff.mjs'];

const SOURCE_EXTENSIONS = ['', '.ts', '.tsx', '.mjs', '.js', '.css'];

/** The relative specifiers a source names: `from '…'`, `import '…'`, `import('…')`. */
export function importsOf(source) {
    const found = new Set();
    const pattern = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"`])(\.{1,2}\/[^'"`$]+)\1/g;
    for (const m of source.matchAll(pattern)) found.add(m[2]);
    return [...found];
}

/** Repo-relative candidates a specifier may mean, from the importing file's folder, then the root. */
function candidates(specifier, fromFile) {
    const bases = [
        path.posix.join(path.posix.dirname(fromFile), specifier),
        path.posix.normalize(specifier),
    ];
    const out = [];
    for (const base of bases) {
        const withoutJs = base.replace(/\.(m?js)$/, '');
        for (const ext of SOURCE_EXTENSIONS) out.push(base + ext, withoutJs + ext);
    }
    return out;
}

/**
 * Every repo-relative file a script loads, itself included. `files` gives `exists(path)` and
 * `read(path)`; a specifier that names no file is left out (a package, or a generated file).
 */
export function closureOf(script, files) {
    const seen = new Set();
    const queue = [script];
    while (queue.length > 0) {
        const file = queue.pop();
        if (seen.has(file)) continue;
        seen.add(file);
        if (!/\.(mjs|js|ts|tsx)$/.test(file)) continue;
        for (const specifier of importsOf(files.read(file))) {
            const target = candidates(specifier, file).find(c => files.exists(c));
            if (target !== undefined) queue.push(target);
        }
    }
    return seen;
}

/** The checks in `checks` (names in tools/) that the changed repo-relative paths touch. */
export function checksForDiff(changed, files, checks = STANDALONE_CHECKS) {
    if (changed.some(p => RUNNER_FILES.includes(p))) return [...checks];
    const changedSet = new Set(changed);
    return checks.filter(check => {
        const script = `tools/${check}`;
        guardExists(files, script);
        return [...closureOf(script, files)].some(f => changedSet.has(f));
    });
}

function guardExists(files, script) {
    /* a listed check with no file is a broken list: say so rather than skip it */
    if (!files.exists(script))
        throw new Error(`${script} is in STANDALONE_CHECKS but is not in the repo`);
}

/** Whether a check, or a file it loads, takes `webkit` from Playwright. */
export function opensWebkit(check, files) {
    return [...closureOf(`tools/${check}`, files)].some(
        file =>
            file.endsWith('.mjs') &&
            /import\s*\{[^}]*\bwebkit\b[^}]*\}\s*from\s*['"]playwright['"]/.test(files.read(file)),
    );
}

const diskFiles = {
    exists: p => fs.existsSync(path.join(ROOT, p)) && fs.statSync(path.join(ROOT, p)).isFile(),
    read: p => fs.readFileSync(path.join(ROOT, p), 'utf8'),
};

function changedPaths(base) {
    const out = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], {
        cwd: ROOT,
        encoding: 'utf8',
    });
    return out.split('\n').filter(line => line !== '');
}

function main(argv) {
    const listWebkit = argv[0] === '--list-webkit';
    const list = listWebkit || argv[0] === '--list';
    const base = list ? argv[1] : argv[0];
    if (base === undefined) {
        console.error(
            'usage: node tools/ui-checks-for-diff.mjs [--list | --list-webkit] <base commit>',
        );
        return 2;
    }
    const checks = checksForDiff(changedPaths(base), diskFiles);
    if (list) {
        const named = listWebkit ? checks.filter(c => opensWebkit(c, diskFiles)) : checks;
        for (const c of named) console.log(c);
        return 0;
    }
    if (checks.length === 0) {
        console.log('No standalone ui-check is touched by this diff.');
        return 0;
    }
    console.log(`Running ${checks.length} touched ui-check(s): ${checks.join(', ')}`);
    const failures = runStandaloneChecks(checks);
    for (const f of failures) console.error(`FAIL ${f}`);
    return failures.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
