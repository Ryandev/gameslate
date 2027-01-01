import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PluginManifest } from '../plugin-package/manifest-schema.js';
import type { ProblemRecord } from '../problems-schema.js';
import { inspectPlugin, type InspectedPlugin } from './inspect.js';
import { loadQuickJs } from './live-sandbox.js';
import { sourcesByGame } from './by-game-sources.js';
import { MAX_OPEN_GAMES, OpenGames } from './open-games.js';
import { byGamePlugin, describing } from './testing/by-game-plugin.js';

/*
 * A plugin by game: it loads with none of its code run (GAMECODE-07), opens at most two games
 * at a time (GAMECODE-19), and a fault in a game is recorded under the game's id (GAMECODE-21).
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const quiet = { coreVersion: '1.0.0', log: () => undefined, now: () => 0 };

function inspected(dir: string, manifest: PluginManifest): InspectedPlugin {
    const result = inspectPlugin(quickJs, dir, manifest, quiet);
    if (typeof result === 'string') throw new Error(result);
    return result;
}

const THROWS = 'throw new Error("this file fails as it runs");\n';

describe('GAMECODE-07: starting a plugin by game runs none of its code', () => {
    it('GAMECODE-07: a game whose file throws as it is run loads, and its other games open', () => {
        const { dir, manifest } = byGamePlugin({ a: { code: THROWS }, b: {} });
        const runtimes = vi.spyOn(quickJs, 'newRuntime');
        const plugin = inspected(dir, manifest);
        expect(runtimes).not.toHaveBeenCalled();
        const { byGame } = plugin;
        if (!byGame) throw new Error('not loaded by game');
        expect(plugin.live.sources.map(s => s.gameId)).toEqual(['a', 'b']);
        expect(typeof byGame.games.open('a')).toBe('string');
        expect(typeof byGame.games.open('b')).toBe('object');
        runtimes.mockRestore();
        plugin.dispose();
    });

    it('GAMECODE-07: the games listed are the same with one game and with sixty', () => {
        const ids = Array.from({ length: 60 }, (_, i) => `g${i}`);
        const runtimes = vi.spyOn(quickJs, 'newRuntime');
        for (const count of [1, 60]) {
            const { dir, manifest } = byGamePlugin(
                Object.fromEntries(ids.slice(0, count).map(id => [id, {}])),
            );
            const plugin = inspected(dir, manifest);
            expect(plugin.live.sources.map(s => s.gameId)).toEqual(ids.slice(0, count));
            plugin.dispose();
        }
        expect(runtimes).not.toHaveBeenCalled();
        runtimes.mockRestore();
    });

    it("GAMECODE-07: a game's file that doesn't match its hash refuses the plugin at its start", () => {
        const { dir, manifest } = byGamePlugin({ a: {}, b: {} });
        fs.writeFileSync(path.join(dir, 'b.js'), describing('p', 'a'));
        const result = inspectPlugin(quickJs, dir, manifest, quiet);
        expect(result).toMatch(/^b: b\.js doesn't match its hash/);
    });

    it("GAMECODE-07: a source reading a build its game doesn't list refuses the plugin at its start", () => {
        const { dir, manifest } = byGamePlugin({ a: {} });
        const [first] = manifest.games;
        if (first === undefined) throw new Error('no game');
        const builds = [{ id: 'other', name: 'other.exe', kind: 'program' as const }];
        const unlisted = { ...manifest, games: [{ ...first, builds }] };
        expect(inspectPlugin(quickJs, dir, unlisted, quiet)).toMatch(
            /builds its manifest doesn't list/,
        );
    });
});

/* literal, so a limit raised in the code can't raise the test with it */
const MB = 1024 * 1024;

/* a file that holds this many bytes of text as it loads */
const holding = (bytes: number, pluginId: string, gameId: string) =>
    `globalThis.big = 'x'.repeat(${bytes});\n${describing(pluginId, gameId)}`;

