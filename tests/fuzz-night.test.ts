import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { chooseRuns, chooseSeed, failureReport, nightlySeed } from '../tools/fuzz-night.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/fuzz.yml'), 'utf8');

describe('the nightly property run', () => {
    it('FUZZ-01: runs nightly and by hand, every fuzz test, with a limit and one run at a time', () => {
        const doc = parse(workflow);
        expect(doc.on.schedule).toHaveLength(1);
        expect(doc.on).toHaveProperty('workflow_dispatch');
        expect(doc.concurrency['cancel-in-progress']).toBe(false);
        expect(doc.jobs.fuzz['timeout-minutes']).toBeGreaterThan(0);
        // vitest's filter is plain text: a file is selected when its path includes it
        const filter = workflow.match(/vitest run --reporter=verbose (\S+) >/)?.[1];
        expect(filter).toBeDefined();
        const files = execFileSync(
            'git',
            ['ls-files', '--cached', '--others', '--exclude-standard'],
            {
                cwd: ROOT,
                encoding: 'utf8',
                maxBuffer: 1 << 26,
            },
        )
            .split('\n')
            .filter(f => f !== '');
        const selected = files.filter(f => f.includes(filter ?? '\0'));
        const fuzzFiles = files.filter(f => f.endsWith('.fuzz.test.ts'));
        expect(fuzzFiles.length).toBeGreaterThan(0);
        expect(selected.sort()).toEqual(fuzzFiles.sort());
        expect(workflow).toContain('GAMESLATE_FUZZ_RUNS');
    });

    it('FUZZ-02: the seed is the UTC date, a manual one wins, a bad one is refused, and it is summarised', () => {
        expect(nightlySeed(new Date('2026-12-25T23:59:59Z'))).toBe(20261225);
        expect(chooseSeed(undefined, new Date('2026-01-02T00:00:00Z'))).toBe(20260102);
        expect(chooseSeed('', new Date('2026-01-02T00:00:00Z'))).toBe(20260102);
        expect(chooseSeed('77')).toBe(77);
        for (const bad of ['0', '-3', '1.5', 'abc', '1e400']) {
            expect(() => chooseSeed(bad)).toThrow(/not a seed/);
        }
        expect(workflow).toMatch(/Seed: \$seed.*GITHUB_STEP_SUMMARY/);
    });

    it('FUZZ-03: a failure becomes one issue titled with the seed, naming files and hex inputs', () => {
        const log = [
            ' FAIL  packages/daemon/src/install/zip.fuzz.test.ts > zip > never leaves its root',
            'Error: Property failed after 3 tests',
            'Counterexample: [Uint8Array.from([80,75,3,255]),0]',
        ].join('\n');
        const report = failureReport(20261225, log);
        expect(report.title).toBe('fuzz: 20261225');
        expect(report.body).toContain('seed 20261225');
        expect(report.body).toContain('packages/daemon/src/install/zip.fuzz.test.ts');
        expect(report.body).toContain('`504b03ff`');
        expect(workflow).toMatch(/grep -Fxq -- "\$title"/);
    });

    it('FUZZ-03: only files on FAIL lines are named, not the passing ones the log also lists', () => {
        const log = [
            ' ✓ packages/a/passes.fuzz.test.ts > p > holds 3ms',
            ' FAIL  packages/b/fails.fuzz.test.ts > q > breaks',
            ' ✓ packages/c/also-passes.fuzz.test.ts > r > holds 1ms',
            ' Test Files  1 failed | 2 passed (3)',
        ].join('\n');
        const body = failureReport(5, log).body;
        expect(body).toContain('- packages/b/fails.fuzz.test.ts\n');
        expect(body).not.toContain('passes.fuzz.test.ts');
    });

    it('FUZZ-03: the command line writes the title and body files', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fuzz-night-'));
        const log = path.join(dir, 'log');
        fs.writeFileSync(log, 'Counterexample: [Buffer.from([1,2])]\n');
        execFileSync('node', [
            path.join(ROOT, 'tools/fuzz-night.mjs'),
            'report',
            '42',
            log,
            path.join(dir, 'out'),
        ]);
        expect(fs.readFileSync(path.join(dir, 'out/title'), 'utf8')).toBe('fuzz: 42');
        expect(fs.readFileSync(path.join(dir, 'out/body'), 'utf8')).toContain('`0102`');
    });

    it('FUZZ-04: text the failing test printed never reaches the issue, only hex and file names', () => {
        const hostile = '@everyone [click](http://evil.example) <script>x</script>';
        const log = [
            'FAIL packages/a/real.fuzz.test.ts',
            `FAIL ../../etc/${hostile}.fuzz.test.ts`,
            `/abs/path.fuzz.test.ts ${hostile}`,
            `Counterexample: ["${hostile}"]`,
        ].join('\n');
        const body = failureReport(1, log).body;
        expect(body).not.toContain('@everyone');
        expect(body).not.toContain('evil.example');
        expect(body).not.toContain('<script>');
        expect(body).not.toContain('etc/');
        expect(body).toContain('- packages/a/real.fuzz.test.ts\n');
        expect(body).toMatch(/- `[0-9a-f]+`/);
    });

    it('FUZZ-05: only the issue job writes, and it checks out and installs nothing', () => {
        const { jobs } = parse(workflow);
        expect(jobs.issue.permissions).toEqual({ issues: 'write' });
        expect(JSON.stringify(jobs.issue)).not.toMatch(
            /actions\/checkout@|\b(yarn|npm|npx|corepack)\b/,
        );
        expect(jobs.fuzz.permissions).toEqual({ contents: 'read' });
    });

    it('FUZZ-07: a night selecting no file is its own error, and a bad run count is refused', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fuzz-night-'));
        const log = path.join(dir, 'log');
        fs.writeFileSync(log, 'No test files found, exiting with code 1\n');
        expect(() => failureReport(1, 'No test files found, exiting with code 1')).toThrow(
            /no property tests selected/,
        );
        let stderr = '';
        try {
            execFileSync(
                'node',
                [
                    path.join(ROOT, 'tools/fuzz-night.mjs'),
                    'report',
                    '1',
                    log,
                    path.join(dir, 'out'),
                ],
                { stdio: 'pipe' },
            );
        } catch (e) {
            stderr = String((e as { stderr: Buffer }).stderr);
        }
        expect(stderr).toContain('no property tests selected');
        expect(fs.existsSync(path.join(dir, 'out/title'))).toBe(false);
        expect(chooseRuns(undefined)).toBe(5000);
        expect(chooseRuns('')).toBe(5000);
        expect(chooseRuns('200')).toBe(200);
        for (const bad of ['0', '-1', '2.5', 'many']) {
            expect(() => chooseRuns(bad)).toThrow(/not a run count/);
        }
        expect(workflow).toContain('fuzz-night.mjs runs');
    });
});
