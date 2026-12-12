import { describe, expect, it } from 'vitest';
import { STEPS } from '../tools/verify.mjs';

describe('yarn verify', () => {
    /* the dependency audit needs the registry, so it is in verify and CI rather than check */
    it('runs the check, then the dependency audit, before the build a deploy ships', () => {
        expect(STEPS.slice(0, 3)).toEqual(['check', 'audit:deps', 'build']);
    });
});
