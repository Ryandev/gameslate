import { describe, expect, it } from 'vitest';
import type { GameBuild } from '@mabelguide/sdk';
import { makeRelease } from '../testing/plugin-release.js';
import { changedBuilds } from './changed-builds.js';

const PROGRAM: GameBuild = { id: 'aaaa', name: 'game', kind: 'program' };
const IMAGE: GameBuild = { id: 'CZLE.2', name: 'ZELDA', kind: 'image', sha1: 'c'.repeat(40) };
const manifestOf = (builds: GameBuild[], games = ['g']) => makeRelease({ builds, games }).manifest;

describe('changedBuilds', () => {
    it('SETTINGS-906: a build the next version drops, or lists as another kind, is named; the others are not', () => {
        const before = manifestOf([PROGRAM, IMAGE]);
        expect(changedBuilds(before, manifestOf([PROGRAM]))).toEqual([
            { gameId: 'g', buildId: IMAGE.id },
        ]);
        expect(changedBuilds(before, manifestOf([PROGRAM, { ...PROGRAM, id: IMAGE.id }]))).toEqual([
            { gameId: 'g', buildId: IMAGE.id },
        ]);
        expect(changedBuilds(before, manifestOf([PROGRAM, IMAGE]))).toEqual([]);
        expect(changedBuilds(before, manifestOf([PROGRAM, { ...IMAGE, name: 'ZELDA 2' }]))).toEqual(
            [],
        );
    });

    it('SETTINGS-906: the same id under another game is another build', () => {
        expect(changedBuilds(manifestOf([PROGRAM], ['g']), manifestOf([PROGRAM], ['h']))).toEqual([
            { gameId: 'g', buildId: PROGRAM.id },
        ]);
    });
});
