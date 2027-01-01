import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/*
 * The release workflow's shape (docs/specs/updates.md, UPDATES-03, 06, 28): where the release key
 * can be seen, what the release carries, and what a rehearsal (a run with no tag) runs and skips.
 * GitHub signs and publishes only on a tag, so this reads the file, evaluates its `if:`s for each
 * kind of run, and runs its tag check and vouch scripts here.
 */

const TEXT = fs.readFileSync(
    path.join(import.meta.dirname, '..', '.github/workflows/release.yml'),
    'utf8',
);

interface Step {
    name?: string;
    uses?: string;
    run?: string;
    if?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
}
interface Job {
    if?: string;
    environment?: unknown;
    permissions?: unknown;
    needs?: string[] | string;
    steps: Step[];
}
interface Workflow {
    on: Record<string, { tags?: string[]; branches?: string[]; paths?: string[] } | null>;
    permissions: unknown;
    env: Record<string, string>;
    jobs: Record<string, Job>;
}
const WORKFLOW = parse(TEXT) as Workflow;
const ROOT = path.join(import.meta.dirname, '..');

/** A job's lines, from `  <name>:` to the next job. */
function job(name: string): string {
    const start = TEXT.indexOf(`\n  ${name}:\n`);
    if (start < 0) throw new Error(`no job ${name}`);
    const rest = TEXT.slice(start + 1);
    const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
    return next < 0 ? rest : rest.slice(0, next + 1);
}

/** A job's steps, each from its `- ` to the next. */
const steps = (jobText: string): string[] =>
    jobText
        .split(/\n {6}- /)
        .slice(1)
        .map(s => `- ${s}`);

/** The packages a tools script imports, following its relative imports (not `node:`). */
function packagesImported(file: string, seen = new Set<string>()): string[] {
    if (seen.has(file)) return [];
    seen.add(file);
    const text = fs.readFileSync(file, 'utf8');
    const specifiers = [
        ...text.matchAll(
            /^\s*import\s[^;]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/gm,
        ),
    ].map(m => m[1] ?? m[2] ?? m[3] ?? '');
    return specifiers.flatMap(spec =>
        spec.startsWith('node:')
            ? []
            : spec.startsWith('.')
              ? packagesImported(path.resolve(path.dirname(file), spec), seen)
              : [`${spec} (${path.basename(file)})`],
    );
}

