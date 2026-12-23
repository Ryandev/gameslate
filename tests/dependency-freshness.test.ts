import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    directDependencies,
    findStale,
    flags,
    GATE_DAYS,
    parseLock,
} from '../tools/dependency-freshness.mjs';
import {
    LIST_LIMIT,
    OUTAGE_TITLE,
    outageBody,
    planIssues,
    STALE_TITLE,
    staleBody,
} from '../tools/freshness-issues.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DAY_MS = 86_400_000;
const NOW = Date.parse('2026-12-23T00:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * DAY_MS).toISOString();

const check = (time: Record<string, string> | undefined, current = '1.0.0') =>
    findStale({
        workspaces: [{ name: 'ws', dependencies: [{ name: 'pkg', current }] }],
        registry: { pkg: time },
        now: NOW,
    });

describe('the install age gate', () => {
    it.each(['.yarnrc.yml', 'packages/sdk/template/yarnrc.yml'])(
        'FRESH-02: %s holds back versions under a week old, with no exemption',
        file => {
            const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
            expect(text).toMatch(/^npmMinimalAgeGate: 10080$/m);
            expect(text).toMatch(/^npmPreapprovedPackages: \[\]$/m);
            expect(GATE_DAYS * 24 * 60).toBe(10080);
        },
    );
});

describe('the nightly workflow', () => {
    const text = fs.readFileSync(path.join(ROOT, '.github/workflows/freshness.yml'), 'utf8');
    /* each job's lines, from `  <name>:` to the next job */
    const jobs = new Map(
        [...text.split(/^jobs:$/m)[1].split(/^ {2}(?=[\w-]+:$)/m)]
            .filter(chunk => /^[\w-]+:$/m.test(chunk.split('\n')[0] ?? ''))
            .map(chunk => [chunk.split(':')[0] ?? '', chunk] as const),
    );

    /* the apply step's script, as the workflow holds it */
    const applyScript = () => {
        const step = (jobs.get('issues') ?? '').split(/^ {6}- name: Carry out the plan$/m)[1] ?? '';
        const lines = step.split('\n');
        const start = lines.findIndex(l => l.trim() === 'run: |');
        expect(start).toBeGreaterThan(-1);
        return lines
            .slice(start + 1)
            .filter(l => l.startsWith(' '.repeat(10)) || l === '')
            .map(l => l.slice(10))
            .join('\n');
    };

    /* runs the script on a plan, with a gh that logs its calls and answers from a table */
    const apply = (opts: {
        actions: { op: string; number?: number; title: string }[];
        issues?: { number: number; title: string; state: string; login: string }[];
        failOn?: string;
    }) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-apply-'));
        fs.mkdirSync(path.join(dir, 'plan'));
        fs.mkdirSync(path.join(dir, 'bin'));
        fs.writeFileSync(
            path.join(dir, 'plan', 'plan.json'),
            JSON.stringify({ actions: opts.actions }),
        );
        opts.actions.forEach((_, i) =>
            fs.writeFileSync(path.join(dir, 'plan', `body-${i}.md`), `body ${i}`),
        );
        const issues = (opts.issues ?? []).map(i => ({
            number: i.number,
            title: i.title,
            state: i.state,
            author: { login: i.login },
        }));
        fs.writeFileSync(path.join(dir, 'issues.json'), JSON.stringify(issues));
        fs.writeFileSync(
            path.join(dir, 'bin', 'gh'),
            [
                '#!/bin/bash',
                'echo "$*" >> "$FAKE_LOG"',
                'if [ -n "${FAKE_FAIL:-}" ] && [[ "$*" == *"$FAKE_FAIL"* ]]; then exit 1; fi',
                'case "$1 $2" in',
                '  "issue list") cat "$FAKE_ISSUES" ;;',
                '  "issue view") jq --argjson n "$3" ".[] | select(.number == \\$n)" "$FAKE_ISSUES" ;;',
                'esac',
                '',
            ].join('\n'),
            { mode: 0o755 },
        );
        const r = spawnSync('bash', ['-c', applyScript()], {
            cwd: dir,
            encoding: 'utf8',
            env: {
                PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
                FAKE_LOG: path.join(dir, 'log'),
                FAKE_ISSUES: path.join(dir, 'issues.json'),
                FAKE_FAIL: opts.failOn ?? '',
                GITHUB_OUTPUT: path.join(dir, 'output'),
            },
        });
        const read = (name: string) =>
            fs.existsSync(path.join(dir, name))
                ? fs.readFileSync(path.join(dir, name), 'utf8')
                : '';
        const writes = read('log')
            .split('\n')
            .filter(l => /^issue (create|edit|close|comment)/.test(l));
        return { status: r.status, stderr: r.stderr, writes, output: read('output').trim() };
    };

    const mine = (number: number, title: string) => ({
        number,
        title,
        state: 'OPEN',
        login: 'github-actions',
    });

    it('FRESH-16: an empty plan changes nothing and reports no failure', () => {
        const r = apply({ actions: [] });
        expect(r).toMatchObject({ status: 0, writes: [], output: 'failed=false' });
    });

    it('FRESH-16: create opens an issue from the body file, unless the bot already has one open', () => {
        const create = [{ op: 'create', title: 'T one' }];
        expect(apply({ actions: create }).writes).toEqual([
            'issue create --title T one --body-file plan/body-0.md',
        ]);
        /* a re-run of the job finds the issue the first run made and edits it */
        expect(apply({ actions: create, issues: [mine(4, 'T one')] }).writes).toEqual([
            'issue edit 4 --body-file plan/body-0.md',
        ]);
        /* a stranger's issue of that title is not the bot's */
        const stranger = { ...mine(4, 'T one'), login: 'someone' };
        expect(apply({ actions: create, issues: [stranger] }).writes).toEqual([
            'issue create --title T one --body-file plan/body-0.md',
        ]);
    });

    it('FRESH-16: edit and close act only on an open issue of the bot with that title', () => {
        const edit = [{ op: 'edit', number: 4, title: 'T one' }];
        const close = [{ op: 'close', number: 4, title: 'T one' }];
        expect(apply({ actions: edit, issues: [mine(4, 'T one')] }).writes).toEqual([
            'issue edit 4 --body-file plan/body-0.md',
        ]);
        expect(apply({ actions: close, issues: [mine(4, 'T one')] }).writes).toEqual([
            'issue comment 4 --body-file plan/body-0.md',
            'issue close 4',
        ]);
        const theirs = [{ ...mine(4, 'T one'), login: 'someone' }];
        const retitled = [mine(4, 'T other')];
        const closed = [{ ...mine(4, 'T one'), state: 'CLOSED' }];
        for (const issues of [theirs, retitled, closed, []]) {
            for (const actions of [edit, close]) {
                const r = apply({ actions, issues });
                expect(r.writes).toEqual([]);
                expect(r.output).toBe('failed=true');
            }
        }
    });

    it('FRESH-16: a title with shell syntax in it is one argument', () => {
        const title = '"$(touch pwned)" `x` $HOME';
        const r = apply({ actions: [{ op: 'create', title }] });
        expect(r.writes).toEqual([`issue create --title ${title} --body-file plan/body-0.md`]);
    });

    it('FRESH-16: a long title is cut, and more than five actions are refused', () => {
        const long = 'x'.repeat(500);
        expect(apply({ actions: [{ op: 'create', title: long }] }).writes).toEqual([
            `issue create --title ${'x'.repeat(200)} --body-file plan/body-0.md`,
        ]);
        const many = Array.from({ length: 6 }, (_, i) => ({ op: 'create', title: `T${i}` }));
        const r = apply({ actions: many });
        expect(r.writes).toEqual([]);
        expect(r.output).toBe('failed=true');
    });

    it('FRESH-16: one failing gh call does not stop the rest, and the run still ends red', () => {
        const r = apply({
            actions: [
                { op: 'create', title: 'T one' },
                { op: 'create', title: 'T two' },
            ],
            failOn: 'issue create --title T one',
        });
        expect(r.writes).toEqual([
            'issue create --title T one --body-file plan/body-0.md',
            'issue create --title T two --body-file plan/body-1.md',
        ]);
        expect(r.status).toBe(0);
        expect(r.output).toBe('failed=true');
    });

    it('FRESH-16: an unknown op is a failure, not a skip', () => {
        const r = apply({ actions: [{ op: 'delete', number: 4, title: 'T one' }] });
        expect(r.output).toBe('failed=true');
    });

    it('FRESH-16: the red verdict is its own job, so re-running failed jobs repeats no write', () => {
        const write = jobs.get('issues') ?? '';
        const verdict = jobs.get('verdict') ?? '';
        expect(write).toMatch(/outputs:\n\s+failed: \$\{\{ steps\.apply\.outputs\.failed \}\}/);
        expect(write).not.toMatch(/\bexit [1-9]/);
        expect(verdict).toMatch(/needs: issues\n\s+if: always\(\)/);
        expect(verdict).toMatch(/\$\{\{ needs\.issues\.outputs\.failed \}\}/);
        expect(verdict).toMatch(/\$\{\{ needs\.issues\.result \}\}/);
        expect(verdict).not.toMatch(/:\s*write\b|actions\/checkout@/);
    });

    it('FRESH-15: setup and the check cannot stop the plan from running', () => {
        const read = jobs.get('check') ?? '';
        expect(read).toMatch(/name: Enable Corepack\n\s+continue-on-error: true/);
        expect(read).toMatch(/name: Plan the issue changes\n\s+if: always\(\)/);
    });

    it('FRESH-13: the issue list asks for authors and the same limit the plan refuses at', () => {
        const read = jobs.get('check') ?? '';
        expect(read).toContain(`--limit ${LIST_LIMIT}`);
        expect(read).toMatch(/--json number,title,state,author/);
    });

    it('FRESH-08: reads in a job that cannot write, and writes in one that checks out and runs no repository code', () => {
        const read = jobs.get('check') ?? '';
        const write = jobs.get('issues') ?? '';
        expect(read).toContain('actions/checkout@');
        expect(read).toContain('issues: read');
        expect(read).not.toMatch(/:\s*write\b/);
        expect(write).toMatch(/^ {6}issues: write$/m);
        expect(write).not.toMatch(/actions\/checkout@|\b(yarn|npm|npx|corepack|node)\b/);
        /* the issue's text reaches gh as a file, never as part of a command line */
        expect(write).toContain('--body-file');
        expect(write).not.toMatch(/--body\s/);
        expect(text).toMatch(/^on:\n {2}schedule:/m);
        expect(text).toContain('workflow_dispatch:');
    });

    it('FRESH-08: the check also runs when the registry could not answer', () => {
        expect(jobs.get('check')).toMatch(
            /continue-on-error: true\n\s+run: node tools\/dependency-freshness\.mjs check/,
        );
    });
});

