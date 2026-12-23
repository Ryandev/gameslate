#!/usr/bin/env node
/*
 * The nightly dependency freshness check (#226): which direct dependencies have a newer version
 * that has been out for at least `days` days (7), the age the install gate (`npmMinimalAgeGate` in
 * .yarnrc.yml) already lets in. A version younger than that is skipped: it can't be installed yet.
 *
 * The decision is a pure function of the workspaces' direct dependencies, the registry's `time`
 * data and the clock. The registry being unreachable is its own result, never "up to date".
 *
 *   node tools/dependency-freshness.mjs check --out result.json
 *   node tools/dependency-freshness.mjs plan --result result.json --existing issues.json --out dir
 *
 * `check` exits 3 when the registry couldn't answer (the result file still says so). `plan` writes
 * `plan.json` and `body-<n>.md` per action: issue text only ever travels as files.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planIssues } from './freshness-issues.mjs';

export const GATE_DAYS = 7;
const DAY_MS = 86_400_000;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

const parse = v => {
    const m = SEMVER.exec(v);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
};

/* Negative, zero or positive, like a comparator, over parsed [major, minor, patch]. */
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const changeKind = (from, to) => (to[0] > from[0] ? 'major' : to[1] > from[1] ? 'minor' : 'patch');

/* The newest version above `current` that is at least `days` old, or undefined. */
function newestOldEnough({ name, time, current, now, days }) {
    let best;
    for (const [version, published] of Object.entries(time)) {
        const parsed = parse(version);
        if (!parsed || compare(parsed, current) <= 0) continue;
        const ageDays = (now - Date.parse(published)) / DAY_MS;
        if (Number.isNaN(ageDays)) throw new Error(`${name}@${version}: bad date`);
        if (ageDays < days) continue;
        if (!best || compare(parsed, best.parsed) > 0) best = { version, parsed, ageDays };
    }
    return best;
}

/**
 * `workspaces`: `[{ name, dependencies: [{ name, current }] }]`. `registry`: package name →
 * the registry's `time` object (version → ISO date), or `undefined` when it couldn't be read.
 * Returns `{ status: 'unreachable', reason }` when any package's data is missing, otherwise
 * `{ status: 'checked', stale: [{ workspace, name, current, newer, ageDays, kind }] }`: per
 * dependency, the newest newer version at least `days` old. Prereleases are never offered.
 */
export function findStale({ workspaces, registry, now, days = GATE_DAYS }) {
    const missing = new Set();
    const stale = [];
    for (const ws of workspaces) {
        for (const dep of ws.dependencies) {
            const time = registry[dep.name];
            if (!time || typeof time !== 'object') {
                missing.add(dep.name);
                continue;
            }
            const current = parse(dep.current);
            if (!current)
                throw new Error(`${dep.name}: current version ${dep.current} isn't x.y.z`);
            const best = newestOldEnough({ name: dep.name, time, current, now, days });
            if (best)
                stale.push({
                    workspace: ws.name,
                    name: dep.name,
                    current: dep.current,
                    newer: best.version,
                    ageDays: Math.floor(best.ageDays),
                    kind: changeKind(current, best.parsed),
                });
        }
    }
    if (missing.size > 0)
        return {
            status: 'unreachable',
            reason: `no registry data for ${[...missing].sort().join(', ')}`,
        };
    return { status: 'checked', stale };
}