describe('release.yml', () => {
    it('UPDATES-03: a job that installs no packages runs only scripts that import none', () => {
        const jobs = Object.keys(WORKFLOW.jobs);
        const bare = jobs.filter(name => !job(name).includes('yarn install'));
        expect(bare).toEqual(expect.arrayContaining(['installer', 'sign']));
        for (const name of bare)
            for (const [, script] of job(name).matchAll(/run: node (tools\/[\w-]+\.mjs)/g))
                expect(
                    packagesImported(path.join(import.meta.dirname, '..', script ?? '')),
                    `${name}: ${script}`,
                ).toEqual([]);
    });
    it('UPDATES-03: installs every browser yarn verify’s ui:demo launches, before it runs', () => {
        const demo = fs.readFileSync(
            path.join(import.meta.dirname, '..', 'tools/ui-check-demo.mjs'),
            'utf8',
        );
        const engines = [...demo.matchAll(/\blaunch\((chromium|firefox|webkit)\)/g)].map(m => m[1]);
        expect(engines).toEqual(expect.arrayContaining(['chromium', 'webkit']));
        const build = steps(job('build'));
        const verify = build.findIndex(s => s.trim() === '- run: yarn verify');
        const install = build.findIndex(s => /^- run: yarn playwright install/.test(s));
        expect(install, 'a browser install step').toBeGreaterThanOrEqual(0);
        expect(install).toBeLessThan(verify);
        for (const engine of engines)
            expect(build[install], engine).toMatch(new RegExp(`\\b${engine}\\b`));
    });
    it('UPDATES-03: runs on a v* tag, reads the tag object for its notes, and refuses a tag that isn’t vX.Y.Z', () => {
        expect(TEXT).toMatch(/^on:\n {2}push:\n {4}tags: \['v\*'\]\n/m);
        const build = job('build');
        expect(build).toMatch(/fetch-depth: 0/);
        expect(build).toContain(
            'git fetch --force origin "refs/tags/$GITHUB_REF_NAME:refs/tags/$GITHUB_REF_NAME"',
        );
        expect(build).toContain("grep -Eqx 'v[0-9]+\\.[0-9]+\\.[0-9]+'");
        expect(build).toContain('node tools/release-manifest.mjs build --tag "$GITHUB_REF_NAME"');
        expect(build.indexOf('yarn verify')).toBeLessThan(build.indexOf('yarn package:windows'));
        /* a hash the build job prints is its dependencies' word, not one to approve on */
        expect(build).not.toContain('GITHUB_STEP_SUMMARY');
    });

    it('UPDATES-03: the hashes to compare before approving come from a job apart from the build, which the sign job waits for', () => {
        const vouch = job('vouch');
        expect(vouch).toMatch(/^ {4}needs: build$/m);
        expect(job('sign')).toMatch(/^ {4}needs: vouch$/m);
        /* nothing of the build's checked out, installed or run */
        expect(vouch).not.toMatch(/\b(yarn|npm|npx|corepack|setup-node|node|checkout)\b/);
        expect([...vouch.matchAll(/uses: ([\w-]+\/[\w-]+)@/g)].map(m => m[1])).toEqual([
            'actions/download-artifact',
        ]);
        for (const field of ['name', 'size', 'sha256'])
            expect(vouch).toContain(`test "$(jq -r .zip.${field} update-manifest.json)" = `);
        /* the Linux entry names the tarball, by the same three checks (LINUXINSTALL-20) */
        for (const field of ['name', 'size', 'sha256'])
            expect(vouch).toContain(`test "$(jq -r .tarball.${field} linux-manifest.json)" = `);
        expect(vouch).toContain(
            'sha256sum "$zip" "$tar" update-manifest.json linux-manifest.json >> "$GITHUB_STEP_SUMMARY"',
        );
        expect(vouch.indexOf('test "$(jq')).toBeLessThan(vouch.indexOf('GITHUB_STEP_SUMMARY'));
    });

    it('UPDATES-03: only the sign job, in the release environment, sees the key, in one step that runs the signer', () => {
        expect(TEXT.match(/secrets\.MABEL_RELEASE_KEY/g)).toHaveLength(1);
        const sign = job('sign');
        expect(sign).toMatch(/^ {4}environment: release$/m);
        expect(sign).toContain('git merge-base --is-ancestor "$GITHUB_SHA" origin/main');
        const withKey = steps(sign).filter(s => s.includes('MABEL_RELEASE_KEY'));
        expect(withKey).toHaveLength(1);
        expect(withKey[0]).not.toMatch(/uses:/);
        expect(withKey[0]).toMatch(
            /\n {8}run: node tools\/release-manifest\.mjs sign "\$RUNNER_TEMP\/release" --tag "\$GITHUB_REF_NAME"$/,
        );
        /* nothing installed, nothing but first-party actions */
        expect(sign).not.toMatch(/\b(yarn|npm|npx|corepack|setup-node)\b/);
        const actions = [...sign.matchAll(/uses: ([\w-]+\/[\w-]+)@/g)].map(m => m[1]);
        expect(new Set(actions)).toEqual(
            new Set(['actions/checkout', 'actions/download-artifact', 'actions/upload-artifact']),
        );
        /* the build job's files are data, outside the checkout */
        expect(sign).toMatch(/path: \$\{\{ runner\.temp \}\}\/release/);
        /* the step order: the main check before the key */
        expect(sign.indexOf('merge-base')).toBeLessThan(sign.indexOf('MABEL_RELEASE_KEY'));
    });

    it('LINUXINSTALL-20: the build hands the Linux entry on, the signed files carry its signature, and no key, secret or permission is added', () => {
        expect(job('build')).toContain('release/linux-manifest.json');
        expect(job('sign')).toContain('/release/linux-manifest.json.sig');
        /* signed by the one signing step, which is the same command as before */
        expect(job('sign').match(/release-manifest\.mjs sign/g)).toHaveLength(1);
        expect(TEXT.match(/secrets\./g)).toHaveLength(1);
        expect(TEXT.match(/^ {4}permissions:/gm)).toHaveLength(1);
    });

    it('UPDATES-06: the release carries the zip, the manifest, the statement, their signatures and the tarball', () => {
        const publish = job('publish');
        /* and the installer, from the zip (INSTALLER-11) */
        expect(publish).toMatch(/needs: \[page, build, installer, sign\]/);
        for (const file of [
            '"mabel-$v.tar.gz"',
            '"mabel-$v.tar.gz.sha256"',
            '"Mabel-$v-windows.zip"',
            '"Mabel-$v-windows.zip.sha256"',
            'update-manifest.json',
            'update-manifest.json.sig',
            'linux-manifest.json',
            'linux-manifest.json.sig',
            'release-key.json',
            'release-key.json.sig',
        ])
            expect(publish).toContain(file);
        expect(publish).toContain('test -f "release/$f" || { echo "missing release/$f"; exit 1; }');
        expect(publish).toContain('gh release create "$GITHUB_REF_NAME" release/*');
        /* the README, the site and the updater ask for the latest release: said, not left to GitHub */
        expect(publish).toMatch(/gh release create .* --latest$/m);
    });
});

