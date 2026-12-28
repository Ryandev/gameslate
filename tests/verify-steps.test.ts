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

    it('REMOTE-34: over unreleased plugin builds the demo runs here, the check still on the PC', () => {
        const local = ['/home/user/x/dist/ps3'];
        const remote = stepsFor(['--remote'], local);
        expect(remote.at(-1)).toEqual(['ui:demo', '--here']);
        expect(remote[0]).toEqual(['node', 'tools/check-remote.mjs']);
        /* without --remote too: GAMESLATE_CHECK_REMOTE=1 would send it otherwise */
        expect(stepsFor([], local).at(-1)).toEqual(['ui:demo', '--here']);
    });
});
