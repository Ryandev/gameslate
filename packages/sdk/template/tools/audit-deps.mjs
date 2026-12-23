#!/usr/bin/env node
/*
 * The dependency audit: known advisories (`yarn npm audit`) and licences (`yarn info --manifest`)
 * of every package in yarn.lock, against audit-allowlist.json. Exits 1 on:
 *   - an advisory at or above `--severity` (default high) in a production dependency, the code
 *     that ships to the player (the daemon and web bundles, a plugin's bundle);
 *   - an advisory at or above `--dev-severity` (default critical) in a development-only one;
 *   - a package whose licence isn't permissive (PERMISSIVE), unless the allowlist accepts it;
 *   - an allowlist entry that has expired.
 * Exits 2 when it can't tell (the registry unreachable, yarn failing, output it can't read) or
 * the allowlist is malformed.
 * Dev-only advisories below `--dev-severity` are listed, not failed: most are about dev servers
 * or Windows, which this project doesn't run, and a hundred allowlist lines would bury the one
 * that matters. The `audit-deps` skill says how to triage each.
 *
 * It needs the network (the npm registry), so it runs in CI and `yarn verify`, not `yarn check`.
 *
 * The same file is the core's `tools/audit-deps.mjs` and the plugin template's; the template
 * test fails when they differ.
 *
 * `--json` prints the decision as one JSON object (what the nightly audit's issue sync reads)
 * instead of the text; the exit codes are the same, and on exit 2 nothing is printed to stdout.
 *
 *   yarn audit:deps [--severity high] [--dev-severity critical] [--allowlist audit-allowlist.json] [--json]
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SEVERITIES = ['info', 'low', 'moderate', 'high', 'critical'];

/* SPDX ids that ask only for attribution (which the bundles' THIRD_PARTY_LICENSES.txt carries). */
export const PERMISSIVE = new Set([
    '0BSD',
    'Apache-2.0',
    'BlueOak-1.0.0',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'CC-BY-4.0',
    'CC0-1.0',
    'ISC',
    'MIT',
    'MIT-0',
    'Python-2.0',
    'Unlicense',
]);

/* An accepted risk is looked at again within this many days: the reason may have stopped holding. */
export const MAX_ACCEPT_DAYS = 180;
const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/* A real calendar day: 2026-02-30 and 2099-99-99 match DATE but aren't. */
const isDay = s => {
    const day = new Date(`${s}T00:00:00Z`);
    return DATE.test(s) && !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === s;
};

