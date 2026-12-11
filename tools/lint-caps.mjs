#!/usr/bin/env node
/**
 * ESLint warning/error caps (the Workspace3 ratchet).
 *
 *   yarn lint:caps            fail if any area's count is ABOVE its cap
 *   yarn lint:caps --update   lower caps to the current counts (never raises them)
 *
 * Caps live in lint-caps.json, one entry per area. A cap may only go down: raising one
 * needs a hand edit with a reason in the commit message.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAPS_FILE = path.join(ROOT, 'lint-caps.json');
const AREAS = [
    'packages/sdk',
    'packages/sources',
    'packages/drive',
    'packages/daemon',
    'packages/web',
    'tools',
    'scripts',
    'tests',
];

function countArea(area) {
    const dir = path.join(ROOT, area);
    if (!fs.existsSync(dir)) return { errors: 0, warnings: 0 };
    let out;
    try {
        out = execFileSync(
            path.join(ROOT, 'node_modules/.bin/eslint'),
            ['--format', 'json', '--no-warn-ignored', area],
            {
                cwd: ROOT,
                encoding: 'utf8',
                maxBuffer: 256 * 1024 * 1024,
                stdio: ['ignore', 'pipe', 'inherit'],
            },
        );
    } catch (err) {
        /* ESLint exits 1 when there are errors; the JSON is still on stdout. (A comment starting
         * with the lowercase tool name is read as an ESLint directive.) */
        out = err.stdout;
        if (!out) throw err;
    }
    const results = JSON.parse(out);
    return results.reduce(
        (acc, r) => ({
            errors: acc.errors + r.errorCount,
            warnings: acc.warnings + r.warningCount,
        }),
        { errors: 0, warnings: 0 },
    );
}

const update = process.argv.includes('--update');
const caps = fs.existsSync(CAPS_FILE) ? JSON.parse(fs.readFileSync(CAPS_FILE, 'utf8')) : {};
const next = { ...caps };
const failures = [];

for (const area of AREAS) {
    const now = countArea(area);
    const cap = caps[area];
    const line = `${area.padEnd(18)} errors ${String(now.errors).padStart(4)}  warnings ${String(now.warnings).padStart(5)}`;
    if (!cap) {
        console.log(`${line}   (new area: cap set)`);
        next[area] = now;
        continue;
    }
    const over = [];
    if (now.errors > cap.errors) over.push(`errors ${now.errors} > cap ${cap.errors}`);
    if (now.warnings > cap.warnings) over.push(`warnings ${now.warnings} > cap ${cap.warnings}`);
    if (over.length) failures.push(`${area}: ${over.join(', ')}`);
    console.log(`${line}   cap ${cap.errors}/${cap.warnings}${over.length ? '   OVER' : ''}`);
    next[area] = {
        errors: Math.min(cap.errors, now.errors),
        warnings: Math.min(cap.warnings, now.warnings),
    };
}

if (update || Object.keys(caps).length === 0) {
    fs.writeFileSync(CAPS_FILE, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Caps written to ${path.relative(ROOT, CAPS_FILE)} (lowered only).`);
}
if (failures.length) {
    console.error(
        `\nLint caps exceeded — fix the new problems (caps only go down):\n  ${failures.join('\n  ')}`,
    );
    process.exit(1);
}
