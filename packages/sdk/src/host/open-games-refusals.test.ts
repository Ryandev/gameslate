import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadQuickJs } from './live-sandbox.js';
import { OPEN_RETRY_MS, OpenGames } from './open-games.js';
import { byGamePlugin } from './testing/by-game-plugin.js';

/*
 * A refused open is the game's refusal, whatever its file did (GAMECODE-25): it is answered,
 * never thrown out of the reader's tick; the cause is logged on the PC and in no answer; it is
 * remembered by game and file, with a wait before the next try (GAMECODE-26); and the two
 * refusals that pass (two games being read, an open that ran over its time) are marked, so no
 * one keeps them (GAMECODE-27).
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const describedAs = (text: string) => `globalThis.__gs = { describe: () => ${text} };\n`;
const BAD_FILES: Array<[string, string]> = [
    ['exposes no __gs', 'var nothing = 1;\n'],
    ['describes with no text', describedAs('5')],
    ['describes with bad JSON', describedAs('"not json"')],
    ['describes what fails the schema', describedAs('JSON.stringify({ id: "p", packs: 3 })')],
];
const THROWS = 'throw new Error("this file fails as it runs");\n';

function gamesOf(code: Record<string, string | undefined>, now: () => number = () => 0) {
    const files = Object.fromEntries(
        Object.entries(code).map(([id, text]) => [id, text === undefined ? {} : { code: text }]),
    );
    const { dir, manifest } = byGamePlugin(files);
    const lines: string[] = [];
    const games = new OpenGames(quickJs, { dir, manifest }, { log: l => lines.push(l), now });
    return { games, lines };
}

describe('GAMECODE-25: any error from a game file is the refusal of that game', () => {
    it.each(BAD_FILES)('GAMECODE-25: a file that %s is refused, not thrown', (_name, text) => {
        const { games, lines } = gamesOf({ a: text });
        expect(games.open('a')).toBe('a: its file failed as it was run');
        /* the cause is in the PC's log, and in no answer */
        expect(lines.join('\n')).toMatch(/p: a failed to open/);
        games.dispose();
    });
});

describe('GAMECODE-26: a failed open is remembered, with a wait before the next try', () => {
    it('GAMECODE-26: a file that fails is run once in ten asks, and again after the wait', () => {
        let clock = 0;
        const { games } = gamesOf({ a: THROWS }, () => clock);
        const runtimes = vi.spyOn(quickJs, 'newRuntime');
        for (let i = 0; i < 10; i++) games.open('a');
        expect(runtimes).toHaveBeenCalledTimes(1);
        clock = OPEN_RETRY_MS - 1;
        games.open('a');
        expect(runtimes).toHaveBeenCalledTimes(1);
        clock = OPEN_RETRY_MS;
        games.open('a');
        expect(runtimes).toHaveBeenCalledTimes(2);
        runtimes.mockRestore();
    });

    it('GAMECODE-26: another game of the plugin opens while one waits', () => {
        const { games } = gamesOf({ a: THROWS, b: undefined });
        games.open('a');
        expect(typeof games.open('b')).toBe('object');
        games.dispose();
    });
});

describe('GAMECODE-27: a refusal that passes is marked, and kept by no one', () => {
    it('GAMECODE-27: two games being read: a third is refused as passing, and opens once one is let go', () => {
        const { games } = gamesOf({ a: undefined, b: undefined, c: undefined });
        games.open('a');
        games.open('b');
        const release = [games.hold('a'), games.hold('b')];
        expect(games.attempt('c')).toMatchObject({
            reason: expect.stringMatching(/two games/),
            passing: true,
        });
        for (const r of release) r();
        expect(typeof games.open('c')).toBe('object');
        games.dispose();
    });

    it('GAMECODE-27: an open that ran over its time is passing', () => {
        const spin = describedAs('(() => { for (;;) {} })()');
        let clock = 0;
        /* a clock that jumps on every read: the open runs over its time */
        const { games } = gamesOf({ a: spin }, () => (clock += 1e6));
        expect(games.attempt('a')).toMatchObject({ passing: true });
        games.dispose();
    });

    it('GAMECODE-27: a file that fails for good is not passing', () => {
        const { games } = gamesOf({ a: THROWS });
        expect(games.attempt('a')).toMatchObject({ passing: false });
    });
});