describe('findStale', () => {
    it('FRESH-03: lists a newer version that is at least 7 days old', () => {
        const result = check({ '1.0.0': daysAgo(90), '1.0.1': daysAgo(10) });
        expect(result).toEqual({
            status: 'checked',
            stale: [
                {
                    workspace: 'ws',
                    name: 'pkg',
                    current: '1.0.0',
                    newer: '1.0.1',
                    ageDays: 10,
                    kind: 'patch',
                },
            ],
        });
    });

    it('FRESH-04: skips a version younger than 7 days, and offers the older newer one', () => {
        expect(check({ '1.0.0': daysAgo(90), '1.1.0': daysAgo(6.5) })).toEqual({
            status: 'checked',
            stale: [],
        });
        const result = check({ '1.0.0': daysAgo(90), '1.0.1': daysAgo(20), '1.1.0': daysAgo(2) });
        expect(result.status === 'checked' && result.stale.map(s => s.newer)).toEqual(['1.0.1']);
        /* exactly 7 days is old enough */
        expect(check({ '1.0.0': daysAgo(90), '1.0.1': daysAgo(7) }).status).toBe('checked');
        const edge = check({ '1.0.0': daysAgo(90), '1.0.1': daysAgo(7) });
        expect(edge.status === 'checked' && edge.stale).toHaveLength(1);
    });

    it('FRESH-05: marks minor and major changes, and offers the newest old-enough version', () => {
        const time = {
            '1.0.0': daysAgo(200),
            '1.2.0': daysAgo(100),
            '2.0.0': daysAgo(30),
            '2.0.1-beta.1': daysAgo(20),
            created: daysAgo(300),
            modified: daysAgo(1),
        };
        const result = check(time);
        expect(result.status === 'checked' && result.stale.map(s => [s.newer, s.kind])).toEqual([
            ['2.0.0', 'major'],
        ]);
        const minor = check({ '1.0.0': daysAgo(200), '1.2.0': daysAgo(100) });
        expect(minor.status === 'checked' && minor.stale[0]?.kind).toBe('minor');
    });

    it('lists nothing for a dependency already on the newest version', () => {
        expect(check({ '1.0.0': daysAgo(90), '0.9.0': daysAgo(200) })).toEqual({
            status: 'checked',
            stale: [],
        });
    });

    it('FRESH-06: an unreadable registry is unreachable, never up to date', () => {
        const result = findStale({
            workspaces: [
                {
                    name: 'ws',
                    dependencies: [
                        { name: 'a', current: '1.0.0' },
                        { name: 'b', current: '1.0.0' },
                    ],
                },
            ],
            registry: { a: { '1.0.0': daysAgo(9), '1.0.1': daysAgo(8) }, b: undefined },
            now: NOW,
        });
        expect(result).toEqual({ status: 'unreachable', reason: 'no registry data for b' });
    });

    it('refuses a date it cannot read instead of guessing', () => {
        expect(() => check({ '1.0.0': daysAgo(9), '1.0.1': 'yesterday' })).toThrow(/bad date/);
    });
});

