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
import { indexText } from './known-plugins-index.mjs';

const STAMP = '.cache/demo-passed.json';
export const LOCK = 'plugins.lock.json';

const sha256 = text => createHash('sha256').update(text).digest('hex');

/* What `yarn build` installed into dist/plugins (scripts/fetch-presets.mjs): each pin's sha256,
 * the ids a GAMESLATE_LOCAL_PLUGINS build replaced, and those builds' versions, which the PC's runner
 * reads to say what a remote demo ran over (remote-check-demo.mjs). Outside dist, which the deploy copies. */
export const INSTALLED = '.cache/presets-installed.json';

/** Called as a build starts installing plugins: until it ends, nothing it installed is known. */
export function clearInstalled(repoRoot) {
    fs.rmSync(path.join(repoRoot, INSTALLED), { force: true });
}

/** Called once a build has installed every pin, then the local builds over them. */
export function recordInstalled(repoRoot, lock, localIds, localVersions = {}) {
    const file = path.join(repoRoot, INSTALLED);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const pins = lock.plugins.map(({ id, sha256 }) => ({ id, sha256 }));
    fs.writeFileSync(file, `${JSON.stringify({ pins, local: localIds, localVersions })}\n`);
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

/* what a demo runs besides the plugins: its daemon and the web app */
const BUILT_CORE = ['dist/gameslate-demo.mjs', 'packages/web/dist/index.html'];

/**
 * Why a demo can't start on this checkout, naming what isn't built and `yarn build`; undefined when
 * all is. `only` asks for one plugin's folder alone. A local build in a pin's place counts as built:
 * which one it is, notInstalled (local-plugins.mjs) asks.
 */
export function notBuiltHere(repoRoot, only) {
    const here = file => fs.existsSync(path.join(repoRoot, file));
    const { plugins } = JSON.parse(fs.readFileSync(path.join(repoRoot, LOCK), 'utf8'));
    const stale = unbuiltPins(repoRoot).filter(pin => !pin.endsWith('(a local build)'));
    const missing = [
        ...(only === undefined ? BUILT_CORE.filter(file => !here(file)) : []),
        ...plugins
            .filter(({ id }) => only === undefined || id === only)
            .filter(
                ({ id }) =>
                    !here(`dist/plugins/${id}/manifest.json`) ||
                    stale.some(pin => pin.startsWith(`${id} `)),
            )
            .map(({ id, version }) => `dist/plugins/${id} (${version})`),
    ];
    return missing.length === 0
        ? undefined
        : `not built here: ${missing.join(', ')}: run yarn build`;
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
 * After a remote demo that passed (remote-demo.mjs): records the lock the PC's demo stamped, the
 * lock of the tree sent, whose text hashes to `lockHash`. The PC wrote its stamp only with every
 * pin built from its release, as writeDemoStamp does here.
 */
export function writeRemoteDemoStamp(repoRoot, lockHash) {
    const file = path.join(repoRoot, STAMP);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
        file,
        `${JSON.stringify({ lock: lockHash, at: new Date().toISOString(), on: 'gaming PC' })}\n`,
    );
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

export const MANIFEST_COPIES = 'tests/fixtures/plugin-manifests';
export const KNOWN_INDEX = 'packages/daemon/src/install/known-plugins.json';

/**
 * The staged lock's pins whose staged manifest copy (pin-plugin.mjs writes one with each pin) is
 * missing or names another version, as "<id> <version> (why)". Why: on 2026-12-18 a pin commit
 * (4ea88139) took another agent's uncommitted pins in the whole lock, but not their copies, and
 * the core's CI failed on plugin-manifests.test.ts until 7287dc79.
 */
export function unmatchedManifests(lockText, showStaged) {
    const { plugins } = JSON.parse(lockText);
    return plugins.flatMap(({ id, version }) => {
        const text = showStaged(`${MANIFEST_COPIES}/${id}.json`);
        if (text === undefined)
            return [`${id} ${version} (no ${MANIFEST_COPIES}/${id}.json staged)`];
        const copied = JSON.parse(text).version;
        return copied === version
            ? []
            : [`${id} ${version} (its staged manifest copy is ${copied})`];
    });
}

/**
 * Whether this is a merge (MERGE_HEAD, read by `git rev-parse --git-path`, which is right in a
 * worktree too) staging a lock whose every pin origin/main already has, entry for entry: those
 * pins were checked and demoed on main, so taking main in needs no second demo (REMOTE-22). No
 * origin/main, a lock main doesn't hold, or a pin it doesn't have: the demo stamp is asked for.
 */
function onlyMainsPins(git, repoRoot, lockText) {
    if (
        !fs.existsSync(
            path.resolve(repoRoot, git(['rev-parse', '--git-path', 'MERGE_HEAD']).trim()),
        )
    )
        return false;
    let mainText;
    try {
        mainText = git(['show', `origin/main:${LOCK}`]);
    } catch {
        return false; /* Recovered: no origin/main, or no lock on it: nothing was checked there */
    }
    const main = new Set(JSON.parse(mainText).plugins.map(entry => JSON.stringify(entry)));
    return JSON.parse(lockText).plugins.every(entry => main.has(JSON.stringify(entry)));
}

/**
 * Whether this commit is on a pins branch (`lead-pins-<n>`): it reaches main as a pull request, whose
 * Release rehearsal runs the whole demo on GitHub (release.yml: a changed plugins.lock.json starts
 * it), so it needs no demo of its own first (REMOTE-31).
 */
function onPinsBranch(git) {
    return /^lead-pins-/.test(git(['rev-parse', '--abbrev-ref', 'HEAD']).trim());
}

/** The pre-commit hook's check: a staged plugins.lock.json the demo passed on, or a refusal. */
export function checkStaged(repoRoot, env = process.env) {
    const git = args => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', env });
    const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '--', LOCK]);
    if (!staged.trim()) return null;
    const lockText = git(['show', `:${LOCK}`]);
    /* the index the commit is made from: `git commit -- <paths>` hands the hook a temporary one */
    const indexed = new Set(
        git(['ls-files', '--cached', '--', MANIFEST_COPIES, KNOWN_INDEX])
            .split('\n')
            .filter(Boolean),
    );
    /* in the index or not, from ls-files: a failing git throws rather than reading as unstaged */
    const showStaged = file => (indexed.has(file) ? git(['show', `:${file}`]) : undefined);
    const unmatched = unmatchedManifests(lockText, showStaged);
    if (unmatched.length)
        return (
            `${LOCK} is staged with pins whose manifest copies aren't: ${unmatched.join(', ')}. ` +
            `Commit each pin with its ${MANIFEST_COPIES}/<id>.json, and only your own pins`
        );
    /* the index the core installs known plugins from is made of the lock and the copies: a pin
     * commit holds the index those make, or CI's tests/known-plugins.test.ts fails on it */
    const stagedIndex = showStaged(KNOWN_INDEX);
    const wanted = indexText(JSON.parse(lockText), id =>
        JSON.parse(showStaged(`${MANIFEST_COPIES}/${id}.json`)),
    );
    if (stagedIndex !== wanted)
        return (
            `${LOCK} is staged without the index its pins make: ${KNOWN_INDEX} is ` +
            `${stagedIndex === undefined ? 'not staged' : 'not what the staged lock and copies make'}. ` +
            'Run node tools/known-plugins-index.mjs and commit it with the pins'
        );
    /* REMOTE-22: the manifest copies and the index above are asked of every lock; only the demo
     * stamp is not asked of pins origin/main already has, or of a pins branch (REMOTE-31) */
    if (onlyMainsPins(git, repoRoot, lockText) || onPinsBranch(git)) return null;
    const reason = undemoedReason(repoRoot, lockText);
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
