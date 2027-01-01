import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

/* The hourly look that has the site made again when a plugin is out (docs/specs/site.md, SITE-54, 55). */
const text = fs.readFileSync(
    path.resolve(import.meta.dirname, '../.github/workflows/site-follow.yml'),
    'utf8',
);
const Workflow = z.object({
    on: z.record(z.string(), z.unknown()),
    permissions: z.record(z.string(), z.string()),
    concurrency: z.object({ group: z.string(), 'cancel-in-progress': z.boolean() }),
    jobs: z.record(
        z.string(),
        z.object({
            if: z.string().optional(),
            needs: z.union([z.string(), z.array(z.string())]).optional(),
            permissions: z.record(z.string(), z.string()).optional(),
            'timeout-minutes': z.number(),
            steps: z.array(
                z.object({
                    run: z.string().optional(),
                    uses: z.string().optional(),
                    env: z.record(z.string(), z.string()).optional(),
                }),
            ),
        }),
    ),
});
const wf = Workflow.parse(parse(text));
const { look, start, tell } = wf.jobs;

/* a job's script with a `gh` that logs what it was asked and answers a list with `LIST`, through its --jq */
function run(script: string, env: Record<string, string>, list: object[]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-site-follow-'));
    try {
        fs.writeFileSync(
            path.join(dir, 'gh'),
            `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[1] === 'list') {
    const jq = args[args.indexOf('--jq') + 1];
    /* a field that isn't asked for isn't there */
    const fields = args[args.indexOf('--json') + 1].split(',');
    const list = JSON.parse(process.env.LIST).map(o => Object.fromEntries(fields.map(f => [f, o[f]])));
    const r = require('node:child_process').spawnSync('jq', ['-r', jq], { input: JSON.stringify(list), encoding: 'utf8' });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    process.exit(r.status);
}
fs.appendFileSync('calls', JSON.stringify(args) + '\\n');
`,
            { mode: 0o755 },
        );
        const r = spawnSync('bash', ['-e', '-c', script], {
            cwd: dir,
            encoding: 'utf8',
            env: {
                ...process.env,
                ...env,
                PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`,
                LIST: JSON.stringify(list),
                GITHUB_OUTPUT: path.join(dir, 'output'),
            },
        });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        const read = (name: string) => {
            const file = path.join(dir, name);
            return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
        };
        const calls = read('calls').split('\n').filter(Boolean);
        return {
            calls: calls.map(l => z.array(z.string()).parse(JSON.parse(l))),
            output: read('output'),
        };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('the hourly look for a plugin’s release', () => {
    it('SITE-54: can be started, and has an hourly timer under that; from main only, and holds no secret', () => {
        expect(wf.on).toEqual({ schedule: [{ cron: '23 * * * *' }], workflow_dispatch: null });
        expect(look.if).toBe("github.ref == 'refs/heads/main'");
        expect(start).toMatchObject({
            needs: 'look',
            if: "needs.look.outputs.behind == 'true'",
        });
        expect(tell.if).toBe("${{ !cancelled() && github.ref == 'refs/heads/main' }}");
        expect(text).not.toMatch(/\bsecrets\b/);
        /* its own group: never in the place of a deploy of the site */
        expect(wf.concurrency).toEqual({ group: 'site-follow', 'cancel-in-progress': false });
    });

    it('SITE-54: the job that runs our code only reads, and each that writes has one right and runs none of it', () => {
        expect(wf.permissions).toEqual({ contents: 'read' });
        expect(look.permissions).toBeUndefined();
        expect(start.permissions).toEqual({ actions: 'write' });
        expect(tell.permissions).toEqual({ issues: 'write' });
        for (const job of [start, tell]) expect(job.steps.filter(s => s.uses)).toEqual([]);
        /* the look needs no install, so none of a dependency's code runs with the token beside it */
        expect(look.steps.map(s => s.run).filter(Boolean)).toEqual(['node tools/site-follow.mjs']);
    });

    describe('starting the build', () => {
        const starts = (list: object[]) => run(start.steps[0].run ?? '', {}, list);
        const done = (conclusion: string) => ({ status: 'completed', conclusion });
        const DISPATCH = ['workflow', 'run', 'pages.yml', '--ref', 'main'];

        it('SITE-54: starts the site’s own workflow on main, and says how the last one ended', () => {
            expect(starts([done('success')])).toEqual({
                calls: [DISPATCH],
                output: 'last=success',
            });
            expect(starts([])).toEqual({ calls: [DISPATCH], output: 'last=' });
            /* a skipped or replaced run built nothing, so it says nothing */
            expect(
                starts([done('skipped'), done('cancelled'), done('failure'), done('success')]),
            ).toEqual({ calls: [DISPATCH], output: 'last=failure' });
        });

        it.each(['queued', 'pending', 'waiting', 'in_progress'])(
            'SITE-54: leaves a run of main that is %s alone, and its place',
            status => {
                const { calls } = starts([{ status, conclusion: '' }, done('success')]);
                expect(calls).toEqual([]);
            },
        );
    });

    it('SITE-54: a pull request from a fork’s own main is no build of ours', () => {
        const theirs = { event: 'pull_request', status: 'in_progress', conclusion: '' };
        const failed = { event: 'pull_request', status: 'completed', conclusion: 'failure' };
        const ours = { event: 'push', status: 'completed', conclusion: 'success' };
        const { calls, output } = run(start.steps[0].run ?? '', {}, [theirs, failed, ours]);
        expect(calls).toEqual([['workflow', 'run', 'pages.yml', '--ref', 'main']]);
        expect(output).toBe('last=success');
        expect(Number(/--limit (\d+)/.exec(start.steps[0].run ?? '')?.[1])).toBeGreaterThanOrEqual(
            200,
        );
    });

    describe('telling us', () => {
        const title = "site: it can't follow the plugins' releases";
        const ours = { number: 7, title };
        const other = { number: 5, title: 'audit: something else' };
        const tells = (env: Record<string, string>, open: object[]) =>
            run(
                tell.steps[0].run ?? '',
                {
                    LOOK: 'success',
                    BEHIND: 'true',
                    REFUSED: '',
                    START: 'success',
                    LAST: 'success',
                    ...env,
                },
                open,
            ).calls;

        it.each([
            ['the look failed', { LOOK: 'failure', BEHIND: '', START: 'skipped', LAST: '' }],
            ['the build couldn’t be started', { START: 'failure', LAST: '' }],
            ['the last build failed', { LAST: 'failure' }],
        ])('SITE-55: %s: one issue, which the next hour updates', (_what, env) => {
            const [opened, ...more] = tells(env, [other]);
            expect(more).toEqual([]);
            expect(opened.slice(0, 4)).toEqual(['issue', 'create', '--title', title]);
            expect(opened.at(-1)).toMatch(/closes itself/);
            expect(tells(env, [other, ours]).map(c => c.slice(0, 3))).toEqual([
                ['issue', 'edit', '7'],
            ]);
        });

        it('SITE-55: a refused release is named until it fits, with the site up to date or being made', () => {
            const REFUSED = 'snes 1.2.0, ps1 (no release to have)';
            const upToDate = { BEHIND: 'false', START: 'skipped', LAST: '' };
            const beingMade = { BEHIND: 'true', START: 'success', LAST: 'success' };
            for (const env of [upToDate, beingMade]) {
                const [opened, ...more] = tells({ ...env, REFUSED }, []);
                expect(more).toEqual([]);
                expect(opened.slice(0, 2)).toEqual(['issue', 'create']);
                expect(opened.at(-1)).toContain(REFUSED);
                expect(tells({ ...env, REFUSED }, [ours]).map(c => c.slice(0, 3))).toEqual([
                    ['issue', 'edit', '7'],
                ]);
            }
            expect(tell.steps[0].env?.REFUSED).toBe('${{ needs.look.outputs.refused }}');
        });

        it('SITE-55: a build under way is no news, and the issue closes once the site has caught up', () => {
            expect(tells({}, [ours])).toEqual([]);
            expect(tells({ LAST: '' }, [ours])).toEqual([]);
            const fine = { BEHIND: 'false', START: 'skipped', LAST: '' };
            expect(tells(fine, [other])).toEqual([]);
            expect(tells(fine, [other, ours]).map(c => c.slice(0, 3))).toEqual([
                ['issue', 'close', '7'],
            ]);
        });
    });
});
