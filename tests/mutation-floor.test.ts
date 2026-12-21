import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SCOPES, judge, parseFloors, raise, scoreOf, summary } from '../tools/mutation-floor.mjs';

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
    });

    it('MUTATION-04: the script run with --update raises the floor file and --update again with a lower score keeps it', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-mutation-'));
        /* the script reads its own repo's files: a copy of it, laid out as the repo is */
        fs.mkdirSync(path.join(dir, 'tools'));
        for (const file of ['mutation-floor.mjs', 'mutation-scopes.mjs']) {
            fs.copyFileSync(path.join(ROOT, 'tools', file), path.join(dir, 'tools', file));
        }
        fs.mkdirSync(path.join(dir, 'reports/mutation/sdk'), { recursive: true });
        const floorFile = path.join(dir, 'mutation-score-floor.json');
        const run = (score: 'Survived' | 'Killed', ...args: string[]) => {
            fs.writeFileSync(
                path.join(dir, 'reports/mutation/sdk/mutation.json'),
                JSON.stringify(report('Killed', score)),
            );
            return execFileSync('node', ['tools/mutation-floor.mjs', 'sdk', ...args], {
                cwd: dir,
                encoding: 'utf8',
                env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
            });
        };
        fs.writeFileSync(floorFile, '{"sdk": 20}\n');
        run('Survived', '--update');
        expect(JSON.parse(fs.readFileSync(floorFile, 'utf8'))).toEqual({ sdk: 50 });
        run('Killed', '--update');
        expect(JSON.parse(fs.readFileSync(floorFile, 'utf8'))).toEqual({ sdk: 100 });
        /* a worse night: --update leaves the floor, a plain run fails */
        run('Survived', '--update');
        expect(JSON.parse(fs.readFileSync(floorFile, 'utf8'))).toEqual({ sdk: 100 });
        expect(() => run('Survived')).toThrow();
    });

    it('holds a floor for every scope, each within 0 to 100', () => {
        const floors = parseFloors(
            fs.readFileSync(path.join(ROOT, 'mutation-score-floor.json'), 'utf8'),
        );
        expect(Object.keys(floors).sort()).toEqual(Object.keys(SCOPES).sort());
    });
});

describe('the nightly workflow', () => {
    const text = fs.readFileSync(path.join(ROOT, '.github/workflows/mutation.yml'), 'utf8');
    interface Workflow {
        on: { schedule?: Array<{ cron: string }>; workflow_dispatch?: unknown };
        concurrency?: { group?: string };
        jobs: Record<
            string,
            {
                'timeout-minutes'?: number;
                strategy?: { matrix?: { scope?: string } };
                steps: Array<{ run?: string; uses?: string }>;
            }
        >;
    }
    const wf = parse(text) as Workflow;
    const job = wf.jobs['mutate'];

    it('MUTATION-01: runs nightly and by hand, one job per scope, with a time limit and a group', () => {
        expect(wf.on.schedule?.length).toBe(1);
        expect(wf.on).toHaveProperty('workflow_dispatch');
        /* a job's own `if` can't read the matrix (GitHub rejects the file): the matrix itself is
           built from the input, all three when there is none */
        expect(job).not.toHaveProperty('if');
        const matrix = String(job?.strategy?.matrix?.scope);
        expect(matrix).toContain("inputs.scope == ''");
        for (const scope of Object.keys(SCOPES)) expect(matrix).toContain(`"${scope}"`);
        expect(job?.['timeout-minutes']).toBeGreaterThan(0);
        expect(job?.['timeout-minutes']).toBeLessThanOrEqual(180);
        expect(wf.concurrency?.group).toMatch(/mutation/);
        expect(job?.steps.some(s => s.run?.includes('stryker run'))).toBe(true);
    });

    it('MUTATION-02: uploads the report whether or not the run passed, then checks the floor', () => {
        const steps = job?.steps ?? [];
        expect(text).toMatch(/upload-artifact@[\s\S]*if-no-files-found/);
        const upload = steps.findIndex(s => s.uses?.startsWith('actions/upload-artifact'));
        const floor = steps.findIndex(s => s.run?.includes('tools/mutation-floor.mjs'));
        expect(upload).toBeGreaterThan(-1);
        expect(floor).toBeGreaterThan(upload);
        expect(text).toMatch(/- name: Upload the report\n\s+if: always\(\)/);
    });

    it('MUTATION-03: is no pull request check: it has no pull_request trigger', () => {
        expect(wf.on).not.toHaveProperty('pull_request');
        expect(wf.on).not.toHaveProperty('push');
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