/* ---- UPDATES-28: the rehearsal, a run of the same jobs with no tag ---- */

/** What the expressions see: an event and its ref. */
interface Run {
    event: string;
    ref: string;
}
const TAG_PUSH: Run = { event: 'push', ref: 'refs/tags/v2.4.0' };
const REHEARSALS: Run[] = [
    { event: 'push', ref: 'refs/heads/main' },
    { event: 'pull_request', ref: 'refs/pull/78/merge' },
    { event: 'workflow_dispatch', ref: 'refs/heads/main' },
    /* run by hand from the tag: still not a pushed tag */
    { event: 'workflow_dispatch', ref: 'refs/tags/v2.4.0' },
];

type Value = string | number | boolean | null;
const truthy = (v: Value) => v !== false && v !== 0 && v !== '' && v !== null;

/** Evaluates the subset of GitHub's expression language this workflow uses: literals, `github.*`
 * and `env.*`, `!`, `==`, `!=`, `&&`, `||`, brackets and `startsWith`. Anything else throws. */
function evaluate(source: string, run: Run, env: Record<string, string> = {}): Value {
    const tokens =
        source.match(/'(?:[^']|'')*'|\d+|&&|\|\||==|!=|!|\(|\)|,|[A-Za-z_][\w.]*|\S/g) ?? [];
    let at = 0;
    const take = () => tokens[at++] ?? '';
    const lookup = (name: string): Value => {
        const context: Record<string, Value> = {
            'github.event_name': run.event,
            'github.ref': run.ref,
            'github.ref_name': run.ref.replace(/^refs\/(heads|tags)\//, ''),
            'github.ref_type': run.ref.startsWith('refs/tags/') ? 'tag' : 'branch',
        };
        if (name.startsWith('env.')) return env[name.slice(4)] ?? '';
        if (name in context) return context[name] ?? null;
        throw new Error(`unknown name ${name} in ${source}`);
    };
    /* GitHub coerces mixed types to numbers; nothing here compares them, so refuse to guess */
    const equal = (a: Value, b: Value) => {
        if (typeof a !== typeof b) throw new Error(`mixed-type comparison in ${source}`);
        return typeof a === 'string' && typeof b === 'string'
            ? a.toLowerCase() === b.toLowerCase()
            : a === b;
    };
    function primary(): Value {
        const t = take();
        if (t === '!') return !truthy(primary());
        if (t === '(') {
            const v = or();
            if (take() !== ')') throw new Error(`no ) in ${source}`);
            return v;
        }
        if (t.startsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
        if (/^\d+$/.test(t)) return Number(t);
        if (t === 'true' || t === 'false') return t === 'true';
        if (t === 'startsWith') {
            if (take() !== '(') throw new Error(`startsWith without ( in ${source}`);
            const a = or();
            if (take() !== ',') throw new Error(`startsWith without , in ${source}`);
            const b = or();
            if (take() !== ')') throw new Error(`startsWith without ) in ${source}`);
            return String(a).toLowerCase().startsWith(String(b).toLowerCase());
        }
        if (/^[A-Za-z_]/.test(t) && tokens[at] !== '(') return lookup(t);
        throw new Error(`can't read ${t} in ${source}`);
    }
    function comparison(): Value {
        const left = primary();
        const op = tokens[at];
        if (op !== '==' && op !== '!=') return left;
        take();
        const right = primary();
        return op === '==' ? equal(left, right) : !equal(left, right);
    }
    function and(): Value {
        let v = comparison();
        while (tokens[at] === '&&') {
            take();
            const right = comparison();
            v = truthy(v) ? right : v;
        }
        return v;
    }
    function or(): Value {
        let v = and();
        while (tokens[at] === '||') {
            take();
            const right = and();
            v = truthy(v) ? v : right;
        }
        return v;
    }
    const value = or();
    if (at !== tokens.length)
        throw new Error(`left over in ${source}: ${tokens.slice(at).join(' ')}`);
    return value;
}

/** A `${{ … }}` value as the run would see it; a plain value as it is. */
function resolve(value: unknown, run: Run, env: Record<string, string> = {}): Value {
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value !== 'string') throw new Error(`not a value: ${String(value)}`);
    const whole = /^\$\{\{(.*)\}\}$/s.exec(value.trim());
    return whole ? evaluate(whole[1] ?? '', run, env) : value;
}

