import { describe, expect, it } from 'vitest';
import { RepoSchema } from './known-plugins.js';

describe('RepoSchema', () => {
    it.each([
        ['mabelguide/mabelguide-n64', true],
        ['a.b/c_d-e', true],
        ['a/..', false],
        ['../b', false],
        ['./b', false],
        ['a/b?x=1#', false],
        ['a/b/c', false],
        ['a', false],
        ['', false],
    ])('SETTINGS-87: %s is %s', (repo, accepted) => {
        expect(RepoSchema.safeParse(repo).success).toBe(accepted);
    });
});
