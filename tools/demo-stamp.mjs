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

/* What `yarn build` installed into dist/plugins (scripts/fetch-presets.mjs): each pin's sha256,
 * and the ids a GAMESLATE_LOCAL_PLUGINS build replaced. Outside dist, which the deploy copies. */
export const INSTALLED = '.cache/presets-installed.json';

/** Called as a build starts installing plugins: until it ends, nothing it installed is known. */
export function clearInstalled(repoRoot) {
    fs.rmSync(path.join(repoRoot, INSTALLED), { force: true });
}

/** Called once a build has installed every pin, then the local builds over them. */
export function recordInstalled(repoRoot, lock, localIds) {
    const file = path.join(repoRoot, INSTALLED);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const pins = lock.plugins.map(({ id, sha256 }) => ({ id, sha256 }));
    fs.writeFileSync(file, `${JSON.stringify({ pins, local: localIds })}\n`);
}

/**
 * The pins the built plugins aren't, as "<id> <version> (why)": a pin whose release the last build
 * didn't install (pinned since), or one a local build replaced. The version a manifest carries
 * can't tell: a local checkout often carries the version just released.
 */
export function unbuiltPins(repoRoot) {
    const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, LOCK), 'utf8'));
    const file = path.join(repoRoot, INSTALLED);
    const installed = fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, 'utf8'))
        : { pins: [], local: [] };
    return lock.plugins.flatMap(({ id, version, sha256 }) => {
        if (installed.local.includes(id)) return [`${id} ${version} (a local build)`];
        const built = installed.pins.find(p => p.id === id);
        return built?.sha256 === sha256 ? [] : [`${id} ${version} (not built from its release)`];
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
export function checkStaged(repoRoot, env = process.env) {
    const git = args => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', env });
    const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '--', LOCK]);
    if (!staged.trim()) return null;
    const reason = undemoedReason(repoRoot, git(['show', `:${LOCK}`]));
    return reason && `${LOCK} is staged, but ${reason}: run \`yarn build && yarn ui:demo\` first`;
}

/* check-staged: the hook's; check-lock: release-plugins', on the lock as it is on disk */
const COMMANDS = {
    'check-staged': root => checkStaged(root),
    'check-lock': root => undemoedReason(root, fs.readFileSync(path.join(root, LOCK), 'utf8')),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const command = COMMANDS[process.argv[2] ?? ''];
    if (!command) {
        console.error('usage: node tools/demo-stamp.mjs check-staged | check-lock');
        process.exit(2);
    }
    const refused = command(process.cwd());
    if (refused) {
        const by = process.argv[2] === 'check-staged' ? 'pre-commit' : 'demo-stamp';
        console.error(`${by}: ${refused}`);
        process.exit(1);
    }
}
