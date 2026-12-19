import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const text = fs.readFileSync(
    path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'),
    'utf8',
);

const MAIN_ONLY = "github.ref == 'refs/heads/main'";

interface Job {
    if?: string;
    permissions?: unknown;
    steps?: Array<{ uses?: string }>;
}
interface Workflow {
    on?: unknown;
    permissions?: unknown;
    jobs?: Record<string, Job>;
}

function jobProblems(name: string, job: Job): string[] {
    const found: string[] = [];
    if (job.if !== MAIN_ONLY) found.push(`job ${name} is not main only`);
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
    if (JSON.stringify(Object.keys(jobs)) !== '["build","deploy"]') {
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

    it('DEMO-22: the engine is built from commits pinned in full, twice, and the builds must match', () => {
        const script = fs.readFileSync(
            path.resolve(import.meta.dirname, '../tools/demo-engine/ci-build.sh'),
            'utf8',
        );
        expect(script).toMatch(/^EMSDK_COMMIT=[0-9a-f]{40}\b/m);
        expect(script).toMatch(/^DOOM_COMMIT=[0-9a-f]{40}\b/m);
        expect(script).toMatch(/two builds of the same source differ/);
        const build = fs.readFileSync(
            path.resolve(import.meta.dirname, '../tools/demo-engine/build.sh'),
            'utf8',
        );
        expect(build).toMatch(/ffile-prefix-map/);
        const engine = fs.readFileSync(
            path.resolve(import.meta.dirname, '../.github/workflows/engine.yml'),
            'utf8',
        );
        const uses = [...engine.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map(m => m[1] ?? '');
        for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
        expect(engine).not.toMatch(/secrets\./);
        expect(engine).toMatch(/^permissions:\n {2}contents: read\n/m);
        expect(text).toMatch(/tools\/demo-engine\/ci-build\.sh/);
    });
});
