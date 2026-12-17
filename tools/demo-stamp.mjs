#!/usr/bin/env node
/*
 * What `yarn ui:demo` last passed on, so a commit of plugin pins can refuse pins the demo never
 * ran: the pre-commit hook runs `node tools/demo-stamp.mjs check-staged`, which refuses a staged
 * plugins.lock.json unless the demo passed on exactly those pins, built (dist/plugins). The key is
 * the lock's text, not the whole tree: agents edit the shared tree while a demo runs, and what a
 * pin changes is the plugins the demo draws.
 *
 * Why: on 2026-12-17 shipofharkinian 0.8.7 renamed Quest's "Sage Medallions" to "Medallions"
 * (spoilers), the pin went in through the check, which runs no demo, and `yarn ui:demo` failed on
 * main until `75918c9`: the core's checks read a pack's text the check can't see.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STAMP = '.cache/demo-passed.json';
export const LOCK = 'plugins.lock.json';

const sha256 = text => createHash('sha256').update(text).digest('hex');

/** The pins the built plugins don't match, as "<id> <pinned> (built: <version> | not built)". */
export function unbuiltPins(repoRoot) {
    const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, LOCK), 'utf8'));
    return lock.plugins.flatMap(({ id, version }) => {
        const file = path.join(repoRoot, 'dist', 'plugins', id, 'manifest.json');
        if (!fs.existsSync(file)) return [`${id} ${version} (not built)`];
        const built = JSON.parse(fs.readFileSync(file, 'utf8')).version;
        return built === version ? [] : [`${id} ${version} (built: ${built})`];
    });
}

/**
 * After a demo that passed: records the pins it ran on. Returns null, or why nothing was
 * recorded: the built plugins aren't the pinned ones (a pin since the last `yarn build`, or
 * `GAMESLATE_LOCAL_PLUGINS` builds), so the demo says nothing of the pins.
 */
export function writeDemoStamp(repoRoot) {
    const unbuilt = unbuiltPins(repoRoot);
    if (unbuilt.length) return `the demo ran on plugins other than the pins: ${unbuilt.join(', ')}`;
    const file = path.join(repoRoot, STAMP);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const lock = sha256(fs.readFileSync(path.join(repoRoot, LOCK), 'utf8'));
    fs.writeFileSync(file, `${JSON.stringify({ lock, at: new Date().toISOString() })}\n`);
    return null;
}

/**
 * How `yarn ui:demo` ends: its failures and exit 1, or a pass that records the pins it ran on,
 * or says why not (a run over `onlyGames`, some of the demo's games, says nothing of the others).
 */
export function endDemo({ root, outDir, failures, onlyGames }) {
    if (failures.length) {
        console.error('UI demo check FAILED:\n  ' + failures.join('\n  '));
        process.exit(1);
    }
    console.log(`UI demo check passed (screenshots in ${path.relative(root, outDir)}/demo-*.png)`);
    const unrecorded = onlyGames
        ? `GAMESLATE_DEMO_GAMES ran only ${onlyGames}`
        : writeDemoStamp(root);
    if (unrecorded) console.log(`Pins not recorded as demoed: ${unrecorded}`);
}

/** Why a lock with this text can't be committed (the demo hasn't passed on it), or null. */
export function undemoedReason(repoRoot, lockText) {
    const file = path.join(repoRoot, STAMP);
    if (!fs.existsSync(file)) return 'yarn ui:demo has not passed on this checkout';
    const { lock } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (lock !== sha256(lockText)) return 'yarn ui:demo has not passed on these pins';
    return null;
}

/** The pre-commit hook's check: a staged plugins.lock.json the demo passed on, or a refusal. */
export function checkStaged(repoRoot) {
    const git = args => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
    const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '--', LOCK]);
    if (!staged.trim()) return null;
    const reason = undemoedReason(repoRoot, git(['show', `:${LOCK}`]));
    return reason && `${LOCK} is staged, but ${reason}: run \`yarn build && yarn ui:demo\` first`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    if (process.argv[2] !== 'check-staged') {
        console.error('usage: node tools/demo-stamp.mjs check-staged');
        process.exit(2);
    }
    const refused = checkStaged(process.cwd());
    if (refused) {
        console.error(`pre-commit: ${refused}`);
        process.exit(1);
    }
}
