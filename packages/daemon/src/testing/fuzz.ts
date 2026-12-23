import { guard } from '@gameslate/sdk';
import type fc from 'fast-check';

/*
 * Settings every `*.fuzz.test.ts` shares. The default seed is fixed so the normal check is
 * repeatable and the default run count is small so it stays fast; the nightly run sets both
 * (GAMESLATE_FUZZ_SEED, GAMESLATE_FUZZ_RUNS). A failure's report carries the seed and the shrunk
 * counterexample.
 */
export const DEFAULT_FUZZ_SEED = 20261223;
export const DEFAULT_FUZZ_RUNS = 150;

function positiveInt(name: string, raw: string | undefined, fallback: number): number {
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    guard(
        Number.isSafeInteger(n) && n >= 1,
        () => `${name} must be a positive whole number, got ${JSON.stringify(raw)}`,
    );
    return n;
}

export function fuzzParameters(env: NodeJS.ProcessEnv = process.env): fc.Parameters<unknown> {
    return {
        seed: positiveInt('GAMESLATE_FUZZ_SEED', env.GAMESLATE_FUZZ_SEED, DEFAULT_FUZZ_SEED),
        numRuns: positiveInt('GAMESLATE_FUZZ_RUNS', env.GAMESLATE_FUZZ_RUNS, DEFAULT_FUZZ_RUNS),
    };
}
