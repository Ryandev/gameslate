import { describe, expect, it } from 'vitest';
import type { GameBuild } from '@mabelguide/sdk';
import { makeRelease } from '../testing/plugin-release.js';
import { keptBuilds } from './kept-builds.js';

const PROGRAM: GameBuild = { id: 'aaaa', name: 'game', kind: 'program' };
const IMAGE: GameBuild = { id: 'CZLE.2', name: 'ZELDA', kind: 'image', sha1: 'c'.repeat(40) };
const manifestOf = (builds: GameBuild[], games = ['g']) => makeRelease({ builds, games }).manifest;

describe('keptBuilds', () => {
    it('SETTINGS-906: only a build both versions list, as the same kind, is kept', () => {
        const before = manifestOf([PROGRAM, IMAGE]);
        expect(keptBuilds(before, manifestOf([PROGRAM]))).toEqual([
            { gameId: 'g', buildId: PROGRAM.id },
        ]);
        expect(keptBuilds(before, manifestOf([PROGRAM, { ...PROGRAM, id: IMAGE.id }]))).toEqual([
            { gameId: 'g', buildId: PROGRAM.id },
        ]);
        expect(keptBuilds(before, manifestOf([PROGRAM, IMAGE]))).toHaveLength(2);
        expect(keptBuilds(before, manifestOf([PROGRAM, { ...IMAGE, name: 'ZELDA 2' }]))).toEqual([
            { gameId: 'g', buildId: PROGRAM.id },
            { gameId: 'g', buildId: IMAGE.id },
        ]);
    });

    it('SETTINGS-906: a build the version before did not list is not kept', () => {
        expect(keptBuilds(manifestOf([PROGRAM]), manifestOf([PROGRAM, IMAGE]))).toEqual([
            { gameId: 'g', buildId: PROGRAM.id },
        ]);
    });

    it('SETTINGS-906: the same id under another game is another build', () => {
        expect(keptBuilds(manifestOf([PROGRAM], ['g']), manifestOf([PROGRAM], ['h']))).toEqual([]);
    });

    it('SETTINGS-906: with no version before to read, nothing is kept', () => {
        expect(keptBuilds(undefined, manifestOf([PROGRAM, IMAGE]))).toEqual([]);
    });
});