/** The workflow's env as the run sees it: an expression's result as a string. */
const envFor = (run: Run): Record<string, string> =>
    Object.fromEntries(Object.entries(WORKFLOW.env).map(([k, v]) => [k, String(resolve(v, run))]));

/** An `if:`: an expression, with or without its `${{ }}`. */
const holds = (condition: string, run: Run, env: Record<string, string> = {}) =>
    truthy(evaluate(condition.trim().replace(/^\$\{\{(.*)\}\}$/s, '$1'), run, env));

/** Whether a job runs: its `if:`, with GitHub's implied success() (every job here needs the last). */
const jobRuns = (job: Job, run: Run) => job.if === undefined || holds(job.if, run);

/** The steps that run, by their `run:` or `uses:`. */
const stepsRun = (job: Job, run: Run) =>
    job.steps.filter(s => s.if === undefined || holds(s.if, run, envFor(run)));

/** Every artifact a job uploads or downloads, by name as the run sees it. */
const artifacts = (job: Job, run: Run, action: 'upload' | 'download') =>
    stepsRun(job, run)
        .filter(s => s.uses?.startsWith(`actions/${action}-artifact@`))
        .map(s => ({
            name: resolve(s.with?.['name'], run, envFor(run)),
            days:
                s.with?.['retention-days'] === undefined
                    ? undefined
                    : resolve(s.with['retention-days'], run, envFor(run)),
        }));

/** Runs a step's script as GitHub's bash does, in `cwd`, with `env`. */
function bash(script: string, cwd: string, env: Record<string, string>) {
    return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
        cwd,
        env: { PATH: process.env['PATH'] ?? '', ...env },
        encoding: 'utf8',
    });
}

const step = (job: string, name: string): Step => {
    const found = WORKFLOW.jobs[job]?.steps.find(s => s.name === name);
    if (!found) throw new Error(`no step "${name}" in ${job}`);
    return found;
};