describe('GAMECODE-19: a plugin gets two open games, 16 MB each', () => {
    const opens = (
        games: Record<string, { code?: string }>,
        log: (line: string) => void = () => undefined,
    ) => {
        const { dir, manifest } = byGamePlugin(games);
        return new OpenGames(quickJs, { dir, manifest }, { log, now: () => 0 });
    };

    it('GAMECODE-19: a third game closes the one used longest ago', () => {
        const games = opens({ a: {}, b: {}, c: {} });
        expect(typeof games.open('a')).toBe('object');
        expect(typeof games.open('b')).toBe('object');
        /* a is asked for again, so b is the one used longest ago */
        games.open('a');
        expect(typeof games.open('c')).toBe('object');
        expect(games.openIds().sort()).toEqual(['a', 'c']);
        games.dispose();
    });

    it('GAMECODE-19: a game being read is never the one closed for a third', () => {
        const games = opens({ a: {}, b: {}, c: {} });
        games.open('a');
        const release = games.hold('a');
        games.open('b');
        games.open('c');
        expect(games.openIds().sort()).toEqual(['a', 'c']);
        release();
        games.dispose();
    });

    it('GAMECODE-19: with two being read a third is not opened, and the log says why', () => {
        const lines: string[] = [];
        const games = opens({ a: {}, b: {}, c: {} }, line => lines.push(line));
        games.open('a');
        games.open('b');
        games.hold('a');
        games.hold('b');
        const third = games.open('c');
        expect(third).toMatch(/^c: not opened, because two games/);
        expect(lines.join('\n')).toMatch(/two games of this plugin are being read/);
        expect(games.openIds().sort()).toEqual(['a', 'b']);
        expect(MAX_OPEN_GAMES).toBe(2);
        games.dispose();
    });

    it('GAMECODE-19: a game that fills its memory at 16 MB is refused, and one under it opens', () => {
        const over = holding(17 * MB, 'p', 'a');
        const under = holding(8 * MB, 'p', 'b');
        const games = opens({ a: { code: over }, b: { code: under } });
        expect(games.open('a')).toMatch(/^a: its file failed as it was run/);
        expect(typeof games.open('b')).toBe('object');
        games.dispose();
    });
});

describe('GAMECODE-19: a game a session reads stays open until it closes', () => {
    const reading = (id: string) =>
        describing('p', id) +
        'globalThis.__gs.createSession = () => true; globalThis.__gs.closeSession = () => {};\n';
    const memory = { buildId: 'abc', commandLine: [], moduleBase: 0n } as never;

    it('GAMECODE-19: a source opens its game and a session holds it against a third', () => {
        const { dir, manifest } = byGamePlugin({
            a: { code: reading('a') },
            b: {},
            c: {},
        });
        const games = new OpenGames(
            quickJs,
            { dir, manifest },
            { log: () => undefined, now: () => 0 },
        );
        const [a] = sourcesByGame(manifest, games);
        expect(a?.open?.()).toBeNull();
        const session = a?.createSession(memory);
        expect(session).not.toBeNull();
        games.open('b');
        games.open('c');
        expect(games.openIds().sort()).toEqual(['a', 'c']);
        session?.close();
        games.open('b');
        expect(games.openIds()).not.toContain('a');
        games.dispose();
    });

    it('GAMECODE-12: a source whose game cannot open says why from open, before any session', () => {
        const { dir, manifest } = byGamePlugin({ a: { code: THROWS } });
        const games = new OpenGames(
            quickJs,
            { dir, manifest },
            { log: () => undefined, now: () => 0 },
        );
        const [a] = sourcesByGame(manifest, games);
        expect(a?.open?.()).toMatch(/^a: /);
        expect(() => a?.createSession(memory)).toThrow(/^a: /);
        games.dispose();
    });
});

describe('GAMECODE-21: a problem record names the game by its manifest id', () => {
    it('GAMECODE-21: a fault in the second of two games is recorded under it, with no file name', () => {
        const failing = `globalThis.__gs = { describe: () => { throw new Error('x'); } };\n`;
        const { dir, manifest } = byGamePlugin({ a: {}, b: { code: failing } });
        const records: ProblemRecord[] = [];
        const games = new OpenGames(
            quickJs,
            { dir, manifest },
            { log: () => undefined, now: () => 0, onProblem: record => records.push(record) },
        );
        expect(typeof games.open('a')).toBe('object');
        expect(typeof games.open('b')).toBe('string');
        const [record, ...more] = records;
        expect(more).toEqual([]);
        expect(record).toMatchObject({ source: 'plugin', problem: { gameId: 'b' } });
        expect(JSON.stringify(record)).not.toContain('b.js');
        games.dispose();
    });
});
