import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { LOCAL_FILE_TESTS, STEPS, stepsFor } from '../tools/verify.mjs';

describe('yarn verify', () => {
    /* the dependency audit needs the registry, so it is in verify and CI rather than check */
    it('runs the check, then the dependency audit, before the build a deploy ships', () => {
        expect(STEPS.slice(0, 3)).toEqual(['check', 'audit:deps', 'build']);
    });

    it('REMOTE-15: --remote checks and demos on the PC, and runs here the tests the PC has no files for', () => {
        expect(stepsFor(['--remote'])).toEqual([
            ['node', 'tools/check-remote.mjs'],
            ['vitest', 'run', '--maxWorkers=2', ...LOCAL_FILE_TESTS],
            ['audit:deps'],
            ['build'],
            ['ui:demo', '--remote'],
        ]);
        expect(LOCAL_FILE_TESTS.filter(f => !fs.existsSync(f))).toEqual([]);
        expect(stepsFor([])).toEqual(STEPS.map(s => [s]));
    });
});