/** One advisory per line of `yarn npm audit --json`; throws on a line that isn't one. */
export function parseAudit(ndjson) {
    return ndjson
        .split('\n')
        .filter(line => line.trim())
        .map(line => {
            let row;
            try {
                row = JSON.parse(line);
            } catch {
                throw new Error(`yarn npm audit printed something that isn't JSON: ${line}`);
            }
            const c = row?.children;
            if (typeof row?.value !== 'string' || !c || c.ID === undefined || !c.Severity)
                throw new Error(`yarn npm audit printed something that isn't an advisory: ${line}`);
            if (!SEVERITIES.includes(c.Severity))
                throw new Error(`unknown severity "${c.Severity}" for ${row.value}`);
            return {
                id: String(c.ID),
                package: row.value,
                severity: c.Severity,
                title: String(c.Issue ?? ''),
                url: String(c.URL ?? ''),
                versions: Array.isArray(c['Tree Versions']) ? c['Tree Versions'] : [],
                dependents: (Array.isArray(c.Dependents) ? c.Dependents : []).map(d =>
                    String(d).replace(/@virtual:[0-9a-f]+#/, '@'),
                ),
            };
        });
}

/** `{ name, version, licence }` per package of `yarn info -AR --json --manifest`, workspaces left out. */
export function parsePackages(ndjson) {
    return ndjson
        .split('\n')
        .filter(line => line.trim())
        .map(line => JSON.parse(line))
        .filter(row => !String(row.value).includes('@workspace:'))
        .map(row => {
            const at = row.value.indexOf('@', 1);
            const licence = row.children?.Manifest?.License;
            return {
                name: row.value.slice(0, at),
                version: String(row.children?.Version ?? ''),
                /* an object or array is the old non-SPDX form: read as no licence, and failed */
                licence: typeof licence === 'string' ? licence : undefined,
            };
        });
}

/* An SPDX expression as tokens: ids, AND, OR and parentheses. */
const tokens = licence => licence.replace(/[()]/g, ' $& ').trim().split(/\s+/);

/*
 * Reads `or := and (OR and)*`, `and := atom (AND atom)*`, `atom := ( or ) | id` from `toks[at]`;
 * returns [permissive, next index], or undefined when the expression is malformed.
 */
function readOr(toks, at) {
    let left = readAnd(toks, at);
    while (left && toks[left[1]] === 'OR') {
        const right = readAnd(toks, left[1] + 1);
        if (!right) return undefined;
        left = [left[0] || right[0], right[1]];
    }
    return left;
}

function readAnd(toks, at) {
    let left = readAtom(toks, at);
    while (left && toks[left[1]] === 'AND') {
        const right = readAtom(toks, left[1] + 1);
        if (!right) return undefined;
        left = [left[0] && right[0], right[1]];
    }
    return left;
}

function readAtom(toks, at) {
    const tok = toks[at];
    if (tok === '(') {
        const inner = readOr(toks, at + 1);
        return inner && toks[inner[1]] === ')' ? [inner[0], inner[1] + 1] : undefined;
    }
    if (tok === undefined || ['AND', 'OR', ')', 'WITH'].includes(tok)) return undefined;
    return [PERMISSIVE.has(tok), at + 1];
}

/**
 * Whether an SPDX expression is permissive: `A OR B` needs one side, `A AND B` both, AND binding
 * tighter. Anything it can't read (`WITH` exceptions, a stray parenthesis) is not permissive.
 */
export function isPermissive(licence) {
    if (!licence) return false;
    const toks = tokens(licence);
    const read = readOr(toks, 0);
    return read !== undefined && read[1] === toks.length && read[0];
}

function checkEntry(entry, where, keys, today) {
    const problems = [];
    for (const key of keys)
        if (typeof entry?.[key] !== 'string' || !entry[key].trim())
            problems.push(`${where}: "${key}" is missing`);
    if (problems.length) return problems;
    for (const key of ['added', 'expires'])
        if (!isDay(entry[key])) problems.push(`${where}: "${key}" must be a real YYYY-MM-DD day`);
    if (problems.length) return problems;
    if (entry.added > today) problems.push(`${where}: added ${entry.added}, after today`);
    const days = (Date.parse(entry.expires) - Date.parse(entry.added)) / DAY_MS;
    if (days <= 0) problems.push(`${where}: expires before it was added`);
    if (days > MAX_ACCEPT_DAYS)
        problems.push(`${where}: expires more than ${MAX_ACCEPT_DAYS} days after it was added`);
    return problems;
}

/** audit-allowlist.json, checked on `today` (YYYY-MM-DD); throws listing every malformed entry. */
export function parseAllowlist(json, today) {
    const data = JSON.parse(json);
    if (!Array.isArray(data?.advisories) || !Array.isArray(data?.licences))
        throw new Error('the allowlist needs "advisories" and "licences" arrays');
    const common = ['package', 'reason', 'by', 'added', 'expires'];
    const problems = [
        ...data.advisories.flatMap((e, i) => {
            const idOk = typeof e?.id === 'string' || typeof e?.id === 'number';
            return [
                ...(idOk ? [] : [`advisories[${i}]: "id" is missing`]),
                ...checkEntry(e, `advisories[${i}]`, common, today),
            ];
        }),
        ...data.licences.flatMap((e, i) =>
            checkEntry(e, `licences[${i}]`, ['licence', ...common], today),
        ),
    ];
    if (problems.length) throw new Error(`audit-allowlist.json:\n  ${problems.join('\n  ')}`);
    return {
        advisories: data.advisories.map(e => ({ ...e, id: String(e.id) })),
        licences: data.licences,
    };
}

const atLeast = (severity, threshold) =>
    SEVERITIES.indexOf(severity) >= SEVERITIES.indexOf(threshold);

/*
 * Each advisory once, scoped, and sorted against its threshold and the live allowlist entries.
 * An entry counts as used only for an advisory at its threshold: one below it accepts nothing.
 */
function sortAdvisories({ production, all, allowlist, severity, devSeverity }, live, used) {
    const key = a => `${a.package} ${a.id}`;
    const inProduction = new Set(production.map(key));
    const seen = new Set();
    const out = { failing: [], accepted: [], listed: [] };
    for (const a of [...production, ...all]) {
        if (seen.has(key(a))) continue;
        seen.add(key(a));
        const scope = inProduction.has(key(a)) ? 'production' : 'development';
        const entry = allowlist.advisories.find(e => e.id === a.id && e.package === a.package);
        const row = { ...a, scope };
        if (!atLeast(a.severity, scope === 'production' ? severity : devSeverity)) {
            out.listed.push(row);
            continue;
        }
        if (entry) used.add(entry);
        if (entry && live(entry)) out.accepted.push({ ...row, entry });
        else out.failing.push(row);
    }
    return out;
}

/* Packages whose licence isn't permissive: accepted by a live entry, or failing. */
function sortLicences({ packages, allowlist }, live, used) {
    const out = { failing: [], accepted: [] };
    for (const p of packages) {
        if (isPermissive(p.licence)) continue;
        const entry = allowlist.licences.find(
            e => e.package === p.name && e.licence === (p.licence ?? 'none'),
        );
        if (entry) used.add(entry);
        if (entry && live(entry)) out.accepted.push({ ...p, entry });
        else out.failing.push(p);
    }
    return out;
}

/**
 * What the audit found, sorted into what fails and what doesn't. `production` and `all` are the
 * advisories of the two audits; an advisory in `all` but not `production` is development-only.
 * `today` is YYYY-MM-DD. A licence entry for a package with no licence field names it `none`.
 */
export function decide(input) {
    const { allowlist, today } = input;
    const live = e => e.expires >= today;
    const used = new Set();
    const advisories = sortAdvisories(input, live, used);
    const licences = sortLicences(input, live, used);
    const entries = [...allowlist.advisories, ...allowlist.licences];
    const expired = entries.filter(e => !live(e));
    const failing = advisories.failing;
    return {
        ok: !failing.length && !licences.failing.length && !expired.length,
        failing,
        licences: licences.failing,
        expired,
        accepted: [...advisories.accepted, ...licences.accepted],
        listed: advisories.listed,
        unused: entries.filter(e => !used.has(e)),
    };
}

const describe = a =>
    `${a.severity} ${a.package}@${a.versions.join(',')} (${a.scope}) ${a.id}: ${a.title}\n` +
    `      ${a.url}\n      via ${a.dependents.join(', ')}`;

/** The decision as the text the command prints. */
export function render(d, { severity, devSeverity }) {
    const out = [];
    const section = (title, rows) => {
        if (rows.length) out.push(`${title}:`, ...rows.map(r => `  ${r}`), '');
    };
    section(
        `Failing (production >= ${severity}, development >= ${devSeverity})`,
        d.failing.map(describe),
    );
    section(
        'Licences that are not permissive',
        d.licences.map(
            p => `${p.name}@${p.version}: ${p.licence ?? 'no SPDX licence string in package.json'}`,
        ),
    );
    section(
        'Expired allowlist entries (triage again, then renew or remove)',
        d.expired.map(e => `${e.package} ${e.id ?? e.licence}: expired ${e.expires}`),
    );
    section(
        'Accepted by the allowlist',
        d.accepted.map(
            a =>
                `${a.package ?? a.name} ${a.id ?? a.licence}: ${a.entry.reason} (until ${a.entry.expires})`,
        ),
    );
    section('Below the threshold (triage when you can)', d.listed.map(describe));
    section(
        'Allowlist entries nothing matched (remove them)',
        d.unused.map(e => `${e.package} ${e.id ?? e.licence}`),
    );
    out.push(d.ok ? 'audit-deps: passed' : 'audit-deps: FAILED');
    return out.join('\n');
}

/** The decision and the thresholds it was made at, as the JSON `--json` prints. */
export function renderJson(d, { severity, devSeverity }) {
    return JSON.stringify({ ...d, severity, devSeverity });
}

/** Parses the command's flags; the problem as a string. */
export function parseArgs(argv) {
    const opts = {
        severity: 'high',
        devSeverity: 'critical',
        allowlistPath: 'audit-allowlist.json',
    };
    const flags = {
        '--severity': 'severity',
        '--dev-severity': 'devSeverity',
        '--allowlist': 'allowlistPath',
    };
    const usage =
        'usage: audit-deps [--severity <level>] [--dev-severity <level>] [--allowlist <file>] [--json]';
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--json') {
            opts.json = true;
            continue;
        }
        const name = flags[argv[i]];
        if (!name || argv[i + 1] === undefined) return usage;
        opts[name] = argv[i + 1];
        i += 1;
    }
    for (const level of [opts.severity, opts.devSeverity])
        if (!SEVERITIES.includes(level)) return `severity must be one of ${SEVERITIES.join(', ')}`;
    return opts;
}

