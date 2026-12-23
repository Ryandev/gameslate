import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
    type Allowlist,
    decide,
    parseArgs,
    parseAudit,
    parsePackages,
    render,
    renderJson,
} from '../tools/audit-deps.mjs';
import {
    COULDNT_RUN_TITLE,
    type AuditReport,
    type AuditRun,
    type OpenIssue,
    executeActions,
    planActions,
    writePlan,
} from '../tools/audit-issues.mjs';

/*
 * The nightly audit's issue sync, on made-up audit outputs: nothing reaches gh or the network.
 * The workflow only runs what planActions returns (docs/specs/audit.md).
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const TODAY = '2026-12-23';

const row = (
    pkg: string,
    id: number,
    severity: string,
    extra: { dependents: string[]; title?: string },
) =>
    JSON.stringify({
        value: pkg,
        children: {
            ID: id,
            Issue: extra.title ?? 'Bad',
            URL: `https://github.com/advisories/GHSA-${id}`,
            Severity: severity,
            'Tree Versions': ['1.0.0'],
            Dependents: extra.dependents,
        },
    });
const ZOD = row('zod', 11, 'high', {
    dependents: ['@gameslate/daemon@workspace:packages/daemon'],
});
const TAR = row('tar', 22, 'critical', { dependents: ['node-gyp@npm:13.1.0'] });
const none: Allowlist = { advisories: [], licences: [] };

function report(
    over: { production?: string; all?: string; allowlist?: Allowlist; packages?: string } = {},
): AuditReport {
    const production = parseAudit(over.production ?? ZOD);
    const d = decide({
        production,
        all: parseAudit(over.all ?? [ZOD, TAR].join('\n')),
        packages: parsePackages(over.packages ?? ''),
        allowlist: over.allowlist ?? none,
        today: TODAY,
        severity: 'high',
        devSeverity: 'critical',
    });
    /* through the JSON the command prints, as the workflow reads it */
    const opts = { severity: 'high', devSeverity: 'critical' } as const;
    const parsed: AuditReport = JSON.parse(renderJson(d, opts));
    return parsed;
}
const failed = (r: AuditReport): AuditRun => ({ exit: 1, report: r });
const open = (number: number, title: string, body: string): OpenIssue => ({ number, title, body });

describe('the audit as JSON', () => {
    it('AUDIT-01: --json is a flag of its own, and the default is still the text', () => {
        expect(parseArgs(['--json'])).toEqual({
            severity: 'high',
            devSeverity: 'critical',
            allowlistPath: 'audit-allowlist.json',
            json: true,
        });
        expect(parseArgs(['--severity', 'low', '--json', '--allowlist', 'x.json'])).toMatchObject({
            severity: 'low',
            allowlistPath: 'x.json',
            json: true,
        });
        expect(parseArgs([])).not.toHaveProperty('json');
        const r = report();
        expect(r.failing.map(a => a.id)).toEqual(['11', '22']);
        expect(r.severity).toBe('high');
        expect(r.ok).toBe(false);
        const d = decide({
            production: parseAudit(ZOD),
            all: parseAudit(ZOD),
            packages: [],
            allowlist: none,
            today: TODAY,
            severity: 'high',
            devSeverity: 'critical',
        });
        expect(render(d, { severity: 'high', devSeverity: 'critical' })).toMatch(/FAILED$/);
    });
});

