import fs from 'node:fs';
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
import { OUTAGE_TITLE, planIssues, STALE_TITLE, staleBody } from '../tools/freshness-issues.mjs';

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
    /* the two jobs' lines, split where the second begins */
    const [checkJob = '', issuesJob = ''] = text.split(/^ {2}issues:$/m);
    const jobs = new Map([
        ['check', checkJob],
        ['issues', issuesJob],
    ]);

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
    const open = (title: string, number: number) => ({ number, title, state: 'open' });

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
        expect(again[0]?.body).toContain('Reason: no registry data for b');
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
