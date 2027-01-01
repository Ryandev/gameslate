import fs from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const text = fs.readFileSync(
    path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'),
    'utf8',
);

/* owner/repo, or an action in a folder of one (actions/cache/restore), at a full sha */
const PINNED_ACTION = /^[\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@[0-9a-f]{40}$/;

const MAIN_ONLY = "github.ref == 'refs/heads/main'";
/* building and checking (not deploying) may also be run by hand from any branch, to try a change,
   and on a pull request (DEMO-49) */
const MAIN_OR_MANUAL =
    "github.ref == 'refs/heads/main' || github.event_name == 'workflow_dispatch' || github.event_name == 'pull_request'";

/* a Release run goes on only when it was a pushed tag's and passed (SITE-52) */
const NOT_A_REHEARSAL =
    "github.event_name != 'workflow_run' || (github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' && startsWith(github.event.workflow_run.head_branch, 'v'))";
/* the jobs every other one needs, so a skipped one skips them all */
const FIRST = `(${NOT_A_REHEARSAL}) && (${MAIN_OR_MANUAL})`;
const AFTER_A_RELEASE = { workflows: ['Release'], types: ['completed'] };

/* the text the page is not made from: a pull request that changes nothing else skips the run */
const TEXT = ['docs/**', '.claude/**', 'AGENTS.md', 'CLAUDE.md', 'PRINCIPLES.md', 'README.md'];
const ON_PULL_REQUEST = { branches: ['main'], 'paths-ignore': TEXT };

interface Job {
    if?: string;
    permissions?: unknown;
    needs?: string[] | string;
    'timeout-minutes'?: number;
    steps?: Array<{
        uses?: string;
        run?: string;
        if?: string;
        id?: string;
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

function stepProblems(name: string, job: Job): string[] {
    const found: string[] = [];
    for (const step of job.steps ?? []) {
        if (step.uses && !PINNED_ACTION.test(step.uses)) {
            found.push(`${step.uses} is not pinned by a full sha`);
        }
        /* the run's own commit: after a release that is main's, never the tag's */
        if (
            step.uses?.startsWith('actions/checkout@') &&
            Object.keys(step.with ?? {}).join() !== 'persist-credentials'
        ) {
            found.push(`job ${name} checks out something named`);
        }
        /* a pushed tag's name, a fork's branch: read by an `if`, never by a step */
        if (JSON.stringify(step).includes('github.event.')) {
            found.push(`job ${name} hands a step what an event said`);
        }
    }
    return found;
}

function jobProblems(name: string, job: Job): string[] {
    const found: string[] = [];
    const wanted =
        name === 'package' || name === 'deploy'
            ? MAIN_ONLY
            : name === 'engine' || name === 'plugin'
              ? FIRST
              : MAIN_OR_MANUAL;
    if (job.if !== wanted) found.push(`job ${name} does not run only where it should (${wanted})`);
    const expected = name === 'deploy' ? { pages: 'write', 'id-token': 'write' } : undefined;
    if (JSON.stringify(job.permissions) !== JSON.stringify(expected)) {
        found.push(`job ${name} has permissions ${JSON.stringify(job.permissions)}`);
    }
    return [...found, ...stepProblems(name, job)];
}

/** What is wrong with a Pages workflow's text, by the rules of DEMO-11 (empty when none). */
function problems(source: string): string[] {
    const wf = parse(source) as Workflow;
    const found: string[] = [];
    const on = wf.on as Record<string, unknown> | undefined;
    if (
        JSON.stringify(Object.keys(on ?? {}).sort()) !==
        '["pull_request","push","workflow_dispatch","workflow_run"]'
    ) {
        found.push(`triggers are ${Object.keys(on ?? {}).join(', ')}`);
    }
    for (const [trigger, wanted] of [
        ['workflow_run', AFTER_A_RELEASE],
        ['push', { branches: ['main'] }],
    ] as const) {
        if (JSON.stringify(on?.[trigger]) !== JSON.stringify(wanted))
            found.push(`${trigger} is not ${JSON.stringify(wanted)}`);
    }
    if (JSON.stringify(wf.permissions) !== '{"contents":"read"}') {
        found.push('default permissions are not contents: read');
    }
    const jobs = wf.jobs ?? {};
    if (
        JSON.stringify(Object.keys(jobs)) !==
        '["engine","plugin","build","check","package","deploy"]'
    ) {
        found.push(`jobs are ${Object.keys(jobs).join(', ')}`);
    }
    for (const [name, job] of Object.entries(jobs)) found.push(...jobProblems(name, job));
    if (/\bsecrets\b/.test(source)) found.push('names a secret');
    if (/pull_request_target/.test(source)) found.push('names pull_request_target');
    if (JSON.stringify(on?.pull_request) !== JSON.stringify(ON_PULL_REQUEST)) {
        found.push('pull_request is not main only, skipped for the text named here alone');
    }
    return found;
}

/** DEMO-48: where the browser is installed, no Pages artifact is made and no write is held. */
function browserJobProblems(source: string): string[] {
    const found: string[] = [];
    const jobs = (parse(source) as Workflow).jobs ?? {};
    const installing = Object.entries(jobs).filter(([, job]) =>
        (job.steps ?? []).some(step => /playwright\s+install/.test(step.run ?? '')),
    );
    if (installing.map(([name]) => name).join() !== 'check') {
        found.push(`the browser is installed in ${installing.map(([n]) => n).join() || 'no job'}`);
    }
    for (const [name, job] of installing) {
        if (job.permissions !== undefined) found.push(`${name} sets permissions`);
        for (const step of job.steps ?? []) {
            if (/upload-pages-artifact|deploy-pages|configure-pages/.test(step.uses ?? '')) {
                found.push(`${name} uses ${step.uses}`);
            }
        }
    }
    return found;
}

/** DEMO-50: the deploy job uploads no Pages artifact; the one job it needs does (empty when so). */
function pagesArtifactProblems(source: string): string[] {
    const jobs = (parse(source) as Workflow).jobs ?? {};
    const calls = (job: Job | undefined, action: string) =>
        (job?.steps ?? []).some(step => step.uses?.startsWith(`actions/${action}@`));
    const found: string[] = [];
    const deployers = Object.entries(jobs).filter(([, job]) => calls(job, 'deploy-pages'));
    if (deployers.length !== 1) found.push(`${deployers.length} jobs call deploy-pages`);
    const deploy = deployers[0]?.[1];
    if (calls(deploy, 'upload-pages-artifact')) found.push('the deploy job uploads the artifact');
    const needs = [deploy?.needs ?? []].flat();
    const uploaders = Object.entries(jobs).filter(([, job]) => calls(job, 'upload-pages-artifact'));
    if (uploaders.length !== 1) found.push(`${uploaders.length} jobs upload the artifact`);
    if (!needs.includes(uploaders[0]?.[0] ?? '')) found.push('deploy does not need the uploader');
    return found;
}

/** The one step of a job whose action or script names `text`, and where it stands. */
function stepNaming(job: Job | undefined, text: string) {
    const found = (job?.steps ?? [])
        .map((step, at) => ({ ...step, at }))
        .filter(step => `${step.uses} ${step.run}`.includes(text));
    expect(found, text).toHaveLength(1);
    return found[0];
}

describe('the demo page workflow', () => {
    it('DEMO-11: the workflow has none of the faults the rules name', () => {
        expect(problems(text)).toEqual([]);
    });

    it('DEMO-11: every action is pinned by a full commit sha', () => {
        const uses = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map(m => m[1] ?? '');
        expect(uses.length).toBeGreaterThan(0);
        for (const u of uses) expect(u).toMatch(PINNED_ACTION);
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
            'a run after another workflow than Release',
            (t: string) => t.replace('workflows: [Release]', 'workflows: [Release, CI]'),
        ],
        [
            'a run after a rehearsal of the release',
            (t: string) => t.replace(`if: (${NOT_A_REHEARSAL}) && `, 'if: '),
        ],
        [
            'the released tag checked out',
            (t: string) =>
                t.replace(
                    '          persist-credentials: false\n',
                    '          persist-credentials: false\n          ref: ${{ github.event.workflow_run.head_branch }}\n',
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
                    '    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout mabel',
                    '    runs-on: ubuntu-latest\n    permissions:\n      contents: write\n    steps:\n      - name: Checkout mabel',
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
        const steps = wf.jobs?.check?.steps ?? [];
        const check = steps.findIndex(step => step.run?.includes('ui-check-demo-page'));
        const keep = steps.findIndex(step => step.if === 'failure()');
        expect(check).toBeGreaterThanOrEqual(0);
        expect(keep).toBeGreaterThan(check);
        const out = steps[check]?.env?.MABEL_CHECK_OUT;
        expect(out).toBeTruthy();
        expect(steps[keep]?.if).toBe('failure()');
        expect(steps[keep]?.with?.path).toBe(out);
        expect(steps[keep]?.with?.['retention-days']).toBe(14);
    });

    it("DEMO-11: a run from another branch has a concurrency group of its own, and main's deploys wait, never cancel", () => {
        const wf = parse(text) as Workflow;
        /* true on a pull request alone, whose newer push replaces the older one's run */
        expect(wf.concurrency?.['cancel-in-progress']).toBe(
            "${{ github.event_name == 'pull_request' }}",
        );
        const group = String(wf.concurrency?.group);
        /* evaluated as GitHub would: main gets 'pages', any other ref its own */
        expect(group).toContain("github.ref == 'refs/heads/main' && 'pages'");
        expect(group).toContain("format('pages-{0}', github.ref)");
    });

    /* what GitHub would do with an event: the expressions are JavaScript's but for `format` */
    const asGitHub = (expression: string, github: unknown): unknown =>
        runInNewContext(expression.replace(/^\$\{\{|\}\}$/g, ''), {
            github,
            startsWith: (a: string, b: string) => a.startsWith(b),
            format: (f: string, x: unknown) => f.replace('{0}', String(x)),
        });
    const main = { ref: 'refs/heads/main', run_id: 7 };
    const after = (conclusion: string, event: string, head_branch: string) => ({
        ...main,
        event_name: 'workflow_run',
        event: { workflow_run: { conclusion, event, head_branch } },
    });

    it.each([
        ['a release that came out', after('success', 'push', 'v2.6.0'), 'pages', true],
        ['a release that failed', after('failure', 'push', 'v2.6.0'), 'pages-none-7', false],
        ['a release turned down', after('cancelled', 'push', 'v2.6.0'), 'pages-none-7', false],
        ['a rehearsal on main', after('success', 'push', 'main'), 'pages-none-7', false],
        ['a pull request’s', after('success', 'pull_request', 'v9'), 'pages-none-7', false],
        ['a push to main', { ...main, event_name: 'push', event: {} }, 'pages', true],
        /* SITE-54: started when a plugin is out */
        [
            'a run started on main',
            { ...main, event_name: 'workflow_dispatch', event: {} },
            'pages',
            true,
        ],
    ])(
        'SITE-52: %s: whether it publishes, and never in a waiting deploy’s place',
        (_what, github, group, runs) => {
            const wf = parse(text) as Workflow;
            expect(asGitHub(String(wf.concurrency?.group), github)).toBe(group);
            for (const job of ['engine', 'plugin'])
                expect(asGitHub(wf.jobs?.[job]?.if ?? '', github), job).toBe(runs);
            /* a job whose needed one was skipped is skipped, unless its own `if` asks for a status */
            for (const [job, needs] of [
                ['build', ['engine', 'plugin']],
                ['check', 'build'],
                ['package', ['build', 'check']],
                ['deploy', 'package'],
            ] as const) {
                expect(wf.jobs?.[job]?.needs).toEqual(needs);
                expect(wf.jobs?.[job]?.if).not.toMatch(/always|failure|cancelled/);
            }
        },
    );

    it('SITE-54: every job ends by itself, so one that hangs doesn’t hold the next deploy for six hours', () => {
        for (const [name, job] of Object.entries((parse(text) as Workflow).jobs ?? {}))
            expect(job['timeout-minutes'] ?? 360, name).toBeLessThanOrEqual(40);
    });

    it('SITE-54: a run started on a branch has a group of its own and deploys nothing', () => {
        const wf = parse(text) as Workflow;
        const github = {
            ref: 'refs/heads/x',
            run_id: 7,
            event_name: 'workflow_dispatch',
            event: {},
        };
        expect(asGitHub(String(wf.concurrency?.group), github)).toBe('pages-refs/heads/x');
        for (const job of ['package', 'deploy'])
            expect(asGitHub(wf.jobs?.[job]?.if ?? '', github), job).toBe(false);
    });

    it('SITE-52: what main publishes is told which release is out before it is built, and a pull request’s asks nothing', () => {
        const { build } = (parse(text) as Workflow).jobs ?? {};
        const asks = stepNaming(build, 'tools/site/released.mjs');
        const ready = stepNaming(build, 'tools/site/ready.mjs');
        const page = stepNaming(build, 'yarn build:demo');
        expect(asks).toMatchObject({ id: 'released', if: MAIN_ONLY });
        expect(asks).not.toHaveProperty('continue-on-error');
        expect(asks?.at).toBeLessThan(ready?.at ?? -1);
        expect(ready?.at).toBeLessThan(page?.at ?? -1);
        const handed = {
            MABEL_SITE_RELEASE: '${{ steps.released.outputs.version }}',
            MABEL_SITE_SUPPORT: '${{ steps.released.outputs.support }}',
        };
        expect(ready?.env).toMatchObject(handed);
        expect(page?.env).toMatchObject({
            ...handed,
            MABEL_SITE_PUBLISH: "${{ github.ref == 'refs/heads/main' && '1' || '' }}",
        });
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
        const build = names('build').join('\n');
        expect(build.indexOf('tools/demo-plugin/verify-plugin.sh')).toBeLessThan(
            build.indexOf('yarn build:demo'),
        );
        expect(text).toMatch(/MABEL_DEMO_PLUGIN_DIR/);
    });

    it('DEMO-45: only the engine job uses the Actions cache, keyed on every file the engine is made from; only a pull request reads it, and builds on a miss', () => {
        const jobs = (parse(text) as Workflow).jobs ?? {};
        const caching = Object.entries(jobs).flatMap(([name, job]) =>
            (job.steps ?? []).filter(s => s.uses?.startsWith('actions/cache')).map(() => name),
        );
        expect(caching).toEqual(['engine', 'engine']);
        const [restore, build, verify, check, save] = [
            'actions/cache/restore@',
            'ci-build.sh',
            'verify-engine.sh',
            'demo-engine-check.mjs',
            'actions/cache/save@',
        ].map(text => stepNaming(jobs.engine, text));
        /* main, a manual run: told whether it is there, given nothing, and always building */
        expect(restore).toMatchObject({
            id: 'cache',
            with: {
                'lookup-only': "${{ github.event_name != 'pull_request' }}",
                key: "demo-engine-${{ steps.system.outputs.os }}-${{ hashFiles('tools/demo-engine/**') }}",
            },
        });
        /* a near match would be another engine */
        expect(restore?.with).not.toHaveProperty('restore-keys');
        expect(build?.if).toBe(
            "github.event_name != 'pull_request' || steps.cache.outputs.cache-hit != 'true'",
        );
        /* a cached engine is checked as a built one is, and only a checked one is saved */
        expect([verify?.if, check?.if]).toEqual([undefined, undefined]);
        const order = [restore, build, verify, check, save].map(step => step?.at ?? -1);
        expect(order).toEqual([...order].sort((x, y) => x - y));
        expect(save?.with).toEqual({
            path: restore?.with?.path,
            key: '${{ steps.cache.outputs.cache-primary-key }}',
        });
    });

    it('DEMO-45: the build job checks the engine it was handed itself, whatever the engine job said, before the page is built from it', () => {
        const { build } = (parse(text) as Workflow).jobs ?? {};
        const taken = (build?.steps ?? []).findIndex(
            step =>
                step.uses?.startsWith('actions/download-artifact@') && step.with?.name === 'engine',
        );
        const verify = stepNaming(build, 'verify-engine.sh');
        const page = stepNaming(build, 'yarn build:demo');
        expect(taken).toBeGreaterThanOrEqual(0);
        expect(verify?.at).toBeGreaterThan(taken);
        expect(page?.at).toBeGreaterThan(verify?.at ?? Infinity);
        /* always, and its failure is the job's */
        for (const step of [verify, page]) {
            expect(step).not.toHaveProperty('if');
            expect(step).not.toHaveProperty('continue-on-error');
        }
        expect(verify?.run).toBe(
            'tools/demo-engine/verify-engine.sh "$RUNNER_TEMP/engine-out/engine"',
        );
    });

    it('DEMO-45: a changed engine is built twice by a workflow with no cache', () => {
        const engine = fs.readFileSync(
            path.resolve(import.meta.dirname, '../.github/workflows/engine.yml'),
            'utf8',
        );
        expect(engine).toContain("- 'tools/demo-engine/**'");
        expect(engine).toContain('tools/demo-engine/ci-build.sh');
        expect(engine).not.toContain('actions/cache');
    });

    it('DEMO-45: the engine job checks its other files before handing them on', () => {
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

    it('DEMO-48: the job that installs the browser has a read-only token and uploads no Pages artifact, and the job that puts the site together takes only JPEGs from it', () => {
        expect(browserJobProblems(text)).toEqual([]);
        const wf = parse(text) as Workflow;
        expect(wf.jobs?.check).toMatchObject({ needs: 'build' });
        expect(wf.jobs?.package).toMatchObject({ needs: ['build', 'check'] });
        const deploy = (wf.jobs?.package?.steps ?? []).map(step => step.run ?? '').join('\n');
        expect(deploy).toContain('"$magic" = "ffd8ff"');
        expect(deploy).toMatch(/\.jpg\$/);
        const shots = (wf.jobs?.check?.steps ?? []).filter(
            step => step.with?.name === 'demo-shots',
        );
        expect(shots.map(step => step.with?.path)).toEqual(['packages/web/dist-demo/shots/*.jpg']);
    });

    it.each([
        [
            'the browser installed in the build job',
            (t: string) =>
                t.replace(
                    '      - name: Hand the built page on',
                    '      - run: yarn playwright install chromium\n      - name: Hand the built page on',
                ),
        ],
        [
            'the Pages artifact uploaded by the check job',
            (t: string) =>
                t.replace(
                    '      - name: Hand the pictures on',
                    '      - uses: actions/upload-pages-artifact@184611a949513b20f61dfa428290541c8711cfdf\n        with:\n          path: packages/web/dist-demo\n      - name: Hand the pictures on',
                ),
        ],
        [
            'a write permission on the check job',
            (t: string) =>
                t.replace(
                    '  check:\n    needs: build\n',
                    '  check:\n    needs: build\n    permissions:\n      pages: write\n',
                ),
        ],
        [
            'the browser installed in the deploy job',
            (t: string) =>
                t.replace(
                    '      - name: Set up Pages',
                    '      - run: yarn playwright install chromium\n      - name: Set up Pages',
                ),
        ],
    ])('DEMO-48: %s is found', (_name, mutate) => {
        const mutated = mutate(text);
        expect(mutated).not.toBe(text);
        expect(browserJobProblems(mutated).length).toBeGreaterThan(0);
    });

    it('DEMO-50: the job that deploys the page uploads none, and the job it needs uploads the one Pages artifact (a re-run of deploy reuses it)', () => {
        expect(pagesArtifactProblems(text)).toEqual([]);
        const wf = parse(text) as Workflow;
        expect(wf.jobs?.deploy).toMatchObject({ needs: 'package' });
        expect(wf.jobs?.deploy?.permissions).toEqual({ pages: 'write', 'id-token': 'write' });
        expect(wf.jobs?.package?.permissions).toBeUndefined();
    });

    it('DEMO-50: the old shape, the upload inside the deploy job, is found', () => {
        const upload = / {6}- name: Upload the page\n(?: {8,}.*\n)+/.exec(text)?.[0] ?? '';
        expect(upload).toContain('upload-pages-artifact');
        const old = text
            .replace(upload, '')
            .replace(
                '      - name: Deploy to GitHub Pages',
                `${upload}\n      - name: Deploy to GitHub Pages`,
            );
        expect(old).not.toBe(text);
        expect(pagesArtifactProblems(old).length).toBeGreaterThan(0);
    });

    it('DEMO-49: a pull request builds and checks the page and deploys nothing, with a read-only token and no secret', () => {
        expect(problems(text)).toEqual([]);
        const wf = parse(text) as Workflow;
        expect(wf.on).toMatchObject({ pull_request: ON_PULL_REQUEST });
        expect(text).not.toMatch(/pull_request_target/);
        for (const name of ['engine', 'plugin', 'build', 'check']) {
            expect(wf.jobs?.[name]?.if).toContain("github.event_name == 'pull_request'");
            expect(wf.jobs?.[name]?.permissions).toBeUndefined();
        }
        /* the deploy job is the one write, and a pull request's ref is never main's */
        expect(wf.jobs?.deploy?.if).toBe(MAIN_ONLY);
        expect(wf.jobs?.deploy?.if).not.toContain('pull_request');
        expect(wf.permissions).toEqual({ contents: 'read' });
    });

    it('DEMO-49: a pull request that names pull_request_target, a write permission or a deploy on a pull request is found', () => {
        const mutated = text.replace('  pull_request:\n', '  pull_request_target:\n');
        expect(mutated).not.toBe(text);
        expect(problems(mutated).length).toBeGreaterThan(0);
        const deploys = text.replace(
            "if: github.ref == 'refs/heads/main'\n    runs-on: ubuntu-latest\n    permissions:",
            "if: github.ref == 'refs/heads/main' || github.event_name == 'pull_request'\n    runs-on: ubuntu-latest\n    permissions:",
        );
        expect(deploys).not.toBe(text);
        expect(problems(deploys).length).toBeGreaterThan(0);
    });

    it('DEMO-49: the text a pull request may change without the run is gone before the page is built and checked, so a page that reads it fails', () => {
        const wf = parse(text) as Workflow;
        const gone = `rm -rf ${TEXT.map(name => name.replace('/**', '')).join(' ')}`;
        for (const job of ['build', 'check']) {
            const runs = (wf.jobs?.[job]?.steps ?? []).map(step => step.run ?? '');
            expect(runs.indexOf(gone), job).toBe(1);
            /* only the checkout is before it */
            expect(wf.jobs?.[job]?.steps?.[0]?.uses).toMatch(/^actions\/checkout@/);
        }
    });

    it('DEMO-49: only a pull request watches the reels once: main watches them on the phone too before it deploys', () => {
        const wf = parse(text) as Workflow;
        const check = wf.jobs?.check?.steps?.find(s => s.run?.includes('ui-check-demo-page'));
        expect(check?.env?.MABEL_CHECK_REELS_ONCE).toBe(
            "${{ github.event_name == 'pull_request' && '1' || '' }}",
        );
        const tool = fs.readFileSync(
            path.resolve(import.meta.dirname, '../tools/ui-check-demo-page.mjs'),
            'utf8',
        );
        expect(tool).toContain('mapDrawn(wide, { reels: true })');
        expect(tool).toContain('mapDrawn(phone, { reels: !reelsOnce })');
    });

    it('DEMO-49: a wider list of text is found', () => {
        const wider = text.replace("['docs/**', ", "['docs/**', '**/*.md', ");
        expect(wider).not.toBe(text);
        expect(problems(wider).length).toBeGreaterThan(0);
    });

    it('DEMO-23: pull-request CI builds no engine, which the spec says (the page check of the live line is held in pages.yml only)', () => {
        const ci = fs.readFileSync(
            path.resolve(import.meta.dirname, '../.github/workflows/ci.yml'),
            'utf8',
        );
        expect(ci).not.toMatch(/MABEL_ENGINE_DIR|MABEL_DEMO_PLUGIN_DIR/);
        const spec = fs.readFileSync(
            path.resolve(import.meta.dirname, '../docs/specs/demo-page.md'),
            'utf8',
        );
        expect(spec).toContain('pull-request CI builds neither, so it is not held there');
    });
});