describe('planActions', () => {
    it('AUDIT-02: opens an issue per failing advisory, titled with package and id', () => {
        const actions = planActions({ run: failed(report()), openIssues: [] });
        expect(actions.map(a => a.kind)).toEqual(['open', 'open']);
        const zod = actions[0];
        expect(zod).toMatchObject({ title: 'audit: zod 11' });
        const body = zod.kind === 'open' ? zod.body : '';
        expect(body).toContain('Severity: high');
        expect(body).toContain('production');
        expect(body).toContain('Dependency chain: gameslate/daemon');
        expect(body).toContain('https://github.com/advisories/GHSA-11');
        expect(body).toContain('.claude/skills/audit-deps/SKILL.md');
        const tar = actions[1];
        expect(tar.kind === 'open' ? tar.body : '').toContain('development only');
    });

    it('AUDIT-03: leaves an unchanged finding alone, updates a changed one', () => {
        const r = report();
        const [zod, tar] = planActions({ run: failed(r), openIssues: [] });
        const same = [zod, tar].map((a, i) =>
            open(i + 1, a.title, a.kind === 'open' ? a.body : ''),
        );
        expect(planActions({ run: failed(r), openIssues: same })).toEqual([]);
        const stale = [open(1, zod.title, 'an older body'), same[1]];
        expect(planActions({ run: failed(r), openIssues: stale })).toEqual([
            {
                kind: 'update',
                number: 1,
                title: zod.title,
                body: zod.kind === 'open' ? zod.body : '',
            },
        ]);
    });

    it('AUDIT-03: ignores issues that are not the audit’s', () => {
        const other = open(9, 'Map flickers', 'x');
        expect(planActions({ run: failed(report()), openIssues: [other] })).toHaveLength(2);
        const clean = report({ production: '', all: '' });
        expect(planActions({ run: { exit: 0, report: clean }, openIssues: [other] })).toEqual([]);
    });

    it('AUDIT-04: closes a fixed finding, saying it was fixed', () => {
        const clean = report({ production: '', all: '' });
        const actions = planActions({
            run: { exit: 0, report: clean },
            openIssues: [open(5, 'audit: zod 11', 'old')],
        });
        expect(actions).toHaveLength(1);
        expect(actions[0]).toMatchObject({ kind: 'close', number: 5 });
        expect(actions[0].kind === 'close' ? actions[0].comment : '').toMatch(/fixed/);
    });

    it('AUDIT-04: closes an accepted finding, saying it was accepted until when', () => {
        const allowlist: Allowlist = {
            advisories: [
                {
                    id: '11',
                    package: 'zod',
                    reason: 'unreachable here',
                    by: 'the maintainer',
                    added: '2026-12-01',
                    expires: '2027-02-01',
                },
            ],
            licences: [],
        };
        const actions = planActions({
            run: { exit: 0, report: report({ allowlist, all: ZOD }) },
            openIssues: [open(5, 'audit: zod 11', 'old')],
        });
        const comment = actions[0].kind === 'close' ? actions[0].comment : '';
        expect(comment).toContain('accepted in audit-allowlist.json until 2027-02-01');
        expect(comment).toContain('unreachable here');
    });

    it('AUDIT-04: closes a finding that fell below the threshold, saying so', () => {
        const low = row('zod', 11, 'low', { dependents: ['a@npm:1.0.0'] });
        const actions = planActions({
            run: { exit: 0, report: report({ production: low, all: low }) },
            openIssues: [open(5, 'audit: zod 11', 'old')],
        });
        expect(actions[0].kind === 'close' ? actions[0].comment : '').toMatch(
            /below the threshold/,
        );
    });

    it('AUDIT-05: opens an issue for a licence that is not permissive, closes it when gone', () => {
        const packages = JSON.stringify({
            value: 'gpl-thing@npm:2.0.0',
            children: { Version: '2.0.0', Manifest: { License: 'GPL-3.0-only' } },
        });
        const r = report({ production: '', all: '', packages });
        const [a] = planActions({ run: failed(r), openIssues: [] });
        expect(a).toMatchObject({ kind: 'open', title: 'audit: licence gpl-thing GPL-3.0-only' });
        const later = planActions({
            run: { exit: 0, report: report({ production: '', all: '' }) },
            openIssues: [open(3, 'audit: licence gpl-thing GPL-3.0-only', 'x')],
        });
        expect(later).toMatchObject([{ kind: 'close', number: 3 }]);
    });

    it('AUDIT-06: an expired allowlist entry opens its own issue', () => {
        const allowlist: Allowlist = {
            advisories: [
                {
                    id: '11',
                    package: 'zod',
                    reason: 'bounded frames',
                    by: 'the maintainer',
                    added: '2026-06-01',
                    expires: '2026-12-01',
                },
            ],
            licences: [],
        };
        const actions = planActions({
            run: failed(report({ allowlist })),
            openIssues: [],
        });
        const titles = actions.map(a => a.title);
        expect(titles).toContain('audit: allowlist entry expired: zod 11');
        const expired = actions.find(a => a.title.includes('expired'));
        const body = expired?.kind === 'open' ? expired.body : '';
        expect(body).toContain('expired on 2026-12-01');
        expect(body).toContain('bounded frames');
    });

    it('AUDIT-07: exit 2 opens one "couldn’t run" issue and closes nothing', () => {
        const run: AuditRun = { exit: 2, error: 'audit-deps: couldn’t audit: ENOTFOUND registry' };
        const actions = planActions({
            run,
            openIssues: [open(5, 'audit: zod 11', 'old'), open(6, 'audit: tar 22', 'old')],
        });
        expect(actions).toHaveLength(1);
        expect(actions[0]).toMatchObject({ kind: 'open', title: COULDNT_RUN_TITLE });
        expect(actions[0].kind === 'open' ? actions[0].body : '').toContain('ENOTFOUND');
    });

    it('AUDIT-07: a second outage updates the one issue, an unchanged one leaves it', () => {
        const first = planActions({ run: { exit: 2, error: 'a' }, openIssues: [] })[0];
        const body = first.kind === 'open' ? first.body : '';
        expect(
            planActions({
                run: { exit: 2, error: 'a' },
                openIssues: [open(8, COULDNT_RUN_TITLE, body)],
            }),
        ).toEqual([]);
        expect(
            planActions({
                run: { exit: 2, error: 'b' },
                openIssues: [open(8, COULDNT_RUN_TITLE, body)],
            }),
        ).toMatchObject([{ kind: 'update', number: 8 }]);
    });

    it('AUDIT-07: the next night that can tell closes the "couldn’t run" issue', () => {
        const actions = planActions({
            run: { exit: 0, report: report({ production: '', all: '' }) },
            openIssues: [open(8, COULDNT_RUN_TITLE, 'x')],
        });
        expect(actions).toMatchObject([{ kind: 'close', number: 8 }]);
    });

    it('AUDIT-07: an exit it never gives, or a report that is missing, throws', () => {
        expect(() =>
            planActions({ run: { exit: 3 } as unknown as AuditRun, openIssues: [] }),
        ).toThrow(/never does/);
        expect(() =>
            planActions({ run: { exit: 1 } as unknown as AuditRun, openIssues: [] }),
        ).toThrow(/no report/);
    });

    it('AUDIT-08: registry text reaches the issue as plain text', () => {
        const evil = row('zod', 11, 'high', {
            dependents: ['@evil/pkg@npm:1.0.0'],
            title: 'x\n@maintainer `rm -rf` <b>hi</b> [a](u)',
        });
        const r = report({ production: evil, all: evil });
        const [a] = planActions({ run: failed(r), openIssues: [] });
        const body = a.kind === 'open' ? a.body : '';
        expect(body).not.toMatch(/[@`<>[\]]/);
        expect(body).toContain('maintainer');
        expect(body.split('\n').filter(l => l.startsWith('Advisory 11'))).toHaveLength(1);
    });

    it('AUDIT-08: executeActions hands text to gh by file, never in an argument', () => {
        const calls: string[][] = [];
        const files: string[] = [];
        executeActions(
            [
                { kind: 'open', title: 'audit: zod 11', body: '$(touch pwned); `id`' },
                { kind: 'update', number: 4, title: 't', body: 'new' },
                { kind: 'close', number: 5, title: 't', comment: 'gone' },
            ],
            {
                gh: args => calls.push(args),
                bodyFile: text => {
                    files.push(text);
                    return `/tmp/f${files.length}`;
                },
            },
        );
        expect(calls).toEqual([
            ['issue', 'create', '--title', 'audit: zod 11', '--body-file', '/tmp/f1'],
            ['issue', 'edit', '4', '--body-file', '/tmp/f2'],
            ['issue', 'comment', '5', '--body-file', '/tmp/f3'],
            ['issue', 'close', '5'],
        ]);
        expect(files).toEqual(['$(touch pwned); `id`', 'new', 'gone']);
        expect(calls.flat().join(' ')).not.toContain('touch');
    });
});

describe('writePlan', () => {
    it('AUDIT-08: puts each action’s text in files, one folder per action', () => {
        const files = new Map<string, string>();
        writePlan(
            [
                { kind: 'open', title: 'audit: a', body: '$(touch pwned)' },
                { kind: 'update', number: 4, title: 'audit: b', body: 'new' },
                { kind: 'close', number: 5, title: 'audit: c', comment: 'gone' },
            ],
            { dir: '/p', write: (file, text) => files.set(file, text) },
        );
        expect(Object.fromEntries(files)).toEqual({
            '/p/plan/001/kind': 'open',
            '/p/plan/001/title': 'audit: a',
            '/p/plan/001/body': '$(touch pwned)',
            '/p/plan/002/kind': 'update',
            '/p/plan/002/title': 'audit: b',
            '/p/plan/002/body': 'new',
            '/p/plan/002/number': '4',
            '/p/plan/003/kind': 'close',
            '/p/plan/003/title': 'audit: c',
            '/p/plan/003/body': 'gone',
            '/p/plan/003/number': '5',
        });
    });
});

describe('the workflow', () => {
    const text = fs.readFileSync(path.join(ROOT, '.github/workflows/audit.yml'), 'utf8');
    const wf = parse(text);

    it('AUDIT-09: runs nightly and by hand, with contents read and issues write only', () => {
        expect(wf.on.schedule).toHaveLength(1);
        expect(wf.on).toHaveProperty('workflow_dispatch');
        expect(wf.on).not.toHaveProperty('pull_request');
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(wf.jobs.audit.permissions).toEqual({ contents: 'read', issues: 'read' });
        expect(wf.jobs.issues.permissions).toEqual({ issues: 'write' });
        expect(wf.jobs.issues.needs).toBe('audit');
        expect(text).not.toMatch(/secrets\./);
    });

    it('AUDIT-09: the job that writes issues checks out and runs nothing of the repo’s', () => {
        const steps: { uses?: string; run?: string }[] = wf.jobs.issues.steps;
        for (const s of steps) {
            expect(s.uses ?? '').not.toMatch(/checkout|setup-node/);
            expect(s.run ?? '').not.toMatch(/\b(yarn|npm|npx|corepack|node)\b|tools\//);
        }
    });

    it('AUDIT-09: pins every action to a commit, the same ones the other workflows pin', () => {
        const dir = path.join(ROOT, '.github/workflows');
        const ci = fs
            .readdirSync(dir)
            .filter(name => name.endsWith('.yml') && name !== 'audit.yml')
            .map(name => fs.readFileSync(path.join(dir, name), 'utf8'))
            .join('\n');
        const uses = [...text.matchAll(/uses: (\S+)/g)].map(m => m[1]);
        expect(uses.length).toBeGreaterThan(0);
        for (const u of uses) {
            expect(u).toMatch(/@[0-9a-f]{40}$/);
            expect(ci).toContain(`uses: ${u}`);
        }
    });

    it('AUDIT-09: keeps the audit’s exit code, plans, applies, then fails on it', () => {
        type Step = { name: string; run?: string; env?: Record<string, string> };
        const steps: Step[] = wf.jobs.audit.steps;
        const at = (name: string) => steps.findIndex(s => s.name.startsWith(name));
        const audit = steps[at('Dependency audit')];
        expect(audit.run).toContain('yarn audit:deps --json');
        expect(audit.run).toMatch(/set \+e/);
        const plan = steps[at('Plan')];
        expect(plan.run).toContain('node tools/audit-sync.mjs');
        expect(at('Dependency audit')).toBeLessThan(at('Plan'));
        expect(at('Plan')).toBeLessThan(at('Upload'));
        const applySteps: Step[] = wf.jobs.issues.steps;
        const apply = applySteps.findIndex(s => s.name.startsWith('Apply'));
        const fail = applySteps.findIndex(s => s.name.startsWith('Fail the run'));
        expect(applySteps[apply].env?.GH_TOKEN).toBe('${{ github.token }}');
        expect(applySteps[fail].run).toMatch(/^exit "\$\(cat /);
        expect(apply).toBeLessThan(fail);
        /* nothing the registry said is written into a shell line */
        expect(text).not.toMatch(/\$\{\{ *(github\.event|steps)\./);
    });

    it('AUDIT-10: the README shows its badge, linking to its runs on main', () => {
        const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
        const line = readme.split('\n')[2];
        expect(line).toContain(
            '[![Audit](https://github.com/Ryandev/gameslate/actions/workflows/audit.yml/badge.svg?branch=main)]',
        );
        expect(line).toContain(
            '(https://github.com/Ryandev/gameslate/actions/workflows/audit.yml?query=branch%3Amain)',
        );
        for (const name of ['CI', 'Demo page', 'Release']) expect(line).toContain(`[![${name}]`);
    });
});
