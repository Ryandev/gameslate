import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { guard } from '@mabelguide/sdk';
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
    MAX_ACTIONS,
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
    dependents: ['@mabelguide/daemon@workspace:packages/daemon'],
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
/* the Actions bot as `gh` prints an issue's author */
const BOT = { login: 'app/github-actions', is_bot: true };
const open = (
    number: number,
    title: string,
    body: string,
    author: OpenIssue['author'] = BOT,
): OpenIssue => ({
    number,
    title,
    body,
    author,
});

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

describe('where the issue text points for triage', () => {
    const body = (hasSkill?: boolean) => {
        const [issue] = planActions({
            run: failed(report()),
            openIssues: [],
            ...(hasSkill === undefined ? {} : { hasSkill }),
        });
        return issue && 'body' in issue ? issue.body : '';
    };
    it('names the audit-deps skill file when the repo has it', () => {
        expect(body(true)).toContain('.claude/skills/audit-deps/SKILL.md');
        expect(body()).toContain('.claude/skills/audit-deps/SKILL.md');
    });
    it('says the steps are in the core repo when the repo has no such file (a plugin repo)', () => {
        const text = body(false);
        expect(text).toContain('mabelguide/mabelguide, .claude/skills/audit-deps');
        expect(text).not.toContain('SKILL.md');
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
        expect(body).toContain('Dependency chain: @mabelguide/daemon');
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
        expect(body).toContain('Expired on: 2026-12-01');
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

    it('AUDIT-08: registry text reaches the issue inside a fenced block, mentions and all', () => {
        const evil = row('zod', 11, 'high', {
            dependents: ['@evil/pkg@npm:1.0.0'],
            title: 'x\n@maintainer &commat;maintainer `rm -rf` ```` <b>hi</b> [a](u) ~~s~~ $x$ http://e.co',
        });
        const r = report({ production: evil, all: evil });
        const [a] = planActions({ run: failed(r), openIssues: [] });
        const body = a.kind === 'open' ? a.body : '';
        const lines = body.split('\n');
        const fence = lines.find(l => /^`{3,}text$/.test(l));
        expect(fence).toBe('`````text');
        const from = lines.indexOf(fence ?? '');
        const to = lines.indexOf('`````', from);
        const inside = lines.slice(from + 1, to);
        const outside = [...lines.slice(0, from), ...lines.slice(to + 1)].join('\n');
        /* all of the registry's words are in the block, none outside it, so none is markup */
        expect(inside.join('\n')).toContain('@maintainer &commat;maintainer');
        expect(inside.join('\n')).toContain('[a](u) ~~s~~ $x$ http://e.co');
        expect(outside).not.toMatch(/maintainer|http|~~|\$x/);
        expect(inside.filter(l => l.startsWith('Title:'))).toHaveLength(1);
        expect(a.title).toBe('audit: zod 11');
    });

    it('AUDIT-08: a package name npm would refuse stops the plan; one it allows is kept whole', () => {
        const odd = row('string_decoder', 11, 'high', { dependents: ['a@npm:1.0.0'] });
        const [ok] = planActions({
            run: failed(report({ production: odd, all: odd })),
            openIssues: [],
        });
        expect(ok.title).toBe('audit: string_decoder 11');
        const bad = row('zod @maintainer', 11, 'high', { dependents: ['a@npm:1.0.0'] });
        expect(() =>
            planActions({ run: failed(report({ production: bad, all: bad })), openIssues: [] }),
        ).toThrow(/npm's name pattern/);
    });

    it('AUDIT-03: an issue the Actions bot did not open is never the tracker’s', () => {
        const stranger = { login: 'someone', is_bot: false };
        const mine = planActions({ run: failed(report()), openIssues: [] });
        const body = mine[0].kind === 'open' ? mine[0].body : '';
        /* the stranger got there first with the same title: ours is still opened, theirs is untouched */
        const fake = [
            open(9, 'audit: zod 11', body, stranger),
            open(10, 'audit: old 1', 'x', stranger),
        ];
        const actions = planActions({ run: failed(report()), openIssues: fake });
        expect(actions.map(a => a.kind)).toEqual(['open', 'open']);
        const clean = report({ production: '', all: '' });
        expect(planActions({ run: { exit: 0, report: clean }, openIssues: fake })).toEqual([]);
        expect(planActions({ run: { exit: 2, error: 'x' }, openIssues: fake })[0].kind).toBe(
            'open',
        );
        /* the bot's login in the forms gh prints it */
        for (const author of [
            { login: 'app/github-actions', is_bot: true },
            { login: 'github-actions', is_bot: true },
        ])
            expect(
                planActions({
                    run: { exit: 0, report: clean },
                    openIssues: [open(1, 'audit: zod 11', 'x', author)],
                }),
            ).toHaveLength(1);
        /* a bare login with no bot flag is a person's account, whatever it is called */
        for (const author of [
            { login: 'github-actions' },
            { login: 'github-actions', is_bot: false },
            { login: 'github-actions[bot]' },
        ])
            expect(
                planActions({
                    run: { exit: 0, report: clean },
                    openIssues: [open(1, 'audit: zod 11', 'x', author)],
                }),
            ).toEqual([]);
    });

    it('AUDIT-05: one package at two versions with one bad licence is one issue', () => {
        const rows = ['1.0.0', '2.0.0']
            .map(v =>
                JSON.stringify({
                    value: `gpl-thing@npm:${v}`,
                    children: { Version: v, Manifest: { License: 'GPL-3.0-only' } },
                }),
            )
            .join('\n');
        const r = report({ production: '', all: '', packages: rows });
        const actions = planActions({ run: failed(r), openIssues: [] });
        expect(actions).toHaveLength(1);
        const body = actions[0].kind === 'open' ? actions[0].body : '';
        expect(body).toContain('Versions in the tree: 1.0.0, 2.0.0');
        /* the next night leaves it alone: one title, one body */
        expect(
            planActions({
                run: failed(r),
                openIssues: [open(4, actions[0].title, body)],
            }),
        ).toEqual([]);
    });

    it('AUDIT-05: a licence long enough to be refused as a title is cut', () => {
        const long = `GPL-3.0-only ${'OR LGPL-2.1-only '.repeat(40)}`;
        const packages = JSON.stringify({
            value: 'gpl-thing@npm:2.0.0',
            children: { Version: '2.0.0', Manifest: { License: long } },
        });
        const r = report({ production: '', all: '', packages });
        const [a] = planActions({ run: failed(r), openIssues: [] });
        expect(a.title.length).toBeLessThan(200);
    });

    it('AUDIT-05: a licence title never ends in a space, and a blank licence is "none"', () => {
        const pkg = (v: string, licence: unknown) =>
            JSON.stringify({
                value: `thing@npm:${v}`,
                children: { Version: v, Manifest: { License: licence } },
            });
        const titleOf = (licence: unknown) => {
            const r = report({ production: '', all: '', packages: pkg('1.0.0', licence) });
            return planActions({ run: failed(r), openIssues: [] }).map(a => a.title);
        };
        /* cut at 80 characters, the cut falls on a space */
        const cut = `${'A'.repeat(79)} B`;
        const [t] = titleOf(cut);
        expect(t).toBe(t.trim());
        expect(t).toBe(`audit: licence thing ${'A'.repeat(79)}`);
        expect(titleOf('   ')).toEqual(['audit: licence thing none']);
        expect(titleOf('')).toEqual(['audit: licence thing none']);
    });

    it('AUDIT-05: licences sharing their first 80 characters are one issue, one title', () => {
        const base = 'L'.repeat(80);
        const rows = [
            ['1.0.0', `${base} one`],
            ['2.0.0', `${base} two`],
        ]
            .map(([v, licence]) =>
                JSON.stringify({
                    value: `thing@npm:${v}`,
                    children: { Version: v, Manifest: { License: licence } },
                }),
            )
            .join('\n');
        const r = report({ production: '', all: '', packages: rows });
        const actions = planActions({ run: failed(r), openIssues: [] });
        expect(actions).toHaveLength(1);
        const body = actions[0].kind === 'open' ? actions[0].body : '';
        expect(body).toContain('1.0.0, 2.0.0');
        expect(body).toContain(`${base} one`);
        expect(body).toContain(`${base} two`);
    });

    it('AUDIT-04: a renewed allowlist entry closes its expired issue, saying it was renewed', () => {
        const allowlist: Allowlist = {
            advisories: [
                {
                    id: '11',
                    package: 'zod',
                    reason: 'still bounded',
                    by: 'the maintainer',
                    added: '2026-12-23',
                    expires: '2027-02-01',
                },
            ],
            licences: [],
        };
        const actions = planActions({
            run: { exit: 0, report: report({ allowlist, all: ZOD }) },
            openIssues: [open(7, 'audit: allowlist entry expired: zod 11', 'old')],
        });
        const comment = actions[0].kind === 'close' ? actions[0].comment : '';
        expect(comment).toContain('renewed, until 2027-02-01');
        expect(comment).not.toMatch(/fixed/);
        /* removed, with the advisory fixed: said so, not "fixed" */
        const gone = planActions({
            run: { exit: 0, report: report({ production: '', all: '' }) },
            openIssues: [open(7, 'audit: allowlist entry expired: zod 11', 'old')],
        });
        expect(gone[0].kind === 'close' ? gone[0].comment : '').toContain('no longer expired');
    });

    it('AUDIT-09: more actions in a night than the limit stops the plan', () => {
        const many = Array.from({ length: MAX_ACTIONS + 1 }, (_, i) =>
            open(i + 1, `audit: p${i} 1`, 'x'),
        );
        const clean = report({ production: '', all: '' });
        expect(() => planActions({ run: { exit: 0, report: clean }, openIssues: many })).toThrow(
            /issue actions in one night/,
        );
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
        expect(wf.jobs.verdict.permissions).toEqual({ contents: 'read' });
        expect(wf.jobs.verdict.needs).toEqual(['audit', 'issues']);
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

    it('AUDIT-09: keeps the audit’s exit code, plans, applies, then fails on it in a job of its own', () => {
        type Step = { name: string; run?: string; env?: Record<string, string> };
        const steps: Step[] = wf.jobs.audit.steps;
        const at = (name: string) => steps.findIndex(s => s.name.startsWith(name));
        const audit = steps[at('Install and run')];
        expect(audit.run).toContain('yarn install --immutable');
        expect(audit.run).toContain('yarn audit:deps --json');
        expect(audit.run).toMatch(/set \+e/);
        /* an install that fails is exit 2, and the step still ends well */
        expect(audit.run).toMatch(/echo 2 > "\$audit\.exit"/);
        expect(audit.run?.trimEnd().split('\n').at(-1)?.trim()).toBe('exit 0');
        const plan = steps[at('Plan')];
        expect(plan.run).toContain('node tools/audit-sync.mjs');
        expect(at('Install and run')).toBeLessThan(at('Plan'));
        expect(at('Plan')).toBeLessThan(at('Upload'));
        const applySteps: Step[] = wf.jobs.issues.steps;
        expect(applySteps.map(s => s.name)).toEqual(['Download the plan', 'Apply the plan']);
        expect(applySteps[1].env?.GH_TOKEN).toBe('${{ github.token }}');
        /* the exit is in a job a re-run of the failed jobs can repeat without writing issues */
        const verdict: Step[] = wf.jobs.verdict.steps;
        expect(verdict.at(-1)?.run).toMatch(/^exit "\$\(cat /);
        expect(JSON.stringify(wf.jobs.issues)).not.toMatch(/exit "\$\(cat/);
        /* nothing the registry said is written into a shell line */
        expect(text).not.toMatch(/\$\{\{ *(github\.event|steps)\./);
    });

    it('AUDIT-10: the README shows its badge, linking to its runs on main', () => {
        const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
        const line = readme.split('\n')[2];
        expect(line).toContain(
            '[![Audit](https://github.com/mabelguide/mabelguide/actions/workflows/audit.yml/badge.svg?branch=main)]',
        );
        expect(line).toContain(
            '(https://github.com/mabelguide/mabelguide/actions/workflows/audit.yml?query=branch%3Amain)',
        );
        for (const name of ['CI', 'Demo page', 'Release']) expect(line).toContain(`[![${name}]`);
    });
});

/*
 * What runs on the runner, run here: audit-sync.mjs as a process and the "Apply the plan" script
 * taken out of the workflow, both against a fake `gh` that logs its arguments and the body files
 * it was given. Nothing reaches GitHub.
 */
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-issues-'));
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const fresh = (name: string) => {
    const dir = path.join(scratch, `${name}-${(counter += 1)}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
};

const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const entry = { args };
const at = args.indexOf('--body-file');
if (at >= 0) entry.body = fs.readFileSync(args[at + 1], 'utf8');
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(entry) + '\\n');
const line = args.join(' ');
if (JSON.parse(process.env.FAKE_GH_FAIL || '[]').some(f => line.includes(f))) process.exit(1);
const out = JSON.parse(fs.readFileSync(process.env.FAKE_GH_OUT_FILE, 'utf8'));
const key = Object.keys(out).find(k => line.startsWith(k));
const text = key === undefined ? '' : out[key];
const jq = args.indexOf('--jq');
if (jq >= 0) {
    const r = spawnSync('jq', ['-r', args[jq + 1]], { input: text, encoding: 'utf8' });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    process.exit(r.status);
}
process.stdout.write(text);
`;
const fakeBin = fresh('bin');
fs.writeFileSync(path.join(fakeBin, 'gh'), FAKE_GH, { mode: 0o755 });

interface Fake {
    out?: Record<string, string>;
    fail?: string[];
}
const fakeEnv = (log: string, fake: Fake = {}) => {
    /* a file, not an environment variable: a long issue list would not fit in one */
    fs.writeFileSync(`${log}.out`, JSON.stringify(fake.out ?? {}));
    return {
        ...process.env,
        FAKE_GH_OUT_FILE: `${log}.out`,
        PATH: `${fakeBin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}`,
        FAKE_GH_LOG: log,
        FAKE_GH_FAIL: JSON.stringify(fake.fail ?? []),
    };
};
const GhCalls = z.array(z.object({ args: z.array(z.string()), body: z.string().optional() }));
const ghCalls = (log: string) =>
    fs.existsSync(log)
        ? GhCalls.parse(
              fs
                  .readFileSync(log, 'utf8')
                  .split('\n')
                  .filter(Boolean)
                  .map((l): unknown => JSON.parse(l)),
          )
        : [];

describe('audit-sync.mjs, run as the workflow runs it', () => {
    const sync = path.join(ROOT, 'tools/audit-sync.mjs');
    const run = (
        exit: string,
        files: { out?: string; err?: string },
        fake: Fake = { out: { 'issue list': '[]' } },
    ) => {
        const dir = fresh('sync');
        const out = path.join(dir, 'audit.json');
        const err = path.join(dir, 'audit.err');
        if (files.out !== undefined) fs.writeFileSync(out, files.out);
        if (files.err !== undefined) fs.writeFileSync(err, files.err);
        const plan = path.join(dir, 'audit-plan');
        const log = path.join(dir, 'gh.log');
        const r = spawnSync(process.execPath, [sync, exit, out, err, plan], {
            encoding: 'utf8',
            env: fakeEnv(log, fake),
        });
        const planned = fs.existsSync(path.join(plan, 'plan'))
            ? fs.readdirSync(path.join(plan, 'plan')).sort()
            : [];
        const read = (...p: string[]) => fs.readFileSync(path.join(plan, ...p), 'utf8');
        return { r, plan, planned, read, log };
    };
    const json = (r: AuditReport) => JSON.stringify(r);

    it('AUDIT-03: reads only the open issues', () => {
        const { log } = run('0', { out: json(report({ production: '', all: '' })), err: '' });
        const list = ghCalls(log).find(c => c.args[1] === 'list')?.args ?? [];
        expect(list.slice(list.indexOf('--state'), list.indexOf('--state') + 2)).toEqual([
            '--state',
            'open',
        ]);
    });

    it('AUDIT-09: a night with nothing to change ends well, with the exit code written', () => {
        const { r, planned, read } = run('0', {
            out: json(report({ production: '', all: '' })),
            err: '',
        });
        expect(r.status).toBe(0);
        expect(planned).toEqual([]);
        expect(read('exit')).toBe('0');
        expect(r.stdout).toContain('0 action(s)');
    });

    it('AUDIT-02: findings (exit 1) are planned as one folder each, the exit code kept', () => {
        const { r, planned, read } = run('1', { out: json(report()), err: '' });
        expect(r.status).toBe(0);
        expect(planned).toEqual(['001', '002']);
        expect(read('plan', '001', 'title')).toBe('audit: zod 11');
        expect(read('exit')).toBe('1');
    });

    it('AUDIT-07: exit 2 plans the "couldn’t run" issue with what stderr said', () => {
        const { r, planned, read } = run('2', { out: '', err: 'ENOTFOUND registry.yarnpkg.com' });
        expect(r.status).toBe(0);
        expect(planned).toEqual(['001']);
        expect(read('plan', '001', 'title')).toBe(COULDNT_RUN_TITLE);
        expect(read('plan', '001', 'body')).toContain('ENOTFOUND registry.yarnpkg.com');
        expect(read('exit')).toBe('2');
    });

    it.each([
        [
            'an install that failed (no audit files at all)',
            '2',
            undefined,
            'yarn install failed: 503',
        ],
        ['exit 1 with empty output', '1', '', ''],
        ['exit 0 with output that is not JSON', '0', '<html>', ''],
        ['exit 1 with JSON that is not the report', '1', '{"failing":1}', ''],
        ['an exit it never gives', '137', '{}', 'killed'],
        ['no exit code at all', '', '{}', ''],
    ])('AUDIT-07: %s is exit 2, a "couldn’t run" issue and a red run', (_name, exit, out, err) => {
        const { r, planned, read } = run(exit, { out, err });
        expect(r.status).toBe(0);
        expect(planned).toEqual(['001']);
        expect(read('plan', '001', 'title')).toBe(COULDNT_RUN_TITLE);
        expect(read('exit')).toBe('2');
        expect(read('plan', '001', 'body')).toContain(err);
    });

    it('AUDIT-03: a stranger’s issue with the audit’s title is not the tracker, and is not printed', () => {
        const list = JSON.stringify([
            { number: 9, title: 'audit: zod 11', body: 'x', author: { login: 'someone' } },
            { number: 8, title: 'audit: zod 11 STRANGER', body: 'x', author: { login: 'someone' } },
        ]);
        const { r, planned, read } = run(
            '1',
            { out: json(report()), err: '' },
            { out: { 'issue list': list } },
        );
        expect(r.status).toBe(0);
        expect(planned).toEqual(['001', '002']);
        expect(read('plan', '001', 'kind')).toBe('open');
        expect(r.stdout).not.toContain('STRANGER');
    });

    it('AUDIT-09: a long list of long issue bodies is read whole', () => {
        const body = 'b'.repeat(20_000);
        const list = JSON.stringify(
            Array.from({ length: 200 }, (_, i) => ({
                number: i + 1,
                title: `bug p${i} 1`,
                body,
                author: BOT,
            })),
        );
        expect(list.length).toBeGreaterThan(3 * 1024 * 1024);
        const { r } = run(
            '0',
            { out: json(report({ production: '', all: '' })), err: '' },
            { out: { 'issue list': list } },
        );
        expect(r.stderr).not.toMatch(/ENOBUFS/);
        expect(r.status).toBe(0);
    });

    it('AUDIT-09: a list as long as gh’s limit stops the run rather than miss an issue', () => {
        const list = JSON.stringify(
            Array.from({ length: 500 }, (_, i) => ({
                number: i + 1,
                title: `x${i}`,
                body: '',
                author: BOT,
            })),
        );
        const { r, planned } = run(
            '0',
            { out: json(report({ production: '', all: '' })), err: '' },
            { out: { 'issue list': list } },
        );
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/may be cut/);
        expect(planned).toEqual([]);
    });

    it('AUDIT-09: a gh that fails fails the step', () => {
        const { r } = run(
            '0',
            { out: json(report({ production: '', all: '' })), err: '' },
            { fail: ['issue list'] },
        );
        expect(r.status).not.toBe(0);
    });
});

describe('the "Apply the plan" script, taken out of the workflow and run', () => {
    const wf = parse(fs.readFileSync(path.join(ROOT, '.github/workflows/audit.yml'), 'utf8'));
    const steps = z
        .array(z.object({ name: z.string(), run: z.string().optional() }))
        .parse(wf.jobs.issues.steps);
    const script = steps.find(s => s.name.startsWith('Apply the plan'))?.run ?? '';
    guard(script !== '', 'the workflow has no Apply the plan step');
    const BOT_LIST = (titles: string[], author: { login: string; is_bot?: boolean } = BOT) =>
        JSON.stringify(titles.map(title => ({ title, author })));
    const view = (author: { login: string; is_bot?: boolean }, state: string, title: string) =>
        JSON.stringify({ author, state, title });

    const apply = (actions: Parameters<typeof writePlan>[0], fake: Fake = {}) => {
        const dir = fresh('apply');
        const plan = path.join(dir, 'audit-plan');
        writePlan(actions, {
            dir: plan,
            write: (file, text) => {
                fs.mkdirSync(path.dirname(file), { recursive: true });
                fs.writeFileSync(file, text);
            },
        });
        const log = path.join(dir, 'gh.log');
        const r = spawnSync('bash', ['-e', '-c', script], {
            encoding: 'utf8',
            cwd: dir,
            env: {
                ...fakeEnv(log, { out: { 'issue list': '[]' }, ...fake }),
                PLAN: plan,
                GH_TOKEN: 'x',
                GH_REPO: 'o/r',
            },
        });
        return { r, calls: ghCalls(log).map(c => c.args), bodies: ghCalls(log), dir };
    };

    it('AUDIT-09: nothing planned runs no gh and ends well', () => {
        const { r, calls } = apply([]);
        expect(r.status).toBe(0);
        expect(calls).toEqual([]);
    });

    it('AUDIT-08: text reaches gh as one argument or a file, and runs nothing', () => {
        const { r, calls, bodies, dir } = apply([
            { kind: 'open', title: 'audit: $(touch pwned) `id`', body: '$(touch pwned); `id`' },
        ]);
        expect(r.status).toBe(0);
        const create = calls.find(c => c[1] === 'create');
        expect(create?.slice(0, 3)).toEqual(['issue', 'create', '--title']);
        expect(create?.[3]).toBe('audit: $(touch pwned) `id`');
        expect(bodies.find(b => b.args[1] === 'create')?.body).toBe('$(touch pwned); `id`');
        expect(fs.existsSync(path.join(dir, 'pwned'))).toBe(false);
    });

    it('AUDIT-02: opens, updates and closes through gh, a close with its comment first', () => {
        const { r, calls } = apply(
            [
                { kind: 'open', title: 'audit: a 1', body: 'new' },
                { kind: 'update', number: 4, title: 'audit: b 1', body: 'again' },
                { kind: 'close', number: 5, title: 'audit: c 1', comment: 'gone' },
            ],
            {
                out: {
                    'issue list': BOT_LIST([]),
                    'issue view 4': view(BOT, 'OPEN', 'audit: b 1'),
                    'issue view 5': view(BOT, 'OPEN', 'audit: c 1'),
                },
            },
        );
        expect(r.status).toBe(0);
        expect(
            calls.filter(c => c[1] !== 'view' && c[1] !== 'list').map(c => c.slice(0, 3)),
        ).toEqual([
            ['issue', 'create', '--title'],
            ['issue', 'edit', '4'],
            ['issue', 'comment', '5'],
            ['issue', 'close', '5'],
        ]);
    });

    it('AUDIT-04: "Re-run failed jobs" does not open an issue the bot already has open', () => {
        const { r, calls } = apply([{ kind: 'open', title: 'audit: a 1', body: 'new' }], {
            out: { 'issue list': BOT_LIST(['audit: a 1']) },
        });
        expect(r.status).toBe(0);
        expect(calls.some(c => c[1] === 'create')).toBe(false);
        /* a stranger's issue with that title does not count */
        const other = apply([{ kind: 'open', title: 'audit: a 1', body: 'new' }], {
            out: { 'issue list': BOT_LIST(['audit: a 1'], { login: 'someone', is_bot: false }) },
        });
        expect(other.calls.some(c => c[1] === 'create')).toBe(true);
    });

    it('AUDIT-02: never edits or closes an issue that is not the bot’s, or has been retitled', () => {
        const actions = [
            { kind: 'update' as const, number: 4, title: 'audit: b 1', body: 'again' },
            { kind: 'close' as const, number: 5, title: 'audit: c 1', comment: 'gone' },
        ];
        for (const [author, title] of [
            [{ login: 'someone', is_bot: false }, 'audit: b 1'],
            [{ login: 'github-actions', is_bot: false }, 'audit: b 1'],
            [BOT, 'something else'],
        ] as const) {
            const { r, calls } = apply(actions, {
                out: {
                    'issue list': BOT_LIST([]),
                    'issue view': view(author, 'OPEN', title),
                },
            });
            expect(r.status).not.toBe(0);
            expect(calls.filter(c => ['edit', 'comment', 'close'].includes(c[1]))).toEqual([]);
        }
    });

    it('AUDIT-02: an issue that is no longer open is neither edited nor closed, and that is not a failure', () => {
        const { r, calls } = apply(
            [
                { kind: 'update', number: 4, title: 'audit: b 1', body: 'again' },
                { kind: 'close', number: 5, title: 'audit: c 1', comment: 'gone' },
            ],
            {
                out: {
                    'issue list': BOT_LIST([]),
                    'issue view 4': view(BOT, 'CLOSED', 'audit: b 1'),
                    'issue view 5': view(BOT, 'CLOSED', 'audit: c 1'),
                },
            },
        );
        expect(r.status).toBe(0);
        expect(calls.filter(c => ['edit', 'comment', 'close'].includes(c[1]))).toEqual([]);
    });

    it('AUDIT-04: the apply script lists only open issues, and the planner reads only open ones', () => {
        const { calls } = apply([{ kind: 'open', title: 'audit: a 1', body: 'x' }]);
        const list = calls.find(c => c[1] === 'list');
        expect(list?.slice(list.indexOf('--state'), list.indexOf('--state') + 2)).toEqual([
            '--state',
            'open',
        ]);
    });

    it('AUDIT-09: one failing gh call does not stop the rest, and the job still ends red', () => {
        const { r, calls } = apply(
            [
                { kind: 'open', title: 'audit: first 1', body: 'a' },
                { kind: 'open', title: 'audit: second 1', body: 'b' },
            ],
            { fail: ['audit: first 1'] },
        );
        expect(r.status).not.toBe(0);
        expect(calls.filter(c => c[1] === 'create').map(c => c[3])).toEqual([
            'audit: first 1',
            'audit: second 1',
        ]);
    });

    it('AUDIT-09: more actions than the limit are refused before any gh call', () => {
        const actions = Array.from({ length: MAX_ACTIONS + 1 }, (_, i) => ({
            kind: 'open' as const,
            title: `audit: p${i} 1`,
            body: 'x',
        }));
        const { r, calls } = apply(actions);
        expect(r.status).not.toBe(0);
        expect(calls).toEqual([]);
    });

    it('AUDIT-09: a list of open issues cut at the limit stops the job before it creates', () => {
        const list = BOT_LIST(Array.from({ length: 500 }, (_, i) => `x${i}`));
        const { r, calls } = apply([{ kind: 'open', title: 'audit: a 1', body: 'x' }], {
            out: { 'issue list': list },
        });
        expect(r.status).not.toBe(0);
        expect(calls.some(c => c[1] === 'create')).toBe(false);
    });
});

describe('audit-deps.mjs, run as a process (a fake yarn)', () => {
    const script = path.join(ROOT, 'tools/audit-deps.mjs');
    const FAKE_YARN = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (process.env.FAKE_YARN_FAIL) { process.stderr.write('ENOTFOUND registry'); process.exit(1); }
if (args[1] === 'audit') {
    const rows = process.env.FAKE_YARN_AUDIT || '';
    process.stdout.write(rows);
    process.exit(rows ? 1 : 0);
}
`;
    const bin = fresh('yarn-bin');
    fs.writeFileSync(path.join(bin, 'yarn'), FAKE_YARN, { mode: 0o755 });
    const cwd = fresh('audit-deps');
    fs.writeFileSync(
        path.join(cwd, 'allowlist.json'),
        JSON.stringify({ advisories: [], licences: [] }),
    );
    const go = (args: string[], env: Record<string, string>) =>
        spawnSync(process.execPath, [script, '--allowlist', 'allowlist.json', ...args], {
            encoding: 'utf8',
            cwd,
            env: {
                ...process.env,
                ...env,
                PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
            },
        });

    it('AUDIT-01: --json prints the decision as JSON, and the exit codes are the text form’s', () => {
        const findings = { FAKE_YARN_AUDIT: `${ZOD}\n` };
        const text = go([], findings);
        expect(text.status).toBe(1);
        expect(text.stdout).toMatch(/FAILED/);
        expect(text.stdout.trimStart().startsWith('{')).toBe(false);
        const asJson = go(['--json'], findings);
        expect(asJson.status).toBe(1);
        const parsed = z
            .object({ failing: z.array(z.object({ id: z.string() })) })
            .passthrough()
            .parse(JSON.parse(asJson.stdout));
        expect(parsed.failing.map(a => a.id)).toEqual(['11']);
        expect(parsed).toMatchObject({ ok: false, severity: 'high', devSeverity: 'critical' });
        const clean = go(['--json'], {});
        expect(clean.status).toBe(0);
        expect(JSON.parse(clean.stdout)).toMatchObject({ ok: true, failing: [] });
        expect(go([], {}).stdout).not.toMatch(/^\{/);
    });

    it('AUDIT-01: when yarn fails the audit exits 2 and prints nothing to stdout', () => {
        const r = go(['--json'], { FAKE_YARN_FAIL: '1' });
        expect(r.status).toBe(2);
        expect(r.stdout).toBe('');
        expect(r.stderr).toContain("couldn't audit");
    });
});
