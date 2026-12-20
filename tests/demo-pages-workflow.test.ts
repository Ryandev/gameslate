import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const text = fs.readFileSync(
    path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'),
    'utf8',
);

const MAIN_ONLY = "github.ref == 'refs/heads/main'";
/* building and checking (not deploying) may also be run by hand from any branch, to try a change */
const MAIN_OR_MANUAL =
    "github.ref == 'refs/heads/main' || github.event_name == 'workflow_dispatch'";

interface Job {
    if?: string;
    permissions?: unknown;
    needs?: string[] | string;
    steps?: Array<{
        uses?: string;
        run?: string;
        if?: string;
        env?: Record<string, string>;
        with?: Record<string, unknown>;
    }>;
}
interface Workflow {
    concurrency?: Record<string, unknown>;
    on?: unknown;
    permissions?: unknown;
    jobs?: Record<string, Job>;
}

function jobProblems(name: string, job: Job): string[] {
    const found: string[] = [];
    const wanted = name === 'deploy' ? MAIN_ONLY : MAIN_OR_MANUAL;
    if (job.if !== wanted) found.push(`job ${name} does not run only where it should (${wanted})`);
    const expected = name === 'deploy' ? { pages: 'write', 'id-token': 'write' } : undefined;
    if (JSON.stringify(job.permissions) !== JSON.stringify(expected)) {
        found.push(`job ${name} has permissions ${JSON.stringify(job.permissions)}`);
    }
    for (const step of job.steps ?? []) {
        if (step.uses && !/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/.test(step.uses)) {
            found.push(`${step.uses} is not pinned by a full sha`);
        }
    }
    return found;
}

/** What is wrong with a Pages workflow's text, by the rules of DEMO-11 (empty when none). */
function problems(source: string): string[] {
    const wf = parse(source) as Workflow;
    const found: string[] = [];
    const on = wf.on as Record<string, unknown> | undefined;
    if (JSON.stringify(Object.keys(on ?? {}).sort()) !== '["push","workflow_dispatch"]') {
        found.push(`triggers are ${Object.keys(on ?? {}).join(', ')}`);
    }
    if (JSON.stringify(on?.push) !== '{"branches":["main"]}') found.push('push is not main only');
    if (JSON.stringify(wf.permissions) !== '{"contents":"read"}') {
        found.push('default permissions are not contents: read');
    }
    const jobs = wf.jobs ?? {};
    if (JSON.stringify(Object.keys(jobs)) !== '["engine","plugin","build","deploy"]') {
        found.push(`jobs are ${Object.keys(jobs).join(', ')}`);
    }
    for (const [name, job] of Object.entries(jobs)) found.push(...jobProblems(name, job));
    if (/\bsecrets\b/.test(source)) found.push('names a secret');
    if (/pull_request/.test(source)) found.push('names pull_request');
    return found;
}

