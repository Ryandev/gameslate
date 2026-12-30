import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import {
    SCOPES,
    judge,
    parseFloors,
    raise,
    scoreOf,
    summary,
    wholeReport,
} from '../tools/mutation-floor.mjs';
import { PARTS, partName, partOf, partsToRun } from '../tools/mutation-scopes.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

/* A Stryker JSON report with the given statuses, one mutant each, in one file. */
function report(...statuses: string[]) {
    return {
        files: {
            'packages/sdk/src/a.ts': {
                mutants: statuses.map((status, i) => ({
                    id: String(i),
                    mutatorName: 'ConditionalExpression',
                    status,
                    replacement: 'true',
                    location: {
                        start: { line: i + 1, column: 1 },
                        end: { line: i + 1, column: 2 },
                    },
                })),
            },
        },
    };
}

describe('the mutation score floor (issue #178)', () => {
    it("MUTATION-05: scores Stryker's way: killed and timed out over those, survivors and unreached", () => {
        const r = scoreOf(
            report('Killed', 'Timeout', 'Survived', 'NoCoverage', 'CompileError', 'Ignored'),
        );
        expect(r).toMatchObject({ score: 50, killed: 1, timeout: 1, survived: 1, noCoverage: 1 });
        expect(r.survivors.map(s => [s.line, s.status])).toEqual([
            [3, 'Survived'],
            [4, 'NoCoverage'],
        ]);
    });

    it('refuses a report with no mutant that counts, rather than scoring it 100', () => {
        expect(() => scoreOf(report('CompileError', 'Ignored'))).toThrow(/no mutant/);
        expect(() => scoreOf({ files: {} })).toThrow(/no mutant/);
    });

    it('MUTATION-04: a floor rises to a higher score and never falls to a lower one', () => {
        expect(raise({ sdk: 40, web: 10 }, 'sdk', 55.5)).toEqual({ sdk: 55.5, web: 10 });
        expect(raise({ sdk: 40, web: 10 }, 'sdk', 30)).toEqual({ sdk: 40, web: 10 });
        expect(raise({ sdk: 40 }, 'daemon', 12)).toEqual({ sdk: 40, daemon: 12 });
        /* cut down, never rounded up: the floor is never above the score it came from */
        expect(raise({}, 'sdk', 79.999)).toEqual({ sdk: 79.99 });
    });

    it('MUTATION-03: fails a score below its floor, passes one at or above it', () => {
        expect(judge({ sdk: 40 }, 'sdk', 39.9)).toMatchObject({ ok: false, floor: 40 });
        expect(judge({ sdk: 40 }, 'sdk', 40)).toMatchObject({ ok: true });
        expect(judge({ sdk: 40 }, 'sdk', 90)).toMatchObject({ ok: true });
        expect(judge({ sdk: 40 }, 'web', 90).ok).toBe(false);
        /* the score is not rounded before it is compared: 79.96 is below 80 */
        expect(judge({ sdk: 80 }, 'sdk', 79.96).ok).toBe(false);
    });

    it('rejects a floor file with a value that is not a percentage', () => {
        expect(parseFloors('{"sdk": 12.5}')).toEqual({ sdk: 12.5 });
        expect(() => parseFloors('{"sdk": 101}')).toThrow(/0 to 100/);
        expect(() => parseFloors('{"sdk": "5"}')).toThrow(/0 to 100/);
    });

    it('MUTATION-02: the summary names each surviving mutant, and says when none survive', () => {
        const md = summary('sdk', scoreOf(report('Killed', 'Survived')), 0);
        expect(md).toContain('Mutation score, sdk: 50.00% (floor 0%)');
        expect(md).toContain(
            '| packages/sdk/src/a.ts | 2 | ConditionalExpression | Survived | `true` |',
        );
        expect(summary('sdk', scoreOf(report('Killed')), 0)).toContain('No survivors');
        /* what the score doesn't count is said too */
        const partly = report('Killed', 'Ignored', 'Ignored', 'RuntimeError', 'CompileError');
        expect(summary('sdk', scoreOf(partly), 0)).toContain('Left out: 2 static, 2 errored.');
    });

    it('MUTATION-07: a scope is scored on all its parts together, and not at all with one missing', () => {
        const part = (file: string, ...statuses: string[]) => ({
            files: { [file]: report(...statuses).files['packages/sdk/src/a.ts'] },
        });
        const good = part('a.ts', 'Killed', 'Killed', 'Killed');
        const poor = part('b.ts', 'Survived');
        expect(scoreOf(wholeReport('sdk', [good, poor])).score).toBe(75);
        expect(() => wholeReport('sdk', [good, undefined])).toThrow(/no report from part 2 of 2/);
        expect(() => wholeReport('sdk', [good, good])).toThrow(/two parts both report a\.ts/);
    });

    it('MUTATION-07: a night that tested nothing is red: a part with no mutant that counts, a scope with none killed', () => {
        const { night, run } = scriptRepo('{"sdk": 0, "daemon": 0, "web": 0}\n');
        /* one part kills, every other one only errored: it scored 100% */
        night('sdk', part => (part === 1 ? ['Killed'] : ['RuntimeError', 'Ignored']));
        const errored = run('sdk');
        expect(errored.status).toBe(1);
        expect(errored.stderr).toContain('sdk: no mutant that counts in part 2, 3, 4 of 4');
        /* no test reached any mutant: it scored 0%, at its floor */
        night('sdk', () => ['NoCoverage']);
        const unreached = run('sdk');
        expect(unreached.status).toBe(1);
        expect(unreached.stderr).toContain('sdk: no mutant was killed or timed out');
    });

    /* the script reads its own repo's files: a copy of it, laid out as the repo is */
    function scriptRepo(floors: string) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-mutation-'));
        fs.mkdirSync(path.join(dir, 'tools'));
        for (const file of ['mutation-floor.mjs', 'mutation-scopes.mjs']) {
            fs.copyFileSync(path.join(ROOT, 'tools', file), path.join(dir, 'tools', file));
        }
        const floorFile = path.join(dir, 'mutation-score-floor.json');
        fs.writeFileSync(floorFile, floors);
        /* every part's report of a scope, a mutant with each of the statuses given for the part */
        const night = (scope: string, statuses: (part: number) => string[]) => {
            for (let part = 1; part <= (PARTS[scope] ?? 0); part += 1) {
                const at = path.join(dir, 'reports/mutation', partName(scope, part));
                fs.mkdirSync(at, { recursive: true });
                const { files } = report(...statuses(part));
                const entry = files['packages/sdk/src/a.ts'];
                fs.writeFileSync(
                    path.join(at, 'mutation.json'),
                    JSON.stringify({ files: { [`${scope}/${part}.ts`]: entry } }),
                );
            }
        };
        const run = (...args: string[]) =>
            spawnSync(process.execPath, ['tools/mutation-floor.mjs', ...args], {
                cwd: dir,
                encoding: 'utf8',
                env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
            });
        const floorsNow = () => parseFloors(fs.readFileSync(floorFile, 'utf8'));
        return { dir, night, run, floorsNow };
    }

    it('MUTATION-04: the script run with --update raises the floor file and --update again with a lower score keeps it', () => {
        const { night, run, floorsNow } = scriptRepo('{"sdk": 20}\n');
        night('sdk', () => ['Killed', 'Survived']);
        run('sdk', '--update');
        expect(floorsNow()).toEqual({ sdk: 50 });
        night('sdk', () => ['Killed']);
        run('sdk', '--update');
        expect(floorsNow()).toEqual({ sdk: 100 });
        /* a worse night: --update leaves the floor, a plain run fails */
        night('sdk', () => ['Killed', 'Survived']);
        run('sdk', '--update');
        expect(floorsNow()).toEqual({ sdk: 100 });
        expect(run('sdk').status).toBe(1);
    });

    it("MUTATION-07: the script judges every scope, and one that can't be scored fails it without hiding the rest", () => {
        const { dir, night, run } = scriptRepo('{"sdk": 50, "daemon": 50, "web": 50}\n');
        for (const scope of Object.keys(SCOPES)) night(scope, () => ['Killed', 'Survived']);
        expect(run('all')).toMatchObject({ status: 0 });
        fs.rmSync(path.join(dir, 'reports/mutation', partName('sdk', 2)), { recursive: true });
        const cut = run('all');
        expect(cut.status).toBe(1);
        expect(cut.stderr).toContain('sdk: no report from part 2');
        expect(cut.stdout).toContain('daemon: mutation score 50.00%');
        expect(cut.stdout).toContain('web: mutation score 50.00%');
    });

    it('holds a floor for every scope, each within 0 to 100', () => {
        const floors = parseFloors(
            fs.readFileSync(path.join(ROOT, 'mutation-score-floor.json'), 'utf8'),
        );
        expect(Object.keys(floors).sort()).toEqual(Object.keys(SCOPES).sort());
    });
});

