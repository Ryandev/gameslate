import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { guardNotNull } from '@gameslate/sdk';

/* ci.yml's jobs run side by side; `build-and-test` is the one result a pull request waits for, so
 * it must hold every part, and the shards must hold every unit test */

interface Job {
    if?: string;
    needs?: string[];
    strategy?: { 'fail-fast'?: boolean; matrix: { shard?: number[] } };
    steps: { name?: string; run?: string; with?: Record<string, unknown> }[];
}

const { jobs, concurrency }: { jobs: Record<string, Job>; concurrency: unknown } = parse(
    fs.readFileSync(path.resolve(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8'),
);
const job = (name: string): Job => {
    const found = jobs[name];
    guardNotNull(found, `ci.yml has no job ${name}`);
    return found;
};

describe('build-and-test, the last job of CI', () => {
    const gate = job('build-and-test');

    it('waits for every other job, and runs whatever became of them', () => {
        const others = Object.keys(jobs).filter(name => name !== 'build-and-test');
        expect(others.length).toBeGreaterThan(1);
        expect([...(gate.needs ?? [])].sort()).toEqual(others.sort());
        expect(gate.if).toBe('${{ always() }}');
    });

    /* the step's own script, given what GitHub gives it */
    const exitFor = (needs: Record<string, { result: string }>) =>
        spawnSync('sh', ['-e', '-c', gate.steps[0]?.run ?? 'exit 99'], {
            env: { PATH: process.env.PATH, NEEDS: JSON.stringify(needs) },
        }).status;

    it('passes when every part succeeded', () => {
        expect(exitFor({ a: { result: 'success' }, b: { result: 'success' } })).toBe(0);
    });

    it.each(['failure', 'cancelled', 'skipped'])('fails when one part ended in %s', result => {
        expect(exitFor({ a: { result: 'success' }, b: { result } })).toBe(1);
        expect(exitFor({ a: { result }, b: { result: 'success' } })).toBe(1);
    });

    it('fails when it was told of no part', () => {
        expect(exitFor({})).toBe(1);
    });
});

describe('a newer push', () => {
    it("stops the older run of its own pull request, and never one of main's", () => {
        /* main's runs have no pull request number: each is alone in a group named by its run */
        expect(concurrency).toEqual({
            group: 'ci-${{ github.event.pull_request.number || github.run_id }}',
            'cancel-in-progress': "${{ github.event_name == 'pull_request' }}",
        });
    });
});

describe('the unit test shards', () => {
    const vitest = job('vitest');

    it('are numbered from 1 with none left out, each told the real count', () => {
        const shards = vitest.strategy?.matrix.shard ?? [];
        expect(shards.length).toBeGreaterThan(1);
        expect(shards).toEqual(shards.map((_, i) => i + 1));
        expect(vitest.steps.at(-1)?.run).toBe(
            'yarn test --shard=${{ matrix.shard }}/${{ strategy.job-total }}',
        );
    });

    it('have what the tests skip themselves without: tags, dist, Freedoom 1 and Chromium', () => {
        expect(vitest.steps[0]?.with).toMatchObject({ 'fetch-depth': 0 });
        const runs = vitest.steps.map(step => step.run);
        const before = ['yarn build', 'yarn build:demo'].map(run => runs.indexOf(run));
        expect(before.every(i => i > 0)).toBe(true);
        expect(runs).toContain('yarn playwright install --with-deps chromium');
    });
});