/** Version per `name@npm:range` descriptor of a yarn.lock (Yarn 4 format). */
export function parseLock(text) {
    const versions = new Map();
    let keys = [];
    for (const line of text.split('\n')) {
        if (/^"?[^\s#_]/.test(line) && line.endsWith(':')) {
            keys = line.slice(0, -1).replace(/"/g, '').split(', ');
        } else if (/^ {2}version: /.test(line)) {
            for (const key of keys) versions.set(key, line.slice(11).replace(/"/g, ''));
        }
    }
    return versions;
}

const PROTOCOL = /^(workspace|file|link|portal|patch|git|github|http|https|npm):/;

/**
 * Direct dependencies (dependencies and devDependencies) of a manifest with their locked
 * versions. Ranges with another protocol (workspace, git) have no registry version and are
 * left out; a registry range missing from the lock throws.
 */
export function directDependencies(manifest, lock) {
    const out = [];
    const all = { ...manifest.dependencies, ...manifest.devDependencies };
    for (const [name, range] of Object.entries(all)) {
        if (PROTOCOL.test(range)) continue;
        const current = lock.get(`${name}@npm:${range}`);
        if (current === undefined)
            throw new Error(`${manifest.name}: ${name}@${range} isn't in yarn.lock`);
        out.push({ name, current });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

function readWorkspaces(root) {
    const lock = parseLock(readFileSync(path.join(root, 'yarn.lock'), 'utf8'));
    const manifests = [JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))];
    const packages = path.join(root, 'packages');
    for (const dir of readdirSync(packages)) {
        const file = path.join(packages, dir, 'package.json');
        if (existsSync(file)) manifests.push(JSON.parse(readFileSync(file, 'utf8')));
    }
    return manifests.map(m => ({
        name: m.name ?? 'root',
        dependencies: directDependencies(m, lock),
    }));
}

/** A package's `time` from the registry through yarn, or `undefined` when it couldn't be read. */
function fetchTime(name) {
    const r = spawnSync('yarn', ['npm', 'info', name, '--fields', 'time', '--json'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error || r.status !== 0) return undefined;
    try {
        return JSON.parse(r.stdout).time;
    } catch {
        // Recovered: unreadable output counts as no data, which findStale reports as unreachable.
        return undefined;
    }
}

function check(out) {
    const root = fileURLToPath(new URL('..', import.meta.url));
    let result;
    try {
        const workspaces = readWorkspaces(root);
        const names = [...new Set(workspaces.flatMap(w => w.dependencies.map(d => d.name)))];
        const registry = Object.fromEntries(names.map(n => [n, fetchTime(n)]));
        result = findStale({ workspaces, registry, now: Date.now() });
    } catch (error) {
        // Reported: the result file says the check couldn't run, and the exit code is 3.
        result = { status: 'unreachable', reason: String(error?.message ?? error).slice(0, 300) };
    }
    writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(
        result.status === 'checked'
            ? `${result.stale.length} dependencies with an update older than ${GATE_DAYS} days`
            : `could not check: ${result.reason}`,
    );
    return result.status === 'checked' ? 0 : 3;
}

/* The check's result, or the "couldn't run" outcome when it wrote none or one we can't read. */
function readResult(resultPath) {
    if (!existsSync(resultPath))
        return { status: 'unreachable', reason: 'the check wrote no result' };
    try {
        const result = JSON.parse(readFileSync(resultPath, 'utf8'));
        if (result?.status === 'unreachable' && typeof result.reason === 'string') return result;
        if (result?.status === 'checked' && Array.isArray(result.stale)) return result;
    } catch {
        // Recovered: unreadable output is reported below as the check not having run.
    }
    return { status: 'unreachable', reason: 'the check wrote a result that could not be read' };
}

function plan({ resultPath, existingPath, out }) {
    /* a missing result file means the check never got to write one: an outage, not "current" */
    const result = readResult(resultPath);
    const existing = JSON.parse(readFileSync(existingPath, 'utf8'));
    const actions = planIssues({ result, existing });
    mkdirSync(out, { recursive: true });
    actions.forEach((a, i) => writeFileSync(path.join(out, `body-${i}.md`), a.body));
    const slim = actions.map(({ op, number, title }) => ({ op, number, title }));
    writeFileSync(path.join(out, 'plan.json'), `${JSON.stringify({ actions: slim }, null, 2)}\n`);
    console.log(`${actions.length} issue action(s)`);
}

/** `--name value` pairs after the subcommand. */
export function flags(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i += 2) {
        const key = argv[i];
        if (!key?.startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad flag ${key}`);
        out[key.slice(2)] = argv[i + 1];
    }
    return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const [command, ...rest] = process.argv.slice(2);
    const f = flags(rest);
    if (command === 'check' && f.out) process.exit(check(f.out));
    else if (command === 'plan' && f.result && f.existing && f.out)
        plan({ resultPath: f.result, existingPath: f.existing, out: f.out });
    else {
        console.error('usage: check --out <file> | plan --result <f> --existing <f> --out <dir>');
        process.exit(2);
    }
}
