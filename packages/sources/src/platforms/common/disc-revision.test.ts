import { describe, expect, it } from 'vitest';
import { unverifiedDiscRevision } from './disc-revision.js';

describe('unverifiedDiscRevision', () => {
    it.each([
        [
            'another version of the same first disc',
            'T-1.V1.002',
            ['T-1.V1.000'],
            'T-1 (buildId T-1.V1.002 not in verified offset table)',
        ],
        [
            'another version of the same later disc',
            'T-1.V1.002.d2',
            ['T-1.V1.000.d2'],
            'T-1 (buildId T-1.V1.002.d2 not in verified offset table)',
        ],
        [
            'a later disc of a game known by its first',
            'T-1.V1.002.d2',
            ['T-1.V1.002'],
            'T-1 disc 2 (buildId T-1.V1.002.d2 not in verified offset table: its plugin verified other discs)',
        ],
        [
            'the first disc of a game known by its second',
            'T-1.V1.002',
            ['T-1.V1.002.d2'],
            'T-1 disc 1 (buildId T-1.V1.002 not in verified offset table: its plugin verified other discs)',
        ],
        ['a game no plugin knows', 'T-1.V1.002', ['T-12.V1.002', 'T-.V1.002'], null],
        ['no verified builds', 'T-1.V1.002', [], null],
    ])('%s', (_, buildId, verified, said) => {
        expect(unverifiedDiscRevision('T-1', buildId, verified)).toBe(said);
    });
});