describe('the demo page workflow', () => {
    it('DEMO-11: the workflow has none of the faults the rules name', () => {
        expect(problems(text)).toEqual([]);
    });

    it('DEMO-11: every action is pinned by a full commit sha', () => {
        const uses = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map(m => m[1] ?? '');
        expect(uses.length).toBeGreaterThan(0);
        for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    });

    it.each([
        [
            'write-all permissions',
            (t: string) =>
                t.replace(/^permissions:\n {2}contents: read\n/m, 'permissions: write-all\n'),
        ],
        [
            'a schedule trigger after workflow_dispatch',
            (t: string) =>
                t.replace(
                    '  workflow_dispatch:\n',
                    "  workflow_dispatch:\n  schedule:\n    - cron: '0 0 * * *'\n",
                ),
        ],
        [
            'a workflow_run trigger',
            (t: string) =>
                t.replace(
                    '  workflow_dispatch:\n',
                    '  workflow_dispatch:\n  workflow_run:\n    workflows: [CI]\n',
                ),
        ],
        [
            'a third job with no if',
            (t: string) =>
                `${t}\n  extra:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`,
        ],
        [
            'a secret read as secrets[...]',
            (t: string) => t.replace('yarn build:demo', "yarn build:demo ${{ secrets['X'] }}"),
        ],
        [
            'write permission on the build job',
            (t: string) =>
                t.replace(
                    '    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout gameslate',
                    '    runs-on: ubuntu-latest\n    permissions:\n      contents: write\n    steps:\n      - name: Checkout gameslate',
                ),
        ],
        [
            'an action pinned by a tag',
            (t: string) => t.replace(/actions\/checkout@[0-9a-f]{40}/, 'actions/checkout@v4'),
        ],
    ])('DEMO-11: %s is found', (_name, mutate) => {
        const mutated = mutate(text);
        expect(mutated).not.toBe(text);
        expect(problems(mutated).length).toBeGreaterThan(0);
    });

    it('DEMO-11: a failed page check keeps what the page showed: the upload, after the check, takes the folder the check writes to', () => {
        const wf = parse(text) as Workflow;
        const steps = wf.jobs?.build?.steps ?? [];
        const check = steps.findIndex(step => step.run?.includes('ui-check-demo-page'));
        const keep = steps.findIndex(step => step.uses?.includes('upload-artifact'));
        expect(check).toBeGreaterThanOrEqual(0);
        expect(keep).toBeGreaterThan(check);
        const out = steps[check]?.env?.GAMESLATE_CHECK_OUT;
        expect(out).toBeTruthy();
        expect(steps[keep]?.if).toBe('failure()');
        expect(steps[keep]?.with?.path).toBe(out);
        expect(steps[keep]?.with?.['retention-days']).toBe(14);
    });

    it("DEMO-11: a run from another branch has a concurrency group of its own, and main's deploys wait, never cancel", () => {
        const wf = parse(text) as Workflow;
        expect(wf.concurrency?.['cancel-in-progress']).toBe(false);
        const group = String(wf.concurrency?.group);
        /* evaluated as GitHub would: main gets 'pages', any other ref its own */
        expect(group).toContain("github.ref == 'refs/heads/main' && 'pages'");
        expect(group).toContain("format('pages-{0}', github.ref)");
    });

    it('DEMO-23: the plugin is built in its own read-only job, its four files cross and are checked against PINNED before the page is built', () => {
        const commit = fs
            .readFileSync(path.resolve(import.meta.dirname, '../tools/demo-plugin/COMMIT'), 'utf8')
            .trim();
        expect(commit).toMatch(/^[0-9a-f]{40}$/);
        const wf = parse(text) as Workflow;
        const names = (job: string) => (wf.jobs?.[job]?.steps ?? []).map(step => step.run ?? '');
        expect(names('plugin').join('\n')).toContain('tools/demo-plugin/build.sh');
        expect(names('build').join('\n')).not.toContain('tools/demo-plugin/build.sh');
        expect(names('build').join('\n')).toContain('tools/demo-plugin/verify-plugin.sh');
        expect(wf.jobs?.build).toMatchObject({ needs: ['engine', 'plugin'] });
        expect(text.indexOf('tools/demo-plugin/verify-plugin.sh')).toBeLessThan(
            text.indexOf('yarn build:demo'),
        );
        expect(text).toMatch(/GAMESLATE_DEMO_PLUGIN_DIR/);
    });

    it('DEMO-41: no job restores or saves the Actions cache, and the engine job checks its other files before handing them on', () => {
        expect(text).not.toMatch(/actions\/cache/);
        const wf = parse(text) as Workflow;
        const runs = (wf.jobs?.engine?.steps ?? []).map(step => step.run ?? '');
        const verify = runs.findIndex(run => run.includes('verify-engine.sh'));
        const check = runs.findIndex(run => run.includes('tools/demo-engine-check.mjs'));
        expect(verify).toBeGreaterThanOrEqual(0);
        expect(check).toBeGreaterThan(verify);
        const upload = (wf.jobs?.engine?.steps ?? []).findIndex(step =>
            step.uses?.includes('upload-artifact'),
        );
        expect(upload).toBeGreaterThan(check);
    });

    it('DEMO-23: pull-request CI builds no engine, which the spec says (the page check of the live line is held in pages.yml only)', () => {
        const ci = fs.readFileSync(
            path.resolve(import.meta.dirname, '../.github/workflows/ci.yml'),
            'utf8',
        );
        expect(ci).not.toMatch(/GAMESLATE_ENGINE_DIR|GAMESLATE_DEMO_PLUGIN_DIR/);
        const spec = fs.readFileSync(
            path.resolve(import.meta.dirname, '../docs/specs/demo-page.md'),
            'utf8',
        );
        expect(spec).toContain('pull-request CI builds neither, so it is not held there');
    });
});
