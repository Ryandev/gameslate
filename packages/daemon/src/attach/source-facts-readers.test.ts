import { SourceFactsSchema, type SourceFacts } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { isHinted, neverReadRefusal } from './never-read.js';
import { knownUnsupported, matchElfProgram, matchPeImages } from './process-match.js';
import type { PinnedSource } from '../config/build-pins.js';

/* a source's facts made by hand: no plugin, no sandbox, no session */
const facts = (over: Partial<SourceFacts> = {}): SourceFacts => ({
    gameId: 'g',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: [],
    ...over,
});
const owned = (pluginId: string, over: Partial<SourceFacts> = {}) => ({
    ...facts(over),
    pluginId,
});
const BUILDS = new Map([['B.1', { region: 'us' }]]);
const pinnedOf = (s: ReturnType<typeof owned>): PinnedSource => ({
    ...s,
    createSession: () => null,
    pins: new Map(),
});
const run = (plugins: readonly PinnedSource[], buildId: string | null = null) =>
    matchElfProgram('/g/shared.exe', () => buildId, plugins, {
        platforms: [],
        gameCode: () => ({ kind: 'none' }),
    });

describe('the readers of a running game', () => {
    it('work from facts alone: a hand-made value, no sandbox', () => {
        const hinting = owned('h', {
            executableHints: ['Doom.exe'],
            unsupportedExecutables: [{ executable: 'old.exe', reason: 'Closed source.' }],
        });
        expect(isHinted(hinting, 'doom.EXE')).toBe(true);
        expect(knownUnsupported([hinting], 'OLD.exe')).toBe('Closed source.');
        expect(neverReadRefusal(['chrome'], [hinting])).toEqual({ refused: true });
    });

    it('take facts from what describe said, once checked', () => {
        const parsed = SourceFactsSchema.parse({
            gameId: 'g',
            stateSchemaVersion: 1,
            capabilities: [],
            supportedBuildIds: [],
            executableHints: [],
            unsupportedExecutables: [{ executable: 'old.exe', reason: 'Closed source.' }],
        });
        expect(knownUnsupported([{ ...parsed, pluginId: 'p' }], 'old.exe')).toBe('Closed source.');
    });
});

describe('GAMECODE-06: a plugin calling a program unsupported', () => {
    const refuses = owned('refuser', {
        gameId: 'r',
        unsupportedExecutables: [{ executable: 'shared.exe', reason: 'Closed source.' }],
    });
    const reads = owned('reader', {
        gameId: 'x',
        executableHints: ['shared.exe'],
        supportedBuildIds: BUILDS,
    });
    const hintsOnly = owned('hinter', { gameId: 'h', executableHints: ['shared.exe'] });

    it('is ignored for a program another loaded plugin reads (names it, has builds), in both orders', () => {
        expect(knownUnsupported([refuses, reads], 'shared.exe')).toBeUndefined();
        expect(knownUnsupported([reads, refuses], 'shared.exe')).toBeUndefined();
    });

    it('is ignored when the process is matched, too', () => {
        expect(run([pinnedOf(refuses), pinnedOf(reads)])).toBeNull();
        expect(run([pinnedOf(reads), pinnedOf(refuses)])).toBeNull();
        expect(run([pinnedOf(refuses)])).toEqual({ unsupportedDetail: 'Closed source.' });
    });

    it('stands when the only other plugin naming the program has no builds, in both orders', () => {
        expect(knownUnsupported([refuses, hintsOnly], 'shared.exe')).toBe('Closed source.');
        expect(knownUnsupported([hintsOnly, refuses], 'shared.exe')).toBe('Closed source.');
        const stands = { unsupportedDetail: 'Closed source.' };
        expect(run([pinnedOf(refuses), pinnedOf(hintsOnly)])).toEqual(stands);
        expect(run([pinnedOf(hintsOnly), pinnedOf(refuses)])).toEqual(stands);
    });

    it('does not credit a game with no builds with an unverified Windows version either', () => {
        const images = [{ exePath: '/g/shared.exe', pe: { buildId: 'PE-1' } }];
        const program = { platforms: [], gameCode: () => ({ kind: 'none' as const }) };
        expect(matchPeImages(images, [pinnedOf(hintsOnly)], program)).toEqual({});
        expect(matchPeImages(images, [pinnedOf(reads)], program)).toEqual({
            unsupportedDetail: 'shared.exe (PE buildId PE-1 not in verified offset table)',
            unsupportedVersion: { gameId: 'x', buildId: 'PE-1', system: 'Windows' },
        });
    });

    it('does not credit a game with no builds with an unverified version of its program', () => {
        expect(run([pinnedOf(hintsOnly)], 'ELF-1')).toBeNull();
        expect(run([pinnedOf(reads)], 'ELF-1')).toEqual({
            unsupportedDetail: 'shared.exe (buildId ELF-1 not in verified offset table)',
            unsupportedVersion: { gameId: 'x', buildId: 'ELF-1', system: 'Linux' },
        });
    });

    it('asks no other plugin about a program nobody refuses', () => {
        let looked = 0;
        const watched = (id: string) => ({
            ...owned(id, { gameId: id }),
            get executableHints() {
                looked++;
                return ['x.exe'];
            },
        });
        const many = Array.from({ length: 30 }, (_, i) => watched(`p${i}`));
        expect(knownUnsupported(many, 'shared.exe')).toBeUndefined();
        expect(looked).toBe(0);
    });

    it("still holds for the plugin's own program, and for another plugin that names none", () => {
        const bystander = owned('bystander', { gameId: 'b', executableHints: ['other.exe'] });
        expect(knownUnsupported([refuses, bystander], 'shared.exe')).toBe('Closed source.');
        const selfHinted = owned('refuser', {
            supportedBuildIds: BUILDS,
            executableHints: ['shared.exe'],
            unsupportedExecutables: [{ executable: 'shared.exe', reason: 'Old build.' }],
        });
        expect(knownUnsupported([selfHinted], 'shared.exe')).toBe('Old build.');
    });
});