describe('reading the workspaces', () => {
    const lock = parseLock(
        [
            '"zod@npm:^3.0.0":',
            '  version: 3.25.1',
            '  resolution: "zod@npm:3.25.1"',
            '',
            '"a@npm:^1.0.0, a@npm:^1.1.0":',
            '  version: 1.1.4',
            '',
        ].join('\n'),
    );

    it('FRESH-07: lists registry dependencies with their locked versions, leaving out workspace links', () => {
        expect(
            directDependencies(
                {
                    name: 'x',
                    dependencies: { zod: '^3.0.0', '@gameslate/sdk': 'workspace:*' },
                    devDependencies: { a: '^1.1.0' },
                },
                lock,
            ),
        ).toEqual([
            { name: 'a', current: '1.1.4' },
            { name: 'zod', current: '3.25.1' },
        ]);
    });

    it('throws on a dependency the lock lacks', () => {
        expect(() =>
            directDependencies({ name: 'x', dependencies: { nope: '^1.0.0' } }, lock),
        ).toThrow(/isn't in yarn.lock/);
    });

    it('reads --name value pairs and refuses a bare flag', () => {
        expect(flags(['--out', 'f'])).toEqual({ out: 'f' });
        expect(() => flags(['--out'])).toThrow(/bad flag/);
    });
});

describe('planIssues', () => {
    const stale = [
        {
            workspace: 'ws',
            name: 'pkg',
            current: '1.0.0',
            newer: '2.0.0',
            ageDays: 9,
            kind: 'major' as const,
        },
    ];
    const open = (title: string, number: number, login = 'github-actions') => ({
        number,
        title,
        state: 'open',
        author: { login },
    });

    it('FRESH-13: only issues the Actions bot wrote count as ours', () => {
        const result = { status: 'checked' as const, stale };
        for (const login of ['github-actions', 'app/github-actions', 'github-actions[bot]'])
            expect(planIssues({ result, existing: [open(STALE_TITLE, 7, login)] })).toMatchObject([
                { op: 'edit', number: 7 },
            ]);
        /* a stranger's look-alike is neither edited nor closed: the bot opens its own */
        expect(planIssues({ result, existing: [open(STALE_TITLE, 7, 'someone')] })).toMatchObject([
            { op: 'create' },
        ]);
        expect(
            planIssues({
                result: { status: 'checked', stale: [] },
                existing: [open(STALE_TITLE, 7, 'someone')],
            }),
        ).toEqual([]);
    });

    it('FRESH-13: a list that may have been cut at the limit is an error, not a short list', () => {
        const existing = Array.from({ length: LIST_LIMIT }, (_, i) => open(`issue ${i}`, i + 1));
        expect(() => planIssues({ result: { status: 'checked', stale: [] }, existing })).toThrow(
            /limit/,
        );
    });

    it('FRESH-14: registry text goes in a fence longer than any backtick run in it', () => {
        const reason = 'bad ````` &commat;someone @someone https://x.example ~~y~~';
        const body = outageBody(reason);
        expect(body).toContain(`\n\`\`\`\`\`\`\n${reason}\n\`\`\`\`\`\`\n`);
        expect(outageBody('plain')).toContain('\n```\nplain\n```\n');
    });

    it('FRESH-14: a package name npm would not accept is refused, not stripped', () => {
        expect(() => staleBody([{ ...stale[0], name: '@evil|x' }])).toThrow(/package name/);
        expect(() => staleBody([{ ...stale[0], name: 'pkg\n@someone' }])).toThrow(/package name/);
        expect(staleBody([{ ...stale[0], name: '@types/node' }])).toContain('| @types/node |');
        expect(staleBody([{ ...stale[0], name: 'string_decoder' }])).toContain(
            '| string_decoder |',
        );
    });

    it('FRESH-09: opens the rolling issue when something is behind', () => {
        const [action, ...rest] = planIssues({
            result: { status: 'checked', stale },
            existing: [],
        });
        expect(rest).toEqual([]);
        expect(action).toMatchObject({ op: 'create', title: STALE_TITLE });
        expect(action?.body).toContain('| pkg | ws | 1.0.0 | 2.0.0 | major (breaking) | 9 |');
    });

    it('FRESH-10: rewrites the open rolling issue, and does not read a closed one as open', () => {
        const existing = [open(STALE_TITLE, 7)];
        expect(planIssues({ result: { status: 'checked', stale }, existing })).toMatchObject([
            { op: 'edit', number: 7 },
        ]);
        const closed = [{ number: 7, title: STALE_TITLE, state: 'closed' }];
        expect(
            planIssues({ result: { status: 'checked', stale }, existing: closed }),
        ).toMatchObject([{ op: 'create' }]);
    });

    it('FRESH-11: closes the rolling issue when nothing is listed, and does nothing without one', () => {
        expect(
            planIssues({
                result: { status: 'checked', stale: [] },
                existing: [open(STALE_TITLE, 7)],
            }),
        ).toMatchObject([{ op: 'close', number: 7 }]);
        expect(planIssues({ result: { status: 'checked', stale: [] }, existing: [] })).toEqual([]);
    });

    it('FRESH-12: an outage opens or updates its own issue and leaves the rolling one alone', () => {
        const result = { status: 'unreachable' as const, reason: 'no registry data for b' };
        expect(planIssues({ result, existing: [open(STALE_TITLE, 7)] })).toMatchObject([
            { op: 'create', title: OUTAGE_TITLE },
        ]);
        const again = planIssues({
            result,
            existing: [open(OUTAGE_TITLE, 8), open(STALE_TITLE, 7)],
        });
        expect(again).toMatchObject([{ op: 'edit', number: 8 }]);
        expect(again[0]?.body).toContain('Reason:\n```\nno registry data for b\n```');
    });

    it('FRESH-12: a recovered check closes the outage issue', () => {
        expect(
            planIssues({
                result: { status: 'checked', stale: [] },
                existing: [open(OUTAGE_TITLE, 8)],
            }),
        ).toMatchObject([{ op: 'close', number: 8 }]);
    });

    it('lists majors first in the body', () => {
        const body = staleBody([
            { ...stale[0], name: 'a', kind: 'patch' },
            { ...stale[0], name: 'z', kind: 'major' },
        ]);
        expect(body.indexOf('| z |')).toBeLessThan(body.indexOf('| a |'));
    });

    it('throws on a result it does not know', () => {
        // @ts-expect-error a result of an unknown status
        expect(() => planIssues({ result: { status: 'weird' }, existing: [] })).toThrow(/unknown/);
    });
});

describe('the plan command', () => {
    const run = (result: string | undefined, existing: unknown) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-plan-'));
        const resultPath = path.join(dir, 'result.json');
        if (result !== undefined) fs.writeFileSync(resultPath, result);
        fs.writeFileSync(path.join(dir, 'existing.json'), JSON.stringify(existing));
        const out = path.join(dir, 'nested', 'plan');
        const r = spawnSync(
            'node',
            [
                path.join(ROOT, 'tools/dependency-freshness.mjs'),
                'plan',
                '--result',
                resultPath,
                '--existing',
                path.join(dir, 'existing.json'),
                '--out',
                out,
            ],
            { encoding: 'utf8' },
        );
        const planFile = path.join(out, 'plan.json');
        const plan = fs.existsSync(planFile) ? JSON.parse(fs.readFileSync(planFile, 'utf8')) : null;
        return { status: r.status, plan };
    };

    it('FRESH-15: a clean night writes an empty plan and exits 0', () => {
        const r = run(JSON.stringify({ status: 'checked', stale: [] }), []);
        expect(r.status).toBe(0);
        expect(r.plan).toEqual({ actions: [] });
    });

    it('FRESH-15: a result file that cannot be read is the "couldn\'t run" outcome', () => {
        for (const text of ['', '{not json', '{"status":"weird"}']) {
            const r = run(text, []);
            expect(r.status).toBe(0);
            expect(r.plan).toMatchObject({ actions: [{ op: 'create', title: OUTAGE_TITLE }] });
        }
    });

    it('FRESH-15: a missing result file is the "couldn\'t run" outcome', () => {
        expect(run(undefined, []).plan).toMatchObject({ actions: [{ op: 'create' }] });
    });
});
