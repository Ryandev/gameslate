import { describe, expect, it } from 'vitest';
import { LostSightError, readRetrying } from './run-files.js';

const errno = (code: string) => Object.assign(new Error(`${code}: failed`), { code });

/** A read that fails with each of `failures` in turn, then returns "ok"; and the sleeps it took. */
function attempt(failures: readonly Error[]) {
    const sleeps: number[] = [];
    let reads = 0;
    const run = readRetrying(
        { sleep: ms => (sleeps.push(ms), Promise.resolve()) },
        'log.txt',
        () => {
            const failure = failures[reads++];
            if (failure) throw failure;
            return 'ok';
        },
    );
    return { run, sleeps, reads: () => reads };
}

describe('reading the run folder over WSL', () => {
    it.each([
        ['EIO once', [errno('EIO')], 2, [1000]],
        ['EAGAIN four times', [1, 2, 3, 4].map(() => errno('EAGAIN')), 5, [1000, 1000, 1000, 1000]],
    ])('retries %s, then reads', async (_, failures, reads, sleeps) => {
        const a = attempt(failures);
        await expect(a.run).resolves.toBe('ok');
        expect(a.reads()).toBe(reads);
        expect(a.sleeps).toEqual(sleeps);
    });

    it('gives up after five transient failures, as a run it lost sight of', async () => {
        const a = attempt([1, 2, 3, 4, 5].map(() => errno('EAGAIN')));
        const error: unknown = await a.run.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(LostSightError);
        expect(String(error)).toMatch(/reading log\.txt failed 5 times \(EAGAIN\)/);
        expect(a.reads()).toBe(5);
        expect(a.sleeps).toEqual([1000, 1000, 1000, 1000]);
    });

    it.each([
        ['EACCES', errno('EACCES')],
        ['ENOENT', errno('ENOENT')],
        ['an error with no code', new Error('bad JSON')],
    ])('rethrows %s at once', async (_, failure) => {
        const a = attempt([failure]);
        await expect(a.run).rejects.toBe(failure);
        expect(a.reads()).toBe(1);
        expect(a.sleeps).toEqual([]);
    });
});
