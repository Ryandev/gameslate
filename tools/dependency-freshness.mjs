#!/usr/bin/env node
/*
 * The nightly dependency freshness check (#226): which direct dependencies have a newer version
 * that has been out for at least `days` days (7), the age the install gate (`npmMinimalAgeGate` in
 * .yarnrc.yml) already lets in. A version younger than that is skipped: it can't be installed yet.
 *
 * The decision is a pure function of the workspaces' direct dependencies, the registry's `time`
 * data and the clock. The registry being unreachable is its own result, never "up to date".
 *
 *   node tools/dependency-freshness.mjs check --out result.json [--root <repository>]
 *   node tools/dependency-freshness.mjs plan --result result.json --existing issues.json --out dir
 *
 * `check` exits 3 when the registry couldn't answer (the result file still says so); the first
 * failed lookup ends it, and a lookup is cut off after a minute. `plan` writes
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

/*
 * The versions above `current` that are at least `days` old and a real, current release: the
 * newest overall, and the newest in `current`'s own major (undefined when that is the same one, or
 * none). A version counts only when the registry still lists it (`time` keeps unpublished ones)
 * and it is not above the `latest` tag.
 */
function newestOldEnough({ name, data, current, now, days }) {
    const listed = new Set(data.versions);
    const latest = parse(data.latest);
    let best;
    let inMajor;
    for (const [version, published] of Object.entries(data.time)) {
        const parsed = parse(version);
        if (!parsed || !listed.has(version) || compare(parsed, current) <= 0) continue;
        if (latest && compare(parsed, latest) > 0) continue;
        const ageDays = (now - Date.parse(published)) / DAY_MS;
        if (Number.isNaN(ageDays)) throw new Error(`${name}@${version}: bad date`);
        if (ageDays < days) continue;
        const found = { version, parsed, ageDays };
        best = newer(best, found);
        if (parsed[0] === current[0]) inMajor = newer(inMajor, found);
    }
    return best && inMajor && inMajor.version !== best.version
        ? [inMajor, best]
        : best
          ? [best]
          : [];
}

/* The higher of two found versions (either may be undefined). */
const newer = (a, b) => (!a || compare(b.parsed, a.parsed) > 0 ? b : a);

/* The registry's answer for a package is usable only when it says what we need to compare. */
const usable = (data, current) =>
    Boolean(data) &&
    typeof data.time === 'object' &&
    data.time !== null &&
    Object.hasOwn(data.time, current) &&
    Array.isArray(data.versions) &&
    data.versions.length > 0 &&
    typeof data.latest === 'string' &&
    parse(data.latest) !== undefined;

/**
 * `workspaces`: `[{ name, dependencies: [{ name, current }] }]`. `registry`: package name →
 * `{ time, versions, latest }` (`time`: version → ISO date; `versions`: the versions the registry
 * lists; `latest`: its `latest` dist-tag), or `undefined` when it couldn't be read. Data that
 * lacks the locked version in `time`, or has no versions or latest, counts as unreadable.
 * Returns `{ status: 'unreachable', reason }` when any package's data is missing, otherwise
 * `{ status: 'checked', stale: [{ workspace, name, current, newer, ageDays, kind }] }`: per
 * dependency, the newest newer version at least `days` old and, when that is a new major, the
 * newest in the current major as well. Prereleases are never offered.
 */
export function findStale({ workspaces, registry, now, days = GATE_DAYS }) {
    const missing = new Set();
    const stale = [];
    for (const ws of workspaces) {
        for (const dep of ws.dependencies) {
            const data = registry[dep.name];
            if (!usable(data, dep.current)) {
                missing.add(dep.name);
                continue;
            }
            const current = parse(dep.current);
            if (!current)
                throw new Error(`${dep.name}: current version ${dep.current} isn't x.y.z`);
            for (const found of newestOldEnough({ name: dep.name, data, current, now, days }))
                stale.push({
                    workspace: ws.name,
                    name: dep.name,
                    current: dep.current,
                    newer: found.version,
                    ageDays: Math.floor(found.ageDays),
                    kind: changeKind(current, found.parsed),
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

/* How long one lookup may take. Overridable for tests (a hung registry must not take 20 minutes). */
const LOOKUP_TIMEOUT_MS = Number(process.env.GAMESLATE_FRESHNESS_TIMEOUT_MS) || 60_000;

/**
 * A package's registry data through yarn: `{ data: { time, versions, latest } }`, or `{ error }`
 * saying in a few words why it couldn't be read. The error never carries the registry's own
 * text. A lookup that outlasts the timeout is killed.
 */
function lookup(name) {
    const r = spawnSync(
        'yarn',
        ['npm', 'info', name, '--fields', 'time,versions,dist-tags', '--json'],
        {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            maxBuffer: 64 * 1024 * 1024,
            timeout: LOOKUP_TIMEOUT_MS,
            killSignal: 'SIGKILL',
        },
    );
    if (r.error?.code === 'ETIMEDOUT') return { error: `timed out after ${LOOKUP_TIMEOUT_MS} ms` };
    if (r.error) return { error: 'yarn could not be run' };
    if (r.status !== 0) return { error: `yarn exited with ${r.status}` };
    try {
        const parsed = JSON.parse(r.stdout);
        return {
            data: {
                time: parsed.time,
                versions: parsed.versions,
                latest: parsed['dist-tags']?.latest,
            },
        };
    } catch {
        // Recovered: unreadable output is reported as the lookup failing, which is an outage.
        return { error: 'yarn printed output that is not JSON' };
    }
}

function check({ out, root }) {
    let result;
    try {
        const workspaces = readWorkspaces(root);
        const names = [...new Set(workspaces.flatMap(w => w.dependencies.map(d => d.name)))];
        const registry = {};
        for (const name of names) {
            const looked = lookup(name);
            /* the first lookup that fails ends the check: one outage, not 35 slow ones */
            if (looked.error) {
                result = {
                    status: 'unreachable',
                    reason: `no registry data for ${name}: ${looked.error}`,
                };
                break;
            }
            registry[name] = looked.data;
        }
        result ??= findStale({ workspaces, registry, now: Date.now() });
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
    if (command === 'check' && f.out)
        process.exit(
            check({ out: f.out, root: f.root ?? fileURLToPath(new URL('..', import.meta.url)) }),
        );
    else if (command === 'plan' && f.result && f.existing && f.out)
        plan({ resultPath: f.result, existingPath: f.existing, out: f.out });
    else {
        console.error(
            'usage: check --out <file> [--root <dir>] | plan --result <f> --existing <f> --out <dir>',
        );
        process.exit(2);
    }
}
