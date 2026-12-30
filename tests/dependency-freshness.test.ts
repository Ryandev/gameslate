import { execFile, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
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
/* every temp folder a test makes, removed when the file is done */
const made: string[] = [];
const tmp = (prefix: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    made.push(dir);
    return dir;
};
afterAll(() => {
    for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});
const NOW = Date.parse('2026-12-23T00:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * DAY_MS).toISOString();

/* what the registry says about a package: `time` as given, its versions are the dates' keys that are
   x.y.z or prereleases, and `latest` is the highest plain x.y.z unless said otherwise */
const STABLE = /^\d+\.\d+\.\d+$/;
const byVersion = (a: string, b: string) =>
    a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
const data = (
    time: Record<string, string>,
    extra: { latest?: string; versions?: string[] } = {},
) => {
    const versions = extra.versions ?? Object.keys(time).filter(k => /^\d/.test(k));
    return {
        time,
        versions,
        latest:
            extra.latest ??
            versions
                .filter(v => STABLE.test(v))
                .sort(byVersion)
                .at(-1) ??
            '',
    };
};

const check = (
    time: Record<string, string> | undefined,
    current = '1.0.0',
    extra: { latest?: string; versions?: string[] } = {},
) =>
    findStale({
        workspaces: [{ name: 'ws', dependencies: [{ name: 'pkg', current }] }],
        registry: { pkg: time && data(time, extra) },
        now: NOW,
    });

describe('the install age gate', () => {
    const files = ['.yarnrc.yml', 'packages/sdk/template/yarnrc.yml'];
    const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
    const config = (file: string) =>
        z
            .object({
                npmMinimalAgeGate: z.number(),
                npmPreapprovedPackages: z.array(z.string()),
                nodeLinker: z.string().optional(),
            })
            .parse(parseYaml(read(file)));
    /* an exact name@version: a bare name or a pattern would let every later version in too */
    const EXACT = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*@\d+\.\d+\.\d+$/;

    it.each(files)('FRESH-02: %s holds back versions under a week old', file => {
        expect(config(file).npmMinimalAgeGate).toBe(10080);
        expect(GATE_DAYS * 24 * 60).toBe(10080);
    });

    it('FRESH-02: the core exempts only exact name@version entries, the plugin template only the sdk', () => {
        for (const entry of config('.yarnrc.yml').npmPreapprovedPackages)
            expect(entry, `${entry} in .yarnrc.yml`).toMatch(EXACT);
        /* the maintainer's yes of 2026-12-23: a new plugin must install the sdk it was just made for */
        expect(config('packages/sdk/template/yarnrc.yml').npmPreapprovedPackages).toEqual([
            '@mabelguide/sdk',
        ]);
        /* a plugin repo links its packages as it did before the gate: Plug'n'Play stays its default */
        expect(config('packages/sdk/template/yarnrc.yml').nodeLinker).toBeUndefined();
    });

    it('FRESH-02: the comments say the gate acts when a version is chosen, not on a lockfile', () => {
        for (const file of files) expect(read(file)).toMatch(/when yarn chooses a version/);
    });

    /* real yarn against a registry of our own: fresh-pkg 1.0.0 is a month old, 1.1.0 an hour */
    describe('with yarn itself', { timeout: 60_000 }, () => {
        const exec = promisify(execFile);
        let server: http.Server;
        let url = '';
        const tarballs = new Map<string, Buffer>();

        beforeAll(async () => {
            const dir = tmp('fresh-registry-');
            const ages = { '1.0.0': 30 * DAY_MS, '1.1.0': 3_600_000 };
            for (const version of Object.keys(ages)) {
                fs.mkdirSync(path.join(dir, version, 'package'), { recursive: true });
                fs.writeFileSync(
                    path.join(dir, version, 'package', 'package.json'),
                    JSON.stringify({ name: 'fresh-pkg', version }),
                );
                const tgz = path.join(dir, `${version}.tgz`);
                const made = spawnSync('tar', [
                    'czf',
                    tgz,
                    '-C',
                    path.join(dir, version),
                    'package',
                ]);
                if (made.status !== 0)
                    throw new Error(`tar failed for ${version}: ${made.stderr.toString()}`);
                tarballs.set(version, fs.readFileSync(tgz));
            }
            server = http.createServer((req, res) => {
                const tar = /\/-\/[a-z-]+-(\d[^/]*)\.tgz$/.exec(req.url ?? '')?.[1];
                const body = tar === undefined ? undefined : tarballs.get(tar);
                if (body) return void res.end(body);
                /* the same two versions under two names: a plain one and the sdk's */
                const name = ['/fresh-pkg', '/@mabelguide%2Fsdk', '/@mabelguide%2fsdk'].includes(
                    req.url ?? '',
                )
                    ? decodeURIComponent((req.url ?? '').slice(1))
                    : undefined;
                if (!name) return void res.writeHead(404).end('{}');
                const versions = Object.fromEntries(
                    [...tarballs].map(([version, tgz]) => [
                        version,
                        {
                            name,
                            version,
                            dist: {
                                tarball: `${url}/${name}/-/${name.split('/').pop()}-${version}.tgz`,
                                shasum: crypto.createHash('sha1').update(tgz).digest('hex'),
                            },
                        },
                    ]),
                );
                const time = Object.fromEntries(
                    Object.entries(ages).map(([v, age]) => [
                        v,
                        new Date(Date.now() - age).toISOString(),
                    ]),
                );
                res.setHeader('content-type', 'application/json');
                res.end(
                    JSON.stringify({
                        name,
                        'dist-tags': { latest: '1.1.0' },
                        versions,
                        time,
                    }),
                );
            });
            await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
            url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        });
        afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

        /* a project holding the given yarnrc text (the registry added), and a way to run yarn in it */
        const project = (yarnrc: string) => {
            const dir = tmp('fresh-gate-');
            const manifest = z
                .object({ packageManager: z.string() })
                .passthrough()
                .parse(JSON.parse(read('package.json')));
            fs.writeFileSync(
                path.join(dir, 'package.json'),
                JSON.stringify({
                    name: 'gate-probe',
                    private: true,
                    packageManager: manifest.packageManager,
                }),
            );
            fs.writeFileSync(path.join(dir, 'yarn.lock'), '');
            const extra = `\nnpmRegistryServer: "${url}"\nunsafeHttpWhitelist: ["127.0.0.1"]\nenableTelemetry: false\nenableGlobalCache: false\n`;
            fs.writeFileSync(path.join(dir, '.yarnrc.yml'), yarnrc + extra);
            const env = Object.fromEntries(
                Object.entries(process.env).filter(([k]) => !/^(YARN_|npm_|CI$)/i.test(k)),
            );
            const run = async (...args: string[]) => {
                try {
                    const r = await exec('yarn', args, {
                        cwd: dir,
                        env: { ...env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', FORCE_COLOR: '0' },
                    });
                    return { code: 0, out: r.stdout + r.stderr };
                } catch (e) {
                    const f = z
                        .object({
                            code: z.number().optional(),
                            stdout: z.string(),
                            stderr: z.string(),
                        })
                        .parse(e);
                    return { code: f.code ?? 1, out: f.stdout + f.stderr };
                }
            };
            return { dir, run };
        };
        const locked = (dir: string) =>
            /fresh-pkg@npm:[^\n]*\n {2}version: (\S+)/.exec(
                fs.readFileSync(path.join(dir, 'yarn.lock'), 'utf8'),
            )?.[1];
        const withEntries = (entries: string) =>
            read('.yarnrc.yml').replace(
                /^npmPreapprovedPackages:.*$/m,
                `npmPreapprovedPackages: ${entries}`,
            );

        it.each(files)(
            'FRESH-17: with %s a version under a week old is refused, and the older one in range installs',
            async file => {
                const { dir, run } = project(read(file));
                const young = await run('add', 'fresh-pkg@^1.1.0');
                expect(young.code).not.toBe(0);
                expect(young.out).toContain('quarantined');
                expect(locked(dir)).toBeUndefined();
                const old = await run('add', 'fresh-pkg@^1.0.0');
                expect(old.out).not.toContain('quarantined');
                expect(old.code).toBe(0);
                expect(locked(dir)).toBe('1.0.0');
            },
        );

        it('the registry of our own holds a month-old and an hour-old version', () => {
            expect([...tarballs.keys()]).toEqual(['1.0.0', '1.1.0']);
        });

        it('FRESH-17: the gate acts when a version is chosen: a lockfile holding a young one installs', async () => {
            const { dir, run } = project(withEntries('["fresh-pkg@1.1.0"]'));
            expect((await run('add', 'fresh-pkg@1.1.0')).code).toBe(0);
            /* the entry goes, as it must a week on: the lock still installs, frozen */
            fs.writeFileSync(
                path.join(dir, '.yarnrc.yml'),
                fs
                    .readFileSync(path.join(dir, '.yarnrc.yml'), 'utf8')
                    .replace(/^npmPreapprovedPackages:.*$/m, 'npmPreapprovedPackages: []'),
            );
            fs.rmSync(path.join(dir, 'node_modules'), { recursive: true, force: true });
            const again = await run('install', '--immutable');
            expect(again.out).not.toContain('quarantined');
            expect(again.code).toBe(0);
            expect(locked(dir)).toBe('1.1.0');
        });

        it('FRESH-02: a scaffolded plugin installs the sdk the day it is released, and nothing else young', async () => {
            const { dir, run } = project(read('packages/sdk/template/yarnrc.yml'));
            const sdk = await run('add', '@mabelguide/sdk@^1.1.0');
            expect(sdk.out).not.toContain('quarantined');
            expect(sdk.code).toBe(0);
            expect(fs.readFileSync(path.join(dir, 'yarn.lock'), 'utf8')).toContain(
                'version: 1.1.0',
            );
            const other = await run('add', 'fresh-pkg@^1.1.0');
            expect(other.out).toContain('quarantined');
        });

        it('FRESH-02: an exact name@version entry lets that version in and no other', async () => {
            const exact = project(withEntries('["fresh-pkg@1.1.0"]'));
            const ok = await exact.run('add', 'fresh-pkg@1.1.0');
            expect(ok.code).toBe(0);
            expect(locked(exact.dir)).toBe('1.1.0');
            const other = project(withEntries('["fresh-pkg@1.0.0"]'));
            const refused = await other.run('add', 'fresh-pkg@1.1.0');
            expect(refused.code).not.toBe(0);
            expect(refused.out).toContain('quarantined');
        });
    });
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
        const dir = tmp('fresh-apply-');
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
        /* as Actions runs a step: bash -e */
        const r = spawnSync('bash', ['-e', '-c', applyScript()], {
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
        const listCalls = read('log')
            .split('\n')
            .filter(l => l.startsWith('issue list'));
        return {
            status: r.status,
            stderr: r.stderr,
            writes,
            listCalls,
            output: read('output').trim(),
        };
    };

    const mine = (number: number, title: string) => ({
        number,
        title,
        state: 'OPEN',
        login: 'app/github-actions',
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
        const bare = [{ ...mine(4, 'T one'), login: 'github-actions' }];
        const retitled = [mine(4, 'T other')];
        for (const issues of [theirs, bare, retitled, []]) {
            for (const actions of [edit, close]) {
                const r = apply({ actions, issues });
                expect(r.writes).toEqual([]);
                expect(r.output).toBe('failed=true');
            }
        }
    });

    it('FRESH-16: an issue closed since the plan was made is left alone, and that is not a failure', () => {
        const closed = [{ ...mine(4, 'T one'), state: 'CLOSED' }];
        for (const op of ['edit', 'close']) {
            const r = apply({ actions: [{ op, number: 4, title: 'T one' }], issues: closed });
            expect(r).toMatchObject({ status: 0, writes: [], output: 'failed=false' });
        }
        /* but a closed issue that is not ours (or not so titled) is still refused */
        const stranger = [{ ...closed[0], login: 'someone' }];
        const r = apply({ actions: [{ op: 'edit', number: 4, title: 'T one' }], issues: stranger });
        expect(r.output).toBe('failed=true');
    });

    it('FRESH-13: only app/github-actions is the bot, in the list and in the view', () => {
        for (const login of ['github-actions', 'github-actions[bot]', 'someone']) {
            const issues = [{ ...mine(4, 'T one'), login }];
            expect(apply({ actions: [{ op: 'create', title: 'T one' }], issues }).writes).toEqual([
                'issue create --title T one --body-file plan/body-0.md',
            ]);
            expect(
                apply({ actions: [{ op: 'close', number: 4, title: 'T one' }], issues }).output,
            ).toBe('failed=true');
        }
    });

    it('FRESH-13: the script lists only open issues, as the check job does', () => {
        expect(applyScript()).toMatch(/gh issue list --state open /);
        expect(jobs.get('check') ?? '').toMatch(/gh issue list --state open /);
        const r = apply({ actions: [{ op: 'create', title: 'T one' }] });
        expect(r.listCalls).toEqual([
            'issue list --state open --limit 1000 --json number,title,author',
        ]);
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
        expect(verdict).toMatch(/needs: \[check, issues\]\n\s+if: always\(\)/);
        expect(verdict).toMatch(/\$\{\{ needs\.issues\.outputs\.failed \}\}/);
        expect(verdict).toMatch(/\$\{\{ needs\.issues\.result \}\}/);
        expect(verdict).not.toMatch(/:\s*write\b|actions\/checkout@/);
    });

    /* the verdict's script, as the workflow holds it, run with what the jobs would hand it */
    const runVerdict = (env: Record<string, string>) => {
        const script = /^\s+run: (.*)$/m.exec(jobs.get('verdict') ?? '')?.[1] ?? '';
        expect(script).toContain('test ');
        return spawnSync('bash', ['-e', '-c', script], {
            env: { PATH: process.env.PATH ?? '', ...env },
        }).status;
    };

    it('FRESH-12: the run is red when the check could not run, as the audit workflow is (FRESH-16 for the writes)', () => {
        const ok = { FAILED: 'false', RESULT: 'success', CHECK: 'success' };
        expect(runVerdict(ok)).toBe(0);
        expect(runVerdict({ ...ok, CHECK: 'failure' })).not.toBe(0);
        expect(runVerdict({ ...ok, CHECK: '' })).not.toBe(0);
        expect(runVerdict({ ...ok, FAILED: 'true' })).not.toBe(0);
        expect(runVerdict({ ...ok, FAILED: '' })).not.toBe(0);
        expect(runVerdict({ ...ok, RESULT: 'skipped' })).not.toBe(0);
        expect(runVerdict({ ...ok, RESULT: 'failure' })).not.toBe(0);
        const read = jobs.get('check') ?? '';
        expect(read).toMatch(/outputs:\n\s+check: \$\{\{ steps\.check\.outcome \}\}/);
        expect(jobs.get('verdict') ?? '').toMatch(
            /CHECK: \$\{\{ needs\.check\.outputs\.check \}\}/,
        );
    });

    it('FRESH-15: setup and the check cannot stop the plan from running', () => {
        const read = jobs.get('check') ?? '';
        /* a failed setup-node skips later steps unless they say otherwise: the list still runs, so
           the plan can open the "couldn't run" issue */
        expect(read).toMatch(/name: List the open issues\n\s+if: always\(\)/);
        /* the check step is cut off before the job is, so the plan step still gets its turn */
        const limit = (chunk: string) => Number(/timeout-minutes: (\d+)/.exec(chunk)?.[1]);
        const [head, checkStep] = read.split(/^ {6}- name: Check the dependencies$/m);
        expect(limit(checkStep?.split(/^ {6}- /m)[0] ?? '')).toBeLessThan(limit(head ?? ''));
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
            /continue-on-error: true\n(\s+timeout-minutes: \d+\n)?\s+run: node tools\/dependency-freshness\.mjs check/,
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

    it('FRESH-05: marks minor and major changes, and never offers a prerelease', () => {
        const time = {
            '1.0.0': daysAgo(200),
            '1.2.0': daysAgo(100),
            '2.0.0': daysAgo(30),
            '2.0.1-beta.1': daysAgo(20),
            created: daysAgo(300),
            modified: daysAgo(1),
        };
        const result = check(time, '1.2.0');
        expect(result.status === 'checked' && result.stale.map(s => [s.newer, s.kind])).toEqual([
            ['2.0.0', 'major'],
        ]);
        const minor = check({ '1.0.0': daysAgo(200), '1.2.0': daysAgo(100) });
        expect(minor.status === 'checked' && minor.stale[0]?.kind).toBe('minor');
    });

    it('FRESH-05: a major release does not hide the update in the same major', () => {
        /* @types/node: 22.20.7 locked, 22.20.8 and 26.6.12 out */
        const time = {
            '22.20.7': daysAgo(60),
            '22.20.8': daysAgo(20),
            '24.1.0': daysAgo(40),
            '26.6.12': daysAgo(10),
        };
        const result = check(time, '22.20.7');
        expect(result.status === 'checked' && result.stale.map(s => [s.newer, s.kind])).toEqual([
            ['22.20.8', 'patch'],
            ['26.6.12', 'major'],
        ]);
        /* only a major above: one row; only the same major: one row, the newest in it */
        const only = check({ '22.20.7': daysAgo(60), '26.6.12': daysAgo(10) }, '22.20.7');
        expect(only.status === 'checked' && only.stale.map(s => s.newer)).toEqual(['26.6.12']);
        const same = check(
            { '1.0.0': daysAgo(60), '1.0.1': daysAgo(30), '1.1.0': daysAgo(10) },
            '1.0.0',
        );
        expect(same.status === 'checked' && same.stale.map(s => s.newer)).toEqual(['1.1.0']);
        /* a same-major version that is still too young is not offered */
        const young = check(
            { '1.0.0': daysAgo(60), '1.0.1': daysAgo(2), '2.0.0': daysAgo(10) },
            '1.0.0',
        );
        expect(young.status === 'checked' && young.stale.map(s => s.newer)).toEqual(['2.0.0']);
    });

    it('FRESH-05: a version the registry no longer lists, or above latest, is not offered', () => {
        const time = {
            '1.0.0': daysAgo(90),
            '1.0.1': daysAgo(40),
            '1.0.2': daysAgo(30),
            '1.1.0': daysAgo(20),
        };
        /* 1.1.0 was unpublished: its date stays in `time`, it is not in `versions` (latest says 1.1.0
           still, as a stale tag would) */
        const unpublished = check(time, '1.0.0', {
            versions: ['1.0.0', '1.0.1', '1.0.2'],
            latest: '1.1.0',
        });
        expect(unpublished.status === 'checked' && unpublished.stale.map(s => s.newer)).toEqual([
            '1.0.2',
        ]);
        /* the latest tag is 1.0.1: 1.1.0 is a version nobody is meant to get yet */
        const above = check(time, '1.0.0', { latest: '1.0.1' });
        expect(above.status === 'checked' && above.stale.map(s => s.newer)).toEqual(['1.0.1']);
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
            registry: {
                a: data({ '1.0.0': daysAgo(9), '1.0.1': daysAgo(8) }),
                b: undefined,
            },
            now: NOW,
        });
        expect(result).toEqual({ status: 'unreachable', reason: 'no registry data for b' });
    });

    it('FRESH-06: data that lacks the locked version, or has no versions or latest tag, is unreachable', () => {
        const unreachable = { status: 'unreachable', reason: 'no registry data for pkg' };
        /* an empty answer is not "up to date" */
        expect(check({})).toEqual(unreachable);
        expect(check({ '0.9.0': daysAgo(30), '1.0.1': daysAgo(30) })).toEqual(unreachable);
        expect(check({ '1.0.0': daysAgo(30) }, '1.0.0', { versions: [] })).toEqual(unreachable);
        expect(check({ '1.0.0': daysAgo(30) }, '1.0.0', { latest: '' })).toEqual(unreachable);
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
                    dependencies: { zod: '^3.0.0', '@mabelguide/sdk': 'workspace:*' },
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
    const open = (title: string, number: number, login = 'app/github-actions') => ({
        number,
        title,
        state: 'open',
        author: { login },
    });

    it('FRESH-13: only issues the Actions bot wrote count as ours', () => {
        const result = { status: 'checked' as const, stale };
        /* `gh` prints the Actions bot as app/github-actions; the bare login is a person's account */
        expect(planIssues({ result, existing: [open(STALE_TITLE, 7)] })).toMatchObject([
            { op: 'edit', number: 7 },
        ]);
        for (const login of ['github-actions', 'github-actions[bot]'])
            expect(planIssues({ result, existing: [open(STALE_TITLE, 7, login)] })).toMatchObject([
                { op: 'create' },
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
        const dir = tmp('fresh-plan-');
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

describe('the check command, run as a process (a fake yarn)', () => {
    const script = path.join(ROOT, 'tools/dependency-freshness.mjs');
    /* answers `yarn npm info <name> --fields time,versions,dist-tags --json` for a, b and c */
    const FAKE_YARN = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, args.join(' ') + '\\n');
const name = args[2];
const bad = process.env.FAKE_BAD === name ? process.env.FAKE_MODE : '';
const day = 86400000;
const ago = n => new Date(Date.now() - n * day).toISOString();
if (bad === 'fail') {
    process.stderr.write('ENOTFOUND registry');
    process.exit(1);
} else if (bad === 'rubbish') {
    process.stdout.write('<html>bad gateway</html>');
} else if (bad === 'hang') {
    setTimeout(() => {}, 60000);
} else if (bad === 'empty') {
    process.stdout.write(JSON.stringify({ time: {}, versions: [], 'dist-tags': {} }));
} else {
    process.stdout.write(JSON.stringify({
        name,
        time: { created: ago(90), '1.0.0': ago(60), '1.0.1': ago(10) },
        versions: ['1.0.0', '1.0.1'],
        'dist-tags': { latest: '1.0.1' },
    }));
}
`;
    const fresh = tmp;
    const bin = fresh('fresh-yarn-bin-');
    fs.writeFileSync(path.join(bin, 'yarn'), FAKE_YARN, {
        mode: 0o755,
    });
    /* a repository of its own: a root with a, b and c locked at 1.0.0, and no packages */
    const root = fresh('fresh-root-');
    fs.writeFileSync(
        path.join(root, 'package.json'),
        JSON.stringify({
            name: 'root',
            devDependencies: { a: '^1.0.0', b: '^1.0.0', c: '^1.0.0' },
        }),
    );
    fs.writeFileSync(
        path.join(root, 'yarn.lock'),
        ['a', 'b', 'c'].map(n => `"${n}@npm:^1.0.0":\n  version: 1.0.0\n`).join('\n'),
    );
    fs.mkdirSync(path.join(root, 'packages'));

    const go = (env: Record<string, string> = {}) => {
        const dir = fresh('fresh-check-');
        const out = path.join(dir, 'result.json');
        const log = path.join(dir, 'log');
        const started = Date.now();
        const r = spawnSync(process.execPath, [script, 'check', '--root', root, '--out', out], {
            encoding: 'utf8',
            env: {
                ...process.env,
                ...env,
                FAKE_LOG: log,
                PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
            },
        });
        const written = fs.existsSync(out)
            ? z
                  .object({
                      status: z.string(),
                      reason: z.string().optional(),
                      stale: z.array(z.object({ name: z.string(), newer: z.string() })).optional(),
                  })
                  .parse(JSON.parse(fs.readFileSync(out, 'utf8')))
            : null;
        const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
        return { status: r.status, result: written, calls, ms: Date.now() - started };
    };

    it('FRESH-18: a registry that answers gives the list, with the exit code 0', () => {
        const r = go();
        expect(r.status).toBe(0);
        expect(r.calls).toEqual([
            'npm info a --fields time,versions,dist-tags --json',
            'npm info b --fields time,versions,dist-tags --json',
            'npm info c --fields time,versions,dist-tags --json',
        ]);
        expect(r.result).toMatchObject({ status: 'checked' });
        expect(r.result?.stale?.map(s => [s.name, s.newer])).toEqual([
            ['a', '1.0.1'],
            ['b', '1.0.1'],
            ['c', '1.0.1'],
        ]);
    });

    it('FRESH-18: a failed lookup is an outage (exit 3), never an empty list, and no later lookup is made', () => {
        const r = go({ FAKE_BAD: 'b', FAKE_MODE: 'fail' });
        expect(r.status).toBe(3);
        expect(r.result).toMatchObject({ status: 'unreachable' });
        expect(r.result?.reason).toContain('b');
        expect(r.calls.map(c => c.split(' ')[2])).toEqual(['a', 'b']);
    });

    it('FRESH-18: output that is not JSON, or an empty answer, is an outage too', () => {
        for (const FAKE_MODE of ['rubbish', 'empty']) {
            const r = go({ FAKE_BAD: 'a', FAKE_MODE });
            expect(r.status, FAKE_MODE).toBe(3);
            expect(r.result).toMatchObject({ status: 'unreachable' });
            expect(r.calls.map(c => c.split(' ')[2])).toEqual(
                FAKE_MODE === 'empty' ? ['a', 'b', 'c'] : ['a'],
            );
        }
    });

    it('FRESH-18: a registry that hangs is cut off at the lookup timeout, and the run goes on to its plan', () => {
        const r = go({ FAKE_BAD: 'a', FAKE_MODE: 'hang', MABEL_FRESHNESS_TIMEOUT_MS: '500' });
        expect(r.status).toBe(3);
        expect(r.result).toMatchObject({ status: 'unreachable' });
        expect(r.result?.reason).toMatch(/timed out/);
        expect(r.calls.map(c => c.split(' ')[2])).toEqual(['a']);
        expect(r.ms).toBeLessThan(10_000);
    });
});