describe('release.yml rehearsals (UPDATES-28)', () => {
    it('UPDATES-28: a tag releases; a pull request, a push to main or a manual run changing the release tooling rehearses', () => {
        expect(Object.keys(WORKFLOW.on).sort()).toEqual([
            'pull_request',
            'push',
            'workflow_dispatch',
        ]);
        expect(WORKFLOW.on['push']?.tags).toEqual(['v*']);
        expect(WORKFLOW.on['push']?.branches).toEqual(['main']);
        expect(WORKFLOW.on['pull_request']?.branches).toEqual(['main']);
        const paths = WORKFLOW.on['push']?.paths ?? [];
        expect(WORKFLOW.on['pull_request']?.paths).toEqual(paths);
        /* the release tooling, as the spec names it */
        expect(paths).toEqual([
            '.github/workflows/release.yml',
            'tools/package-*.mjs',
            'tools/release-manifest.mjs',
            'tools/gated-tests.mjs',
            'tools/release-draft.mjs',
            'tools/release-notes.mjs',
            'tools/release-page.mjs',
            'tools/release-private.mjs',
            'tools/secret-patterns.ere',
            'release-notes/**',
            'tools/remove-after-exit.mjs',
            'tools/reproducible-tar.mjs',
            'tools/update-signing.mjs',
            'tools/windows-exe.mjs',
            'deploy/windows/**',
            'deploy/update-keys/**',
            'plugins.lock.json',
        ]);
        const covered = (file: string) => paths.some(glob => path.matchesGlob(file, glob));
        expect(covered('deploy/windows/node.json'), 'the Node pin').toBe(true);
        /* every script a job runs, and every file of ours it imports, is in the filter */
        const scripts = [
            ...TEXT.matchAll(/node (tools\/[\w-]+\.mjs)/g),
            ...[...TEXT.matchAll(/yarn ([\w:-]+)$/gm)].flatMap(([, name]) => {
                const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
                const command: string = pkg.scripts[name ?? ''] ?? '';
                return name === 'package:windows'
                    ? [...command.matchAll(/node (tools\/[\w-]+\.mjs)/g)]
                    : [];
            }),
        ].map(m => m[1] ?? '');
        expect(scripts).toEqual(
            expect.arrayContaining([
                'tools/package-release.mjs',
                'tools/package-windows-tester.mjs',
                'tools/package-windows-installer.mjs',
                'tools/release-manifest.mjs',
            ]),
        );
        const files = new Set(scripts.flatMap(s => localFilesImported(path.join(ROOT, s))));
        expect([...files].filter(f => !covered(f))).toEqual([]);
    });

    it('UPDATES-28: the sign and publish jobs, and the release environment, run only on a pushed v* tag', () => {
        const jobs = WORKFLOW.jobs;
        expect(Object.keys(jobs)).toEqual([
            'page',
            'build',
            'installer',
            'vouch',
            'sign',
            'publish',
        ]);
        /* the jobs that can reach the key or write: the environment, a secret, a write token */
        const guarded = Object.entries(jobs)
            .filter(
                ([, job]) =>
                    job.environment !== undefined ||
                    job.permissions !== undefined ||
                    /\bsecrets\b/.test(JSON.stringify(job)),
            )
            .map(([name]) => name);
        expect(guarded).toEqual(['sign', 'publish']);
        for (const name of guarded) {
            const job = jobs[name];
            if (!job) throw new Error(name);
            expect(jobRuns(job, TAG_PUSH), `${name} on a tag`).toBe(true);
            for (const run of REHEARSALS)
                expect(jobRuns(job, run), `${name} on ${run.event} ${run.ref}`).toBe(false);
        }
        /* nothing else in the workflow names the environment, and no job takes new permissions */
        expect(TEXT.match(/environment:/g)).toHaveLength(1);
        expect(WORKFLOW.permissions).toEqual({ contents: 'read' });
        expect(jobs['publish']?.permissions).toEqual({ contents: 'write' });
        expect(TEXT).not.toMatch(/pull_request_target|workflow_run|id-token/);
        /* the rehearsal runs the build, the installer and the vouch on every event */
        for (const run of [TAG_PUSH, ...REHEARSALS])
            for (const name of ['page', 'build', 'installer', 'vouch'])
                expect(jobRuns(jobs[name] ?? { steps: [] }, run), `${name} on ${run.event}`).toBe(
                    true,
                );
        /* the mode comes from the event, never from a job's outputs a dependency could set, nor,
         * in the build job, from env, which a dependency could set for later steps (GITHUB_ENV) */
        expect(TEXT).not.toMatch(/needs\.[\w-]+\.outputs/);
        expect(JSON.stringify(jobs['build'])).not.toMatch(/\benv\.RELEASE\b|\$\{?RELEASE\b/);
        /* and no step or job that could fail lets the run go on */
        for (const name of Object.keys(jobs)) {
            const job = jobs[name];
            if (!job) throw new Error(name);
            expect(job, name).not.toHaveProperty('continue-on-error');
            for (const s of job.steps)
                expect(s, `${name}: ${s.name ?? s.run ?? s.uses}`).not.toHaveProperty(
                    'continue-on-error',
                );
        }
        expect(envFor(TAG_PUSH)['RELEASE']).toBe('true');
        for (const run of REHEARSALS) expect(envFor(run)['RELEASE'], run.event).toBe('false');
    });

    it('UPDATES-28: a tag runs every tag check; a rehearsal skips only those, with the version and fixed notes for the tag', () => {
        const build = WORKFLOW.jobs['build'];
        if (!build) throw new Error('no build job');
        const tagOnly = [
            step('build', 'Fetch the tag itself'),
            step('build', 'Check the tag is vX.Y.Z and matches the version'),
            step('build', "The manifest, with the tag's notes"),
        ];
        const standIn = step('build', "The manifest, with a rehearsal's stand-in notes");
        /* the page job: the same checkout, the notes' page or a stand-in's, uploaded on a tag alone */
        const page = WORKFLOW.jobs['page'];
        if (!page) throw new Error('no page job');
        const standInPage = step('page', 'The page, for a rehearsal');
        expect(standInPage.run).toBe('node tools/release-page.mjs page --rehearsal --out page');
        expect(page.steps.filter(s => !stepsRun(page, TAG_PUSH).includes(s))).toEqual([
            standInPage,
        ]);
        for (const run of REHEARSALS)
            expect(page.steps.filter(s => !stepsRun(page, run).includes(s))).toEqual([
                step('page', "The page, from the release's notes"),
                page.steps.find(s => s.with?.['name'] === 'page'),
            ]);
        expect(tagOnly[2]?.run).toBe(
            'node tools/release-manifest.mjs build --tag "$GITHUB_REF_NAME"',
        );
        expect(standIn.run).toBe('node tools/release-manifest.mjs build --rehearsal');
        const tagSteps = stepsRun(build, TAG_PUSH);
        for (const s of tagOnly) expect(tagSteps).toContain(s);
        expect(tagSteps).not.toContain(standIn);
        for (const run of REHEARSALS) {
            const ran = stepsRun(build, run);
            /* every other step is shared, so the rehearsal can't drift from the release */
            expect(build.steps.filter(s => !ran.includes(s))).toEqual(tagOnly);
            expect(ran).toContain(standIn);
        }
        /* the installer and vouch jobs run the same steps either way, but for the installer's
         * upload: a rehearsal's installer is built, never offered */
        const installer = WORKFLOW.jobs['installer'];
        const vouch = WORKFLOW.jobs['vouch'];
        if (!installer || !vouch) throw new Error('no installer or vouch job');
        expect(stepsRun(installer, TAG_PUSH)).toEqual(installer.steps);
        expect(stepsRun(vouch, TAG_PUSH)).toEqual(vouch.steps);
        for (const run of REHEARSALS) {
            expect(
                installer.steps
                    .filter(s => !stepsRun(installer, run).includes(s))
                    .map(s => s.uses?.split('@')[0]),
            ).toEqual(['actions/upload-artifact']);
            expect(stepsRun(vouch, run)).toEqual(vouch.steps);
        }
    });

    it('UPDATES-28: a rehearsal uploads only the build’s files, named as such and kept a day; a release’s are the ones the sign and publish jobs read', () => {
        const jobs = WORKFLOW.jobs;
        const all = (run: Run, action: 'upload' | 'download') =>
            ['page', 'build', 'installer', 'vouch'].flatMap(n =>
                artifacts(jobs[n] ?? { steps: [] }, run, action),
            );
        expect(all(TAG_PUSH, 'upload')).toEqual([
            /* the page apart from the release's files, which publish uploads whole (RELPAGE-12) */
            { name: 'page', days: undefined },
            { name: 'release', days: 0 },
            { name: 'installer', days: undefined },
        ]);
        expect(all(TAG_PUSH, 'download').map(a => a.name)).toEqual(['release', 'release']);
        const read = ['sign', 'publish']
            .flatMap(n => artifacts(jobs[n] ?? { steps: [] }, TAG_PUSH, 'download'))
            .map(a => a.name);
        expect(read).toEqual(expect.arrayContaining(['release', 'installer', 'page']));
        for (const run of REHEARSALS) {
            expect(all(run, 'upload')).toEqual([{ name: 'rehearsal-not-a-release', days: 1 }]);
            expect(all(run, 'download').map(a => a.name)).toEqual([
                'rehearsal-not-a-release',
                'rehearsal-not-a-release',
            ]);
        }
    });
});

describe('release.yml’s scripts, run (UPDATES-03, 28)', () => {
    let tmp = '';
    beforeEach(() => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'relreh-'));
    });
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it('UPDATES-03: the tag check passes vX.Y.Z of the package’s version and refuses any other tag', () => {
        const script = step('build', 'Check the tag is vX.Y.Z and matches the version').run ?? '';
        fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ version: '2.4.0' }));
        const status = (tag: string) => bash(script, tmp, { GITHUB_REF_NAME: tag }).status;
        expect(status('v2.4.0')).toBe(0);
        for (const tag of ['v2.4.1', 'v2.4', 'v2.4.0-rc1', '2.4.0', 'main'])
            expect(status(tag), tag).not.toBe(0);
    });

    it('UPDATES-03, 28: the vouch names the zip by the tag on a release and by the manifest on a rehearsal, and fails on a zip the manifest doesn’t name', () => {
        const script = WORKFLOW.jobs['vouch']?.steps.find(s => s.run)?.run ?? '';
        const zip = Buffer.from('a zip');
        const manifest = (version: string, size = zip.length) =>
            JSON.stringify({
                version,
                zip: {
                    name: `Mabel-${version}-windows.zip`,
                    size,
                    sha256: crypto.createHash('sha256').update(zip).digest('hex'),
                },
            });
        fs.writeFileSync(path.join(tmp, 'Mabel-2.4.0-windows.zip'), zip);
        const tar = Buffer.from('a tarball');
        fs.writeFileSync(path.join(tmp, 'mabel-2.4.0.tar.gz'), tar);
        const linux = (
            size = tar.length,
            sha = crypto.createHash('sha256').update(tar).digest('hex'),
        ) => JSON.stringify({ tarball: { name: 'mabel-2.4.0.tar.gz', size, sha256: sha } });
        fs.writeFileSync(path.join(tmp, 'linux-manifest.json'), linux());
        const summary = path.join(tmp, 'summary.md');
        const vouch = (release: string, ref: string) => {
            fs.writeFileSync(summary, '');
            const r = bash(script, tmp, {
                RELEASE: release,
                GITHUB_REF_NAME: ref,
                GITHUB_STEP_SUMMARY: summary,
            });
            return { status: r.status, summary: fs.readFileSync(summary, 'utf8') };
        };
        fs.writeFileSync(path.join(tmp, 'update-manifest.json'), manifest('2.4.0'));
        const release = vouch('true', 'v2.4.0');
        expect(release.status).toBe(0);
        expect(release.summary).toContain('Mabel-2.4.0-windows.zip');
        expect(release.summary).not.toContain('Rehearsal');
        /* a release whose tag isn't the manifest's version fails */
        expect(vouch('true', 'v2.4.1').status).not.toBe(0);
        const rehearsal = vouch('false', 'main');
        expect(rehearsal.status).toBe(0);
        expect(rehearsal.summary).toMatch(/^Rehearsal: not a release\n/);
        fs.writeFileSync(path.join(tmp, 'update-manifest.json'), manifest('2.4.0', zip.length + 1));
        expect(vouch('false', 'main').status).not.toBe(0);
        expect(vouch('true', 'v2.4.0').status).not.toBe(0);
        /* and on a tarball the Linux entry doesn't name (LINUXINSTALL-20) */
        fs.writeFileSync(path.join(tmp, 'update-manifest.json'), manifest('2.4.0'));
        expect(vouch('true', 'v2.4.0').status).toBe(0);
        fs.writeFileSync(path.join(tmp, 'linux-manifest.json'), linux(tar.length + 1));
        expect(vouch('true', 'v2.4.0').status).not.toBe(0);
        fs.writeFileSync(path.join(tmp, 'linux-manifest.json'), linux(tar.length, 'a'.repeat(64)));
        expect(vouch('true', 'v2.4.0').status).not.toBe(0);
        fs.writeFileSync(
            path.join(tmp, 'linux-manifest.json'),
            linux().replace('mabel-2.4.0.tar.gz', 'mabel-2.4.1.tar.gz'),
        );
        expect(vouch('true', 'v2.4.0').status).not.toBe(0);
    });
});

/** The repo's own files a tools script imports, following its relative imports, itself included. */
function localFilesImported(file: string, seen = new Set<string>()): string[] {
    if (seen.has(file)) return [];
    seen.add(file);
    const text = fs.readFileSync(file, 'utf8');
    const relative = [
        ...text.matchAll(
            /^\s*(?:import|export)\s[^;]*?from\s+'(\.[^']+)'|^\s*import\s+'(\.[^']+)'|import\(\s*'(\.[^']+)'\s*\)/gm,
        ),
    ].map(m => m[1] ?? m[2] ?? m[3] ?? '');
    return [
        path.relative(ROOT, file),
        ...relative.flatMap(spec =>
            localFilesImported(path.resolve(path.dirname(file), spec), seen),
        ),
    ];
}
