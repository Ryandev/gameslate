import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    type Allowlist,
    decide,
    isPermissive,
    parseAllowlist,
    parseArgs,
    parseAudit,
    parsePackages,
    render,
} from '../tools/audit-deps.mjs';

/*
 * The dependency audit decides on recorded `yarn npm audit --json` and `yarn info --json` lines
 * (the core's audit of 2026-12-12, virtual hashes shortened); no test reaches the network.
 * The same file is the core's `tests/audit-deps.test.ts` and the plugin template's
 * `plugin/audit-deps.test.ts`; the template test fails when they differ.
 */
const ZOD =
    '{"value":"zod","children":{"ID":1243066,"Issue":"Zod can exhaust memory while validating oversized constrained collections","URL":"https://github.com/advisories/GHSA-mrhx-c7xc-m3w5","Severity":"high","Vulnerable Versions":"<4.6.6","Tree Versions":["3.25.76"],"Dependents":["@gameslate/daemon@workspace:packages/daemon"]}}';
const CROSS_SPAWN =
    '{"value":"cross-spawn","children":{"ID":1250823,"Issue":"cross-spawn: Command injection on Windows when spawning batch files","URL":"https://github.com/advisories/GHSA-ghv9-86vm-4v8m","Severity":"critical","Vulnerable Versions":">=7.0.0 <7.1.0","Tree Versions":["7.0.6"],"Dependents":["eslint@virtual:fc91#npm:9.39.5"]}}';
const TAR =
    '{"value":"tar","children":{"ID":1251100,"Issue":"node-tar: Symlink containment bypass via nested symlink + \'..\' (lexical linkpath check)","URL":"https://github.com/advisories/GHSA-mhqm-9wj8-w7r4","Severity":"high","Vulnerable Versions":"<8.0.0","Tree Versions":["7.5.23"],"Dependents":["node-gyp@npm:13.1.0"]}}';
const INFO = [
    '{"value":"@gameslate/web@workspace:packages/web","children":{"Version":"0.1.0","Manifest":{"License":null,"Homepage":null}}}',
    '{"value":"zod@npm:3.25.76","children":{"Version":"3.25.76","Manifest":{"License":"MIT","Homepage":"https://zod.dev"}}}',
    '{"value":"fsevents@patch:fsevents@npm%3A2.3.3#optional!builtin<compat/fsevents>::version=2.3.3&hash=df0bf1","children":{"Version":"2.3.3","Manifest":{"License":"MIT","Homepage":null}}}',
    '{"value":"@types/debug@npm:4.1.12","children":{"Version":"4.1.12","Manifest":{"License":"MIT","Homepage":null}}}',
].join('\n');

const production = parseAudit(ZOD);
const all = parseAudit([ZOD, CROSS_SPAWN, TAR].join('\n'));
const none: Allowlist = { advisories: [], licences: [] };
const base = {
    production,
    all,
    packages: parsePackages(INFO),
    allowlist: none,
    today: '2026-12-12',
    severity: 'high',
    devSeverity: 'critical',
} as const;

const entry = (id: string, pkg: string, expires = '2027-01-12') => ({
    id,
    package: pkg,
    reason: 'reached only on Windows',
    by: 'a maintainer',
    added: '2026-12-12',
    expires,
});

