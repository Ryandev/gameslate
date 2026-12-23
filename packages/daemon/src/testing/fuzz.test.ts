import { describe, expect, it } from 'vitest';
import { DEFAULT_FUZZ_RUNS, DEFAULT_FUZZ_SEED, fuzzParameters } from './fuzz.js';

describe('fuzzParameters', () => {
    it('defaults to a fixed seed and a small run count', () => {
        expect(fuzzParameters({})).toEqual({ seed: DEFAULT_FUZZ_SEED, numRuns: DEFAULT_FUZZ_RUNS });
    });

    it('reads the nightly seed and run count from the environment', () => {
        expect(fuzzParameters({ GAMESLATE_FUZZ_SEED: '42', GAMESLATE_FUZZ_RUNS: '5000' })).toEqual({
            seed: 42,
            numRuns: 5000,
        });
    });

    it.each(['abc', '0', '-3', '1.5'])('refuses %s rather than fuzzing with a default', raw => {
        expect(() => fuzzParameters({ GAMESLATE_FUZZ_SEED: raw })).toThrow(/GAMESLATE_FUZZ_SEED/);
        expect(() => fuzzParameters({ GAMESLATE_FUZZ_RUNS: raw })).toThrow(/GAMESLATE_FUZZ_RUNS/);
    });
});
