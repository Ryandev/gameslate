import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { PluginFactsSchema, SOURCE_FACTS_LIMITS, SourceFactsSchema } from '../index.js';
import { describedProblem, factsProblem } from './described-problem.js';
import { loadQuickJs, PluginSandbox } from './live-sandbox.js';

/*
 * The limits in the schema (plugin-games.md, the fifth criterion of the facts; the check against
 * every pinned plugin waits for the manifest's facts), and the step before opening games on
 * demand: what a source says of itself is one type, filled from `describe` for now, and refused
 * loudly when it doesn't fit.
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const wire = (over: Record<string, unknown> = {}) => ({
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: [['abc', { region: 'any' }]],
    executableHints: ['game.exe'],
    ...over,
});

const guestDescribing = (sources: unknown[]) => `
    globalThis.__gs = {
        describe: () => ${JSON.stringify(JSON.stringify({ id: 'demo', packs: [], sources }))},
    };
`;

const moduleOf = (sources: unknown[]) => {
    const sandbox = new PluginSandbox(quickJs, guestDescribing(sources), 'demo', {
        log: () => undefined,
    });
    try {
        return sandbox.module(sandbox.describe());
    } finally {
        sandbox.dispose();
    }
};

describe('facts of a source', () => {
    it('are what its describe said, with the builds as a map and no code', () => {
        const described = wire({
            wrapperMayOmit: { counters: ['c'] },
            unsupportedExecutables: [{ executable: 'a.exe', reason: 'closed' }],
        });
        const facts = SourceFactsSchema.parse(described);
        expect(facts.supportedBuildIds.get('abc')).toEqual({ region: 'any' });
        expect('createSession' in facts).toBe(false);

        const [source] = moduleOf([described]).sources;
        expect(source).toMatchObject({ ...facts });
        expect(source?.supportedBuildIds.get('abc')).toEqual({ region: 'any' });
    });

    it('that do not fit what describe may say are refused at the load', () => {
        const longReason = wire({
            unsupportedExecutables: [
                { executable: 'a.exe', reason: 'x'.repeat(SOURCE_FACTS_LIMITS.reasonChars + 1) },
            ],
        });
        expect(factsProblem([longReason])).toMatch(/at 0\.unsupportedExecutables\.0\.reason/);
        expect(factsProblem([wire({ executableHints: [3] })])).toMatch(/executableHints/);
        expect(factsProblem([wire()])).toBeNull();
    });

    it('are refused as a problem string the plugin cannot write into', () => {
        const hostile = wire({
            gameId: 'SECRET-TOKEN',
            unsupportedExecutables: [{ executable: 'a.exe', reason: 'x'.repeat(301) }],
        });
        const said = factsProblem([hostile]);
        expect(said).toMatch(/limits or malformed/);
        expect(said).not.toContain('SECRET-TOKEN');
        const crowd = Array.from({ length: 21 }, () => wire({ gameId: 'SECRET-TOKEN' }));
        expect(factsProblem(crowd)).not.toContain('SECRET-TOKEN');
        expect(factsProblem(crowd)).toMatch(/too many sources/);
    });

    it('count characters, not UTF-16 units, and hold hints to a most', () => {
        const L = SOURCE_FACTS_LIMITS;
        const ok = (over: Record<string, unknown>) =>
            SourceFactsSchema.safeParse(wire(over)).success;
        const emoji = (n: number) => '😀'.repeat(n);
        const reasoned = (n: number) => [{ executable: 'a', reason: emoji(n) }];
        expect(ok({ unsupportedExecutables: reasoned(L.reasonChars) })).toBe(true);
        expect(ok({ unsupportedExecutables: reasoned(L.reasonChars + 1) })).toBe(false);
        expect(ok({ executableHints: [emoji(L.programChars)] })).toBe(true);
        expect(ok({ executableHints: [emoji(L.programChars + 1)] })).toBe(false);
        const hints = (n: number) => Array.from({ length: n }, () => 'a.exe');
        expect(ok({ executableHints: hints(L.hintsPerSource) })).toBe(true);
        expect(ok({ executableHints: hints(L.hintsPerSource + 1) })).toBe(false);
    });

    it('are checked where the plugin is judged, so the load refuses and does not throw', () => {
        const manifest = {
            id: 'demo',
            games: [{ id: 'g', builds: [{ id: 'abc' }] }],
        };
        const described = (sources: unknown[]) => ({ id: 'demo', packs: [], sources });
        const problem = describedProblem(
            manifest as never,
            described([wire({ executableHints: [3] })]) as never,
        );
        expect(problem).toMatch(/^its facts are over their limits or malformed/);
        expect(describedProblem(manifest as never, described([wire()]) as never)).toBeNull();
    });

    it('hold at their most and are refused one past it', () => {
        const entry = (n: number, over = {}) => ({
            executable: 'e'.repeat(n),
            reason: 'r',
            ...over,
        });
        const L = SOURCE_FACTS_LIMITS;
        const ok = (over: Record<string, unknown>) =>
            SourceFactsSchema.safeParse(wire(over)).success;
        expect(ok({ unsupportedExecutables: [entry(L.programChars)] })).toBe(true);
        expect(ok({ unsupportedExecutables: [entry(L.programChars + 1)] })).toBe(false);
        const reasoned = (n: number) => [entry(1, { reason: 'r'.repeat(n) })];
        expect(ok({ unsupportedExecutables: reasoned(L.reasonChars) })).toBe(true);
        expect(ok({ unsupportedExecutables: reasoned(L.reasonChars + 1) })).toBe(false);
        const many = (n: number) => Array.from({ length: n }, () => entry(1));
        expect(ok({ unsupportedExecutables: many(L.unsupportedExecutablesPerSource) })).toBe(true);
        expect(ok({ unsupportedExecutables: many(L.unsupportedExecutablesPerSource + 1) })).toBe(
            false,
        );
    });

    it('of a plugin hold at most 100 games and 20 sources for a game', () => {
        const L = SOURCE_FACTS_LIMITS;
        const games = (n: number) => Array.from({ length: n }, (_, i) => wire({ gameId: `g${i}` }));
        const sourcesOf = (n: number) => Array.from({ length: n }, () => wire());
        expect(PluginFactsSchema.safeParse(games(L.gamesPerPlugin)).success).toBe(true);
        expect(PluginFactsSchema.safeParse(games(L.gamesPerPlugin + 1)).success).toBe(false);
        expect(PluginFactsSchema.safeParse(sourcesOf(L.sourcesPerGame)).success).toBe(true);
        expect(PluginFactsSchema.safeParse(sourcesOf(L.sourcesPerGame + 1)).success).toBe(false);
        expect(factsProblem(sourcesOf(L.sourcesPerGame + 1))).toMatch(/too many sources/);
    });
});
