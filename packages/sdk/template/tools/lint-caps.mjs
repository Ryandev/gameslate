#!/usr/bin/env node
/**
 * ESLint error and warning caps, per top folder (the core's ratchet, tools/lint-caps.mjs).
 *
 *   yarn lint:caps            fail if any folder's count is above its cap in lint-caps.json
 *   yarn lint:caps --update   lower the caps to the current counts; a folder with no cap gets one
 *
 * Only tracked files are linted (`git ls-files`): work in progress that isn't added yet doesn't
 * count. A folder with no cap is capped at 0/0. Caps only go down: raising one is a hand edit
 * with a reason in the commit message.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAPS_FILE = path.join(ROOT, 'lint-caps.json');
const LINTED = ['*.ts', '*.tsx', '*.mts', '*.cts', '*.js', '*.mjs', '*.cjs'];

function trackedFiles() {
    const out = execFileSync('git', ['ls-files', '-z', '--', ...LINTED], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    return out.split('\0').filter(Boolean);
}

/* ESLint's JSON results, one per file; it exits 1 when there are errors, with the JSON still on stdout */
function lint(files) {
    if (files.length === 0) return [];
    let out;
    try {
        out = execFileSync(
            path.join(ROOT, 'node_modules/.bin/eslint'),
            ['--format', 'json', '--no-warn-ignored', '--', ...files],
            {
                cwd: ROOT,
                encoding: 'utf8',
                maxBuffer: 256 * 1024 * 1024,
                stdio: ['ignore', 'pipe', 'inherit'],
            },
        );
    } catch (err) {
        out = err.stdout;
        if (!out) throw err;
    }
    return JSON.parse(out);
}

function countByFolder(results) {
    const counts = {};
    for (const r of results) {
        const rel = path.relative(ROOT, r.filePath);
        const folder = rel.includes(path.sep) ? rel.split(path.sep)[0] : '.';
        const c = (counts[folder] ??= { errors: 0, warnings: 0 });
        c.errors += r.errorCount;
        c.warnings += r.warningCount;
    }
    return counts;
}

const update = process.argv.includes('--update');
const caps = fs.existsSync(CAPS_FILE) ? JSON.parse(fs.readFileSync(CAPS_FILE, 'utf8')) : {};
const counts = countByFolder(lint(trackedFiles()));
const next = {};
const failures = [];

for (const folder of [...new Set([...Object.keys(caps), ...Object.keys(counts)])].sort()) {
    const now = counts[folder] ?? { errors: 0, warnings: 0 };
    const cap = caps[folder];
    const limit = cap ?? { errors: 0, warnings: 0 };
    const over = [];
    if (now.errors > limit.errors) over.push(`errors ${now.errors} > cap ${limit.errors}`);
    if (now.warnings > limit.warnings)
        over.push(`warnings ${now.warnings} > cap ${limit.warnings}`);
    /* --update gives an uncapped folder its count; a capped one still may not rise */
    if (over.length && (cap || !update)) failures.push(`${folder}: ${over.join(', ')}`);
    console.log(
        `${folder.padEnd(12)} errors ${String(now.errors).padStart(4)}  warnings ${String(now.warnings).padStart(5)}` +
            `   cap ${cap ? `${cap.errors}/${cap.warnings}` : 'none'}${over.length ? '   OVER' : ''}`,
    );
    next[folder] = cap
        ? {
              errors: Math.min(cap.errors, now.errors),
              warnings: Math.min(cap.warnings, now.warnings),
          }
        : now;
}

if (update) {
    fs.writeFileSync(CAPS_FILE, `${JSON.stringify(next, null, 2)}\n`);
    console.log(
        'Caps written to lint-caps.json (lowered; a folder without one capped at its count).',
    );
}
if (failures.length) {
    console.error(
        `\nLint caps exceeded: fix the new problems (caps only go down; run eslint on the folder to see them):\n  ${failures.join('\n  ')}`,
    );
    process.exit(1);
}
