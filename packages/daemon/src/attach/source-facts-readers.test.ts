import { SourceFactsSchema, type SourceFacts } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { isHinted, neverReadRefusal } from './never-read.js';
import { knownUnsupported, matchElfProgram } from './process-match.js';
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

describe('the readers of a running game', () => {
    it('work from facts alone: a hand-made value, no sandbox', () => {
        const hinting = facts({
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
        expect(knownUnsupported([parsed], 'old.exe')).toBe('Closed source.');
    });
});

describe('GAMECODE-06: a plugin calling a program unsupported', () => {
    const refuses = owned('refuser', {
        gameId: 'r',
        unsupportedExecutables: [{ executable: 'shared.exe', reason: 'Closed source.' }],
    });
    const reads = owned('reader', { gameId: 'x', executableHints: ['shared.exe'] });

    it('is ignored for a program another loaded plugin reads, in both orders', () => {
        expect(knownUnsupported([refuses, reads], 'shared.exe')).toBeUndefined();
        expect(knownUnsupported([reads, refuses], 'shared.exe')).toBeUndefined();
    });

    it('is ignored when the process is matched, too', () => {
        const matchWith = (plugins: readonly PinnedSource[]) =>
            matchElfProgram('/g/shared.exe', () => null, plugins, {
                platforms: [],
                gameCode: () => ({ kind: 'none' }),
            });
        const pinned = (s: ReturnType<typeof owned>): PinnedSource => ({
            ...s,
            createSession: () => null,
            pins: new Map(),
        });
        expect(matchWith([pinned(refuses), pinned(reads)])).toBeNull();
        expect(matchWith([pinned(reads), pinned(refuses)])).toBeNull();
        expect(matchWith([pinned(refuses)])).toEqual({ unsupportedDetail: 'Closed source.' });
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

    it('treats sources with no plugin id as one plugin, so a hint among them silences nothing', () => {
        const anon = (over: Partial<SourceFacts>) => facts({ gameId: 'a', ...over });
        const refusing = anon({
            unsupportedExecutables: [{ executable: 'shared.exe', reason: 'Closed source.' }],
        });
        const hinting = anon({ executableHints: ['shared.exe'] });
        expect(knownUnsupported([refusing, hinting], 'shared.exe')).toBe('Closed source.');
    });

    it("still holds for the plugin's own program, and for another plugin that names none", () => {
        const bystander = owned('bystander', { gameId: 'b', executableHints: ['other.exe'] });
        expect(knownUnsupported([refuses, bystander], 'shared.exe')).toBe('Closed source.');
        const selfHinted = owned('refuser', {
            executableHints: ['shared.exe'],
            unsupportedExecutables: [{ executable: 'shared.exe', reason: 'Old build.' }],
        });
        expect(knownUnsupported([selfHinted], 'shared.exe')).toBe('Old build.');
    });
});