/**
 * What a yarn run printed, or a throw when it failed. `yarn npm audit` exits 1 when it finds
 * advisories, so for it a non-zero exit is a finding only when an advisory line came out; Yarn 4
 * prints its own errors (the registry unreachable) to stdout too, as non-advisory lines.
 */
export function yarnOutput(args, { status, stdout, stderr, error }) {
    if (error) throw error;
    const findings = args[1] === 'audit' && stdout.split('\n').some(l => l.startsWith('{"value"'));
    if (status !== 0 && !findings)
        throw new Error(`yarn ${args.join(' ')} exited ${status}:\n${stdout}${stderr}`);
    return stdout;
}

function runYarn(args) {
    const r = spawnSync('yarn', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
    });
    return yarnOutput(args, r);
}

const AUDIT = ['npm', 'audit', '--all', '--recursive', '--json', '--no-deprecations'];

function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (typeof opts === 'string') {
        console.error(opts);
        process.exit(2);
    }
    const today = new Date().toISOString().slice(0, 10);
    const allowlist = parseAllowlist(readFileSync(opts.allowlistPath, 'utf8'), today);
    const decision = decide({
        production: parseAudit(runYarn([...AUDIT, '--environment', 'production'])),
        all: parseAudit(runYarn(AUDIT)),
        packages: parsePackages(runYarn(['info', '--all', '--recursive', '--json', '--manifest'])),
        allowlist,
        today,
        severity: opts.severity,
        devSeverity: opts.devSeverity,
    });
    console.log(opts.json ? renderJson(decision, opts) : render(decision, opts));
    process.exit(decision.ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (e) {
        console.error(`audit-deps: couldn't audit: ${e instanceof Error ? e.message : e}`);
        process.exit(2);
    }
}