describe('reading the audit', () => {
    it('reads each advisory, with virtual hashes taken out of its dependents', () => {
        expect(all.map(a => [a.package, a.id, a.severity])).toEqual([
            ['zod', '1243066', 'high'],
            ['cross-spawn', '1250823', 'critical'],
            ['tar', '1251100', 'high'],
        ]);
        expect(all[1]?.dependents).toEqual(['eslint@npm:9.39.5']);
        expect(all[0]?.versions).toEqual(['3.25.76']);
    });

    it('reads nothing as no advisories', () => {
        expect(parseAudit('\n')).toEqual([]);
    });

    it.each([
        ['not JSON', 'Internal Error: getaddrinfo ENOTFOUND registry.yarnpkg.com', /isn't JSON/],
        ['an error object', '{"type":"error","data":"offline"}', /isn't an advisory/],
        [
            'an unknown severity',
            '{"value":"x","children":{"ID":1,"Severity":"severe"}}',
            /unknown severity/,
        ],
    ])('fails loud on %s, so an unreachable registry never reads as a pass', (_, line, error) => {
        expect(() => parseAudit(line)).toThrow(error);
    });

    it('names packages without their workspaces, protocol or patch', () => {
        expect(parsePackages(INFO).map(p => p.name)).toEqual(['zod', 'fsevents', '@types/debug']);
    });
});

describe('deciding', () => {
    it('fails a production advisory at the severity and a development one at dev-severity', () => {
        const d = decide(base);
        expect(d.ok).toBe(false);
        expect(d.failing.map(a => [a.package, a.scope])).toEqual([
            ['zod', 'production'],
            ['cross-spawn', 'development'],
        ]);
        /* a high in a development-only package is listed, not failed */
        expect(d.listed.map(a => [a.package, a.scope])).toEqual([['tar', 'development']]);
    });

    it('passes when every failing advisory is accepted by a live entry', () => {
        const allowlist = {
            advisories: [entry('1243066', 'zod'), entry('1250823', 'cross-spawn')],
            licences: [],
        };
        const d = decide({ ...base, allowlist });
        expect(d.ok).toBe(true);
        expect(d.accepted).toHaveLength(2);
        expect(d.unused).toEqual([]);
    });

    it('fails an expired entry, and the advisory it accepted', () => {
        const allowlist = {
            advisories: [entry('1243066', 'zod', '2026-12-11'), entry('1250823', 'cross-spawn')],
            licences: [],
        };
        const d = decide({ ...base, allowlist });
        expect(d.ok).toBe(false);
        expect(d.expired.map(e => e.package)).toEqual(['zod']);
        expect(d.failing.map(a => a.package)).toEqual(['zod']);
    });

    it('accepts an entry on its last day', () => {
        const allowlist = {
            advisories: [entry('1243066', 'zod', '2026-12-12'), entry('1250823', 'cross-spawn')],
            licences: [],
        };
        expect(decide({ ...base, allowlist }).ok).toBe(true);
    });

    it('matches an entry by package and id together', () => {
        const allowlist = { advisories: [entry('1243066', 'cross-spawn')], licences: [] };
        const d = decide({ ...base, allowlist });
        expect(d.failing.map(a => a.package)).toContain('zod');
        expect(d.unused.map(e => e.package)).toEqual(['cross-spawn']);
    });

    it('lowers both thresholds on request', () => {
        const d = decide({ ...base, severity: 'critical', devSeverity: 'high' });
        expect(d.failing.map(a => a.package)).toEqual(['cross-spawn', 'tar']);
    });

    it('fails a licence that is not permissive unless an entry accepts it', () => {
        const packages = [
            ...parsePackages(INFO),
            { name: 'copyleft', version: '1.0.0', licence: 'GPL-3.0-only' },
            { name: 'unlabelled', version: '1.0.0', licence: undefined },
        ];
        const quiet = { ...base, production: [], all: [], packages };
        expect(decide(quiet).licences.map(p => p.name)).toEqual(['copyleft', 'unlabelled']);
        const gpl = {
            licence: 'GPL-3.0-only',
            package: 'copyleft',
            reason: 'build tool only',
            by: 'a maintainer',
            added: '2026-12-12',
            expires: '2027-01-12',
        };
        const licences = [gpl];
        const d = decide({ ...quiet, allowlist: { advisories: [], licences } });
        expect(d.licences.map(p => p.name)).toEqual(['unlabelled']);
        /* a package with no licence field is accepted under the name `none` */
        const none = [...licences, { ...gpl, package: 'unlabelled', licence: 'none' }];
        const all = decide({ ...quiet, allowlist: { advisories: [], licences: none } });
        expect(all.licences).toEqual([]);
    });

    it('prints what failed and the verdict', () => {
        const text = render(decide(base), base);
        expect(text).toContain('critical cross-spawn@7.0.6 (development) 1250823');
        expect(text).toMatch(/audit-deps: FAILED$/);
    });
});

describe('licences', () => {
    it.each([
        ['MIT', true],
        ['(MIT OR GPL-3.0-only)', true],
        ['(MIT AND BSD-3-Clause)', true],
        ['MIT AND GPL-2.0-only', false],
        ['GPL-3.0-only', false],
        ['SEE LICENSE IN LICENSE', false],
        [undefined, false],
    ])('%s is permissive: %s', (licence, permissive) => {
        expect(isPermissive(licence)).toBe(permissive);
    });
});

describe('the allowlist', () => {
    const file = (advisories: unknown[], licences: unknown[] = []) =>
        JSON.stringify({ advisories, licences });

    it('reads a numeric id as text, as the audit gives it', () => {
        const { advisories } = parseAllowlist(file([{ ...entry('x', 'zod'), id: 1243066 }]));
        expect(advisories[0]?.id).toBe('1243066');
    });

    it.each([
        ['a missing reason', { ...entry('1', 'zod'), reason: '' }, /"reason" is missing/],
        ['a missing owner', { ...entry('1', 'zod'), by: undefined }, /"by" is missing/],
        ['a missing id', { ...entry('1', 'zod'), id: undefined }, /"id" is missing/],
        ['a bad date', { ...entry('1', 'zod'), expires: 'soon' }, /YYYY-MM-DD/],
        [
            'an expiry before it was added',
            entry('1', 'zod', '2026-12-01'),
            /expires before it was added/,
        ],
        ['an expiry more than 180 days out', entry('1', 'zod', '2027-12-12'), /more than 180 days/],
    ])('refuses %s', (_, bad, error) => {
        expect(() => parseAllowlist(file([bad]))).toThrow(error);
    });

    it('refuses a file without both lists', () => {
        expect(() => parseAllowlist('{"advisories":[]}')).toThrow(/"licences"/);
    });
});

describe('arguments', () => {
    it('defaults to high in production and critical in development', () => {
        expect(parseArgs([])).toEqual({
            severity: 'high',
            devSeverity: 'critical',
            allowlistPath: 'audit-allowlist.json',
        });
    });

    it('refuses an unknown severity or flag', () => {
        expect(parseArgs(['--severity', 'severe'])).toMatch(/must be one of/);
        expect(parseArgs(['--fix'])).toMatch(/usage/);
    });
});

describe('this repo', () => {
    const file = (name: string) =>
        readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');

    it('runs the audit in CI, a halting step', () => {
        expect(file('.github/workflows/ci.yml')).toMatch(/run: yarn audit:deps$/m);
    });

    it('keeps a well-formed allowlist', () => {
        expect(() => parseAllowlist(file('audit-allowlist.json'))).not.toThrow();
    });
});