describe('the tests a mutation run leaves out', () => {
    it('MUTATION-09: names each file with its reason, and every one still exists and runs in `yarn test`', () => {
        const config = fs.readFileSync(path.join(ROOT, 'vitest.mutation.config.ts'), 'utf8');
        const list = /const LEFT_OUT = \[([\s\S]*?)\n\];/.exec(config)?.[1] ?? '';
        const files = [...list.matchAll(/^\s+'([^']+)',$/gm)].map(m => String(m[1]));
        expect(files.length).toBeGreaterThan(0);
        /* a comment straight above each */
        expect([...list.matchAll(/\*\/\n\s+'/g)]).toHaveLength(files.length);
        const everyTest = fs.readFileSync(path.join(ROOT, 'vitest.config.ts'), 'utf8');
        for (const file of files) {
            expect(file).toMatch(/^packages\/.*\.test\.tsx?$/);
            expect(fs.existsSync(path.join(ROOT, file))).toBe(true);
            expect(everyTest).not.toContain(path.basename(file));
        }
    });
});

describe('the parts a scope is run in', () => {
    const Config = z.object({
        mutate: z.array(z.string()),
        incrementalFile: z.string(),
        disableTypeChecks: z.string(),
        force: z.boolean(),
        jsonReporter: z.object({ fileName: z.string() }),
    });
    /* Stryker's settings for one part, read as Stryker reads them: in a process of their own */
    const config = (scope: string, part: number, force = '') => {
        const code =
            "import('./stryker.config.mjs').then(c => console.log(JSON.stringify(c.default)))";
        const out = execFileSync(process.execPath, ['-e', code], {
            cwd: ROOT,
            encoding: 'utf8',
            env: {
                ...process.env,
                GAMESLATE_MUTATION_SCOPE: scope,
                GAMESLATE_MUTATION_PART: String(part),
                GAMESLATE_MUTATION_FORCE: force,
            },
        });
        return Config.parse(JSON.parse(out));
    };

    it('MUTATION-01: the parts of the sdk hold each of its source files once, and no test', () => {
        const all = partsToRun('sdk').map(({ part }) => config('sdk', part));
        const files = all.flatMap(c => c.mutate);
        const sources = fs
            .readdirSync(path.join(ROOT, 'packages/sdk/src'), { recursive: true, encoding: 'utf8' })
            .map(f => path.posix.join('packages/sdk/src', f))
            .filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f));
        expect(sources.length).toBeGreaterThan(100);
        expect(files.sort()).toEqual(sources.sort());
        for (const c of all) expect(c.mutate.length).toBeGreaterThan(0);
        /* the score reads the report where the run wrote it */
        expect(all[1]?.jsonReporter.fileName).toBe(
            `reports/mutation/${partName('sdk', 2)}/mutation.json`,
        );
        expect(all[1]?.incrementalFile).toBe(
            `reports/mutation/${partName('sdk', 2)}/incremental.json`,
        );
    });

    it('MUTATION-11: the sources compile once rewritten, and the tests and the plugin template stay as they are', () => {
        const pattern = config('sdk', 1).disableTypeChecks;
        const unchecked = (file: string) => path.matchesGlob(file, pattern);
        expect(unchecked('packages/sdk/src/condition.ts')).toBe(true);
        expect(unchecked('packages/web/src/map/MapMarkers.tsx')).toBe(true);
        expect(unchecked('packages/sdk/src/condition.test.ts')).toBe(false);
        expect(unchecked('packages/sdk/template/plugin/live.ts')).toBe(false);
    });

    it('MUTATION-01: the night runs every part of every scope, a manual run one scope', () => {
        const total = Object.values(PARTS).reduce((a, b) => a + b, 0);
        expect(Object.keys(PARTS)).toEqual(Object.keys(SCOPES));
        expect(partsToRun('')).toHaveLength(total);
        expect(partsToRun('all')).toEqual(partsToRun(''));
        expect(partsToRun('sdk').map(p => p.scope)).toEqual(Array(PARTS['sdk']).fill('sdk'));
        expect(() => partsToRun('sources')).toThrow(/no mutation scope/);
    });

    it('MUTATION-12: a full run tests every mutant again, and any other reuses the saved verdicts', () => {
        expect(config('sdk', 1, 'true').force).toBe(true);
        for (const not of ['', 'false']) expect(config('sdk', 1, not).force).toBe(false);
    });

    it('MUTATION-07: a file stays in its part whatever is added beside it', () => {
        /* fixed answers: another one would leave a file's saved verdicts in a part it has left */
        expect(partOf('packages/sdk/src/condition.ts', 4)).toBe(1);
        expect(partOf('packages/sdk/src/guide.ts', 4)).toBe(1);
    });
});

describe('the nightly workflow', () => {
    const text = fs.readFileSync(path.join(ROOT, '.github/workflows/mutation.yml'), 'utf8');
    const Workflow = z.object({
        on: z.object({
            schedule: z.array(z.object({ cron: z.string() })),
            workflow_dispatch: z.object({
                inputs: z.object({
                    scope: z.object({ options: z.array(z.string()) }),
                    force: z.object({ type: z.string(), default: z.boolean() }),
                }),
            }),
        }),
        concurrency: z.object({ group: z.string() }),
        jobs: z.record(
            z.string(),
            z.object({
                if: z.string().optional(),
                needs: z.union([z.string(), z.array(z.string())]).optional(),
                'timeout-minutes': z.number(),
                strategy: z.object({ matrix: z.string() }).optional(),
                env: z.record(z.string(), z.string()).optional(),
                steps: z.array(
                    z.object({
                        name: z.string(),
                        run: z.string().optional(),
                        uses: z.string().optional(),
                        with: z.record(z.string(), z.unknown()).optional(),
                    }),
                ),
            }),
        ),
    });
    const wf = Workflow.parse(parse(text));
    const { plan, mutate, score, issue } = wf.jobs;
    const step = (job: typeof plan, name: string) => job?.steps.find(s => s.name === name);

    it('MUTATION-01: runs nightly and by hand, one job per part, with a time limit and a group', () => {
        expect(wf.on.workflow_dispatch.inputs.scope.options).toEqual([
            'all',
            ...Object.keys(SCOPES),
        ]);
        expect(plan?.steps.some(s => s.run?.includes('tools/mutation-scopes.mjs'))).toBe(true);
        expect(mutate?.strategy?.matrix).toContain('needs.plan.outputs.parts');
        for (const job of Object.values(wf.jobs)) {
            expect(job['timeout-minutes']).toBeLessThanOrEqual(180);
        }
        expect(wf.concurrency.group).toMatch(/mutation/);
        expect(mutate?.steps.some(s => s.run?.includes('stryker run'))).toBe(true);
    });

    it('MUTATION-12: Sunday is a full night and the other six are not, and a manual run may be full', () => {
        const crons = wf.on.schedule.map(s => s.cron);
        expect(crons).toEqual(['17 2 * * 1-6', '17 2 * * 0']);
        expect(mutate?.env?.['GAMESLATE_MUTATION_FORCE']).toBe(
            `\${{ github.event.schedule == '${crons[1]}' || inputs.force || false }}`,
        );
        expect(wf.on.workflow_dispatch.inputs.force).toEqual({ type: 'boolean', default: false });
        /* a web part took up to 92 minutes from nothing */
        expect(mutate?.['timeout-minutes']).toBe(180);
    });

    it("MUTATION-02: a part's report is uploaded, or the part fails", () => {
        const upload = step(mutate, 'Upload the report');
        expect(upload?.with?.['if-no-files-found']).toBe('error');
        expect(String(upload?.with?.['path'])).toMatch(/mutation\.html\n.*mutation\.json/);
        expect(upload?.with?.['name']).toBe('${{ matrix.scope }}-${{ matrix.part }}');
    });

    it('MUTATION-07: the verdicts are saved under a new key and the next run restores the newest', () => {
        const restore = step(mutate, "Restore the last run's incremental file")?.with;
        const save = step(mutate, 'Keep the incremental file for the next run')?.with;
        expect(save?.['key']).toBe(restore?.['key']);
        expect(save?.['path']).toBe(restore?.['path']);
        /* a key is written once: without the run in it, the second night's verdicts are dropped */
        expect(save?.['key']).toContain('${{ github.run_id }}');
        const prefix = String(restore?.['restore-keys']);
        expect(String(save?.['key']).startsWith(prefix)).toBe(true);
        /* 1of4 and 1of10 are other files, and part 1 must not restore part 10's */
        expect(prefix).toMatch(/-\$\{\{ matrix\.part \}\}of\$\{\{ matrix\.parts \}\}-$/);
    });

    it('MUTATION-07: the floor is judged once, on every part, after a part failed too', () => {
        expect(score?.needs).toBe('mutate');
        expect(score?.if).toContain('!cancelled()');
        expect(score?.steps.some(s => s.run?.includes('tools/mutation-floor.mjs'))).toBe(true);
        expect(mutate?.steps.some(s => s.run?.includes('mutation-floor'))).toBe(false);
    });

    it('MUTATION-03: is no pull request check: it has no pull_request trigger', () => {
        const on = z.object({ on: z.record(z.string(), z.unknown()) }).parse(parse(text)).on;
        expect(on).not.toHaveProperty('pull_request');
        expect(on).not.toHaveProperty('push');
    });

    it("MUTATION-08: only main's whole runs touch the issue, whether or not a job failed", () => {
        expect(issue?.needs).toEqual(['mutate', 'score']);
        expect(issue?.if).toContain('!cancelled()');
        expect(issue?.if).toContain("github.ref == 'refs/heads/main'");
        expect(issue?.if).toContain("(inputs.scope == '' || inputs.scope == 'all')");
    });

    /* the issue job's script, taken out of the workflow and run with a `gh` that logs its
     * arguments and answers the list with the open issues given */
    const script = step(issue, 'Open, update or close the issue')?.run ?? '';
    const night = (mutateResult: string, scoreResult: string, open: object[]) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-mutation-issue-'));
        fs.writeFileSync(
            path.join(dir, 'gh'),
            `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[1] === 'list') {
    const jq = args[args.indexOf('--jq') + 1];
    const r = require('node:child_process').spawnSync('jq', ['-r', jq], { input: process.env.OPEN, encoding: 'utf8' });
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
                PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`,
                OPEN: JSON.stringify(open),
                MUTATE: mutateResult,
                SCORE: scoreResult,
                RUN_URL: 'https://example.test/run/1',
            },
        });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        const calls = path.join(dir, 'calls');
        if (!fs.existsSync(calls)) return [];
        const lines = fs.readFileSync(calls, 'utf8').trim().split('\n');
        return lines.map(l => z.array(z.string()).parse(JSON.parse(l)));
    };
    const ours = { number: 7, title: 'mutation: the nightly run is red' };
    const other = { number: 5, title: 'audit: something else' };

    it('MUTATION-08: a red night opens one issue, and the next updates it', () => {
        for (const [ran, scored] of [
            ['success', 'failure'],
            ['cancelled', 'failure'],
            ['failure', 'success'],
        ] as const) {
            const [first, ...rest] = night(ran, scored, [other]);
            expect(rest).toEqual([]);
            expect(first?.slice(0, 4)).toEqual(['issue', 'create', '--title', ours.title]);
            expect(first?.at(-1)).toContain('https://example.test/run/1');
            expect(first?.at(-1)).toContain(`Running the mutants: ${ran}`);
        }
        const again = night('success', 'failure', [other, ours]);
        expect(again).toHaveLength(1);
        expect(again[0]?.slice(0, 3)).toEqual(['issue', 'edit', '7']);
    });

    it('MUTATION-08: a green night closes the issue, and touches nothing when none is open', () => {
        const closed = night('success', 'success', [other, ours]);
        expect(closed).toHaveLength(1);
        expect(closed[0]?.slice(0, 3)).toEqual(['issue', 'close', '7']);
        expect(night('success', 'success', [other])).toEqual([]);
    });
});

describe('the workflow lint in CI', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

    it('MUTATION-06: runs actionlint over every workflow, pinned by version and sha256', () => {
        expect(ci).toMatch(/ACTIONLINT_VERSION: \d+\.\d+\.\d+\n/);
        expect(ci).toMatch(/ACTIONLINT_SHA256: [0-9a-f]{64}\n/);
        expect(ci).toContain('sha256sum --check');
        expect(ci).toMatch(/actionlint"? \.github\/workflows\/\*\.yml/);
        /* a step that builds or tests would hide behind a failure here: lint first, in the job */
        const lint = ci.indexOf('Lint the workflow files');
        expect(lint).toBeGreaterThan(-1);
        expect(lint).toBeLessThan(ci.indexOf('Dependency audit'));
    });
});
