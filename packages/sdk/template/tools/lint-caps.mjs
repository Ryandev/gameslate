#!/usr/bin/env node
/**
 * ESLint error and warning caps, per top folder (the core's ratchet, tools/lint-caps.mjs).
 *
 *   yarn lint:caps            fail if any folder's count is above its cap in lint-caps.json
 *   yarn lint:caps --update   lower the caps to the current counts; a folder with no cap gets one
 *
 * Tracked files and new ones git doesn't ignore are linted (`git ls-files --cached --others
 * --exclude-standard`), so a new file's warnings show here and not first in the full check; the
 * paths check-and-commit is committing (`GAMESLATE_COMMIT_PATHS`) count too. A folder with no cap is capped at 0/0. Caps only go down: raising one is a hand edit
 * with a reason in the commit message. ESLint runs through its API, not its bin, so the script
 * works under Yarn's Plug'n'Play as under node_modules.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMIT_PATHS_ENV } from './check-and-commit.mjs';
import { ESLint } from 'eslint';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAPS_FILE = path.join(ROOT, 'lint-caps.json');
const LINTED = ['*.ts', '*.tsx', '*.mts', '*.cts', '*.js', '*.mjs', '*.cjs'];

/* tracked files and new ones git doesn't ignore (testing.md, "Policy scans"): a file that isn't
 * added yet would otherwise first be linted in the full check */
function trackedFiles() {
    const out = execFileSync(
        'git',
        ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...LINTED],
        {
            cwd: ROOT,
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        },
    );
    return out.split('\0').filter(Boolean);
}

/* the files check-and-commit is about to commit, new ones included, that ESLint would lint */
function committingFiles() {
    const named = (process.env[COMMIT_PATHS_ENV] ?? '').split('\n').filter(Boolean);
    const linted = new RegExp(`\\.(${LINTED.map(g => g.slice(2)).join('|')})$`);
    return named.filter(f => linted.test(f) && fs.existsSync(path.join(ROOT, f)));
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
const files = [...new Set([...trackedFiles(), ...committingFiles()])];
const eslint = new ESLint({ cwd: ROOT, warnIgnored: false });
const counts = countByFolder(files.length ? await eslint.lintFiles(files) : []);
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
    const failed = over.length > 0 && (cap !== undefined || !update);
    if (failed) failures.push(`${folder}: ${over.join(', ')}`);
    console.log(
        `${folder.padEnd(12)} errors ${String(now.errors).padStart(4)}  warnings ${String(now.warnings).padStart(5)}` +
            `   cap ${cap ? `${cap.errors}/${cap.warnings}` : 'none'}${failed ? '   OVER' : ''}`,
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
