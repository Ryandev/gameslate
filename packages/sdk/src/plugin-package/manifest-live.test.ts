import { describe, expect, it } from 'vitest';
import { SDK_API } from './manifest.js';
import { LIVE_FILES_SDK } from './live-file-problems.js';
import { PluginManifestSchema } from './manifest-schema.js';
import { minSdkProblemOfRaw } from './min-sdk-schema.js';

/*
 * A manifest has either `code` for every game, or a `live` file for each of them (GAMECODE-01,
 * 03, 04). Each case below bends one thing about a good plugin by game and says why it is refused.
 */

const sha = (c: string) => c.repeat(64);

function liveOf(id: string, file: string, gameId = id) {
    return {
        file,
        sha256: sha('a'),
        sources: [
            {
                gameId,
                stateSchemaVersion: 2,
                capabilities: [],
                supportedBuildIds: [['abc', { region: 'us' }]],
                executableHints: [],
            },
        ],
        pinCategories: [],
    };
}

const game = (id: string, live?: ReturnType<typeof liveOf>) => ({
    id,
    title: id,
    builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
    ...(live ? { live } : {}),
});

const byGame = (over: Record<string, unknown> = {}) => ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    sdkApi: SDK_API,
    minSdk: LIVE_FILES_SDK,
    games: [game('a', liveOf('a', 'a.js')), game('b', liveOf('b', 'b.js'))],
    ...over,
});

const oneFile = (over: Record<string, unknown> = {}) => ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    sdkApi: SDK_API,
    code: { file: 'live.js', sha256: sha('b') },
    games: [game('a'), game('b')],
    ...over,
});

const reasons = (raw: unknown): string[] | null => {
    const r = PluginManifestSchema.safeParse(raw);
    return r.success ? null : r.error.issues.map(i => i.message);
};

describe('GAMECODE-01: a manifest has code, or a live file for every game', () => {
    it('GAMECODE-01: a plugin by game and a one-file plugin both pass', () => {
        expect(reasons(byGame())).toBeNull();
        expect(reasons(oneFile())).toBeNull();
    });

    it.each<[string, unknown, RegExp]>([
        [
            'code beside a live file',
            oneFile({ games: [game('a', liveOf('a', 'a.js')), game('b')], minSdk: LIVE_FILES_SDK }),
            /a has a live file beside the plugin's code/,
        ],
        [
            'neither code nor live',
            byGame({ games: [game('a', liveOf('a', 'a.js')), game('b')] }),
            /b has no live file, and the plugin has no code/,
        ],
        [
            'no code and no live at all',
            byGame({ games: [game('a'), game('b')] }),
            /a has no live file, and the plugin has no code/,
        ],
        [
            'a live file with a key it does not know',
            byGame({
                games: [
                    game('a', { ...liveOf('a', 'a.js'), extra: 1 } as ReturnType<typeof liveOf>),
                    game('b', liveOf('b', 'b.js')),
                ],
            }),
            /./,
        ],
        [
            'a live file with no facts',
            byGame({
                games: [
                    game('a', { file: 'a.js', sha256: sha('a') } as ReturnType<typeof liveOf>),
                    game('b', liveOf('b', 'b.js')),
                ],
            }),
            /./,
        ],
        [
            'a live file whose sources are for another game',
            byGame({
                games: [game('a', liveOf('a', 'a.js', 'b')), game('b', liveOf('b', 'b.js'))],
            }),
            /a's live file has sources for another game/,
        ],
        [
            'a live file with a hash that is not a sha256',
            byGame({
                games: [
                    game('a', { ...liveOf('a', 'a.js'), sha256: 'nope' }),
                    game('b', liveOf('b', 'b.js')),
                ],
            }),
            /sha256/,
        ],
    ])('GAMECODE-01: refuses %s', (_name, raw, reason) => {
        const found = reasons(raw);
        expect(found).not.toBeNull();
        expect(
            found?.some(m => reason.test(m)),
            JSON.stringify(found),
        ).toBe(true);
    });
});

describe('GAMECODE-03: a live file is a plain name, and no two games share one', () => {
    it.each<[string, string, string, RegExp]>([
        ['letter case ignored', 'A.js', 'a.js', /b and a name one live file/],
        ['the same name', 'a.js', 'a.js', /b and a name one live file/],
    ])(
        'GAMECODE-03: two games with the same file (%s) are refused',
        (_n, first, second, reason) => {
            const found = reasons(
                byGame({
                    games: [game('a', liveOf('a', second)), game('b', liveOf('b', first))],
                }),
            );
            expect(
                found?.some(m => reason.test(m)),
                JSON.stringify(found),
            ).toBe(true);
        },
    );

    it('GAMECODE-03: a path out of the plugin folder is no file name', () => {
        const found = reasons(
            byGame({ games: [game('a', liveOf('a', '../a.js')), game('b', liveOf('b', 'b.js'))] }),
        );
        expect(found?.some(m => /plain file name/.test(m))).toBe(true);
    });

    it.each<[string, Record<string, unknown>, RegExp]>([
        [
            "the plugin's asset code",
            { assets: { file: 'Assets.js', sha256: sha('c') } },
            /a's live file is also the plugin's asset code/,
        ],
        [
            'a WebAssembly module',
            { wasm: [{ file: 'A.wasm', sha256: sha('c') }] },
            /a's live file is also a WebAssembly module/,
        ],
    ])('GAMECODE-03: a live file named like %s is refused', (_n, extra, reason) => {
        const file = 'assets' in extra ? 'assets.js' : 'a.wasm';
        const found = reasons(
            byGame({
                ...extra,
                games: [game('a', liveOf('a', file)), game('b', liveOf('b', 'b.js'))],
            }),
        );
        expect(
            found?.some(m => reason.test(m)),
            JSON.stringify(found),
        ).toBe(true);
    });
});

describe('GAMECODE-04: a plugin by game says the sdk that opens it', () => {
    it('GAMECODE-04: no minSdk is refused, naming the sdk', () => {
        const { minSdk: _gone, ...without } = byGame();
        const found = reasons(without);
        expect(found?.some(m => m.includes(`minSdk ${LIVE_FILES_SDK}`))).toBe(true);
    });

    it('GAMECODE-04: an older minSdk is refused', () => {
        expect(reasons(byGame({ minSdk: '0.61.0' }))?.some(m => /needs minSdk/.test(m))).toBe(true);
    });

    it('GAMECODE-04: the first sdk that opens such files passes, and a later one too', () => {
        expect(reasons(byGame({ minSdk: LIVE_FILES_SDK }))).toBeNull();
        expect(reasons(byGame({ minSdk: '0.99.0' }))).toBeNull();
    });

    it('GAMECODE-04: a core from before says "needs a newer Mabel" and not the schema\'s words', () => {
        /* an older core never reads `live`: its minSdk check runs on the raw file, before its schema */
        const older = '0.61.0';
        const problem = minSdkProblemOfRaw(byGame(), older);
        expect(problem).toMatch(/needs a newer Mabel/);
        expect(problem).toContain(LIVE_FILES_SDK);
    });

    it('GAMECODE-04: a one-file plugin needs no such sdk', () => {
        expect(reasons(oneFile())).toBeNull();
    });
});
