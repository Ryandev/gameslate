import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameOf } from './unread-run.js';

/* PLUGINLOAD-41, OSDIR-06: where Mabel can't read, `mabel run` starts the player's game all the same. */

const CAN_READ = { ipcPathProblem: null };
const TOO_LONG = { ipcPathProblem: 'the socket path is 140 bytes, past the 107' };
const GOOD_NODE = '24.24.0';
const OLD_NODE = '22.14.0';

let dir = '';
const said: unknown[] = [];
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-unread-run-'));
    said.length = 0;
    vi.spyOn(console, 'error').mockImplementation(line => void said.push(line));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

/* a process starts one game, so each test has the modules anew */
const fresh = async () => {
    vi.resetModules();
    const { runAfterFailure, runUnread } = await import('./unread-run.js');
    const { startGame } = await import('../attach/start-game.js');
    return { runAfterFailure, runUnread, startGame };
};

/* a stand-in game: it writes what it was given, and ends with 7 */
const GAME = `require('fs').writeFileSync(process.argv[1], [process.env.MABEL_WRAPPED, ...process.argv.slice(2)].join(' ')); process.exit(7)`;
const ranWith = (): string | null => {
    const file = path.join(dir, 'ran');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};
const line = () => [
    ...['run', '--', process.execPath, '-e', GAME],
    ...[path.join(dir, 'ran'), 'game.z64'],
];

describe('mabel run where Mabel can’t read', { timeout: 30_000 }, () => {
    it('PLUGINLOAD-41: on a Node too old, the game runs with its arguments, and its exit code is the command’s', async () => {
        const { runUnread } = await fresh();
        expect(await runUnread(line(), CAN_READ, OLD_NODE)).toBe(7);
        expect(ranWith()).toBe('1 game.z64');
        /* the one line was said as Mabel was loaded */
        expect(said).toEqual([]);
    });

    it('OSDIR-06: with a socket path too long, it says so and the game runs', async () => {
        const { runUnread } = await fresh();
        expect(await runUnread(line(), TOO_LONG, GOOD_NODE)).toBe(7);
        expect(ranWith()).toBe('1 game.z64');
        expect(said).toEqual([TOO_LONG.ipcPathProblem]);
    });

    it('where it can read, the wrapper starts the game, not this', async () => {
        const { runUnread } = await fresh();
        expect(await runUnread(line(), CAN_READ, GOOD_NODE)).toBeNull();
        expect(ranWith()).toBeNull();
    });

    it('a game that isn’t there is said, with the exit code a shell gives', async () => {
        const { runUnread } = await fresh();
        const gone = path.join(dir, 'gone');
        expect(await runUnread(['run', '--', gone], CAN_READ, OLD_NODE)).toBe(127);
        expect(said).toEqual([`mabel run: Couldn't find ${gone}.`]);
    });

    it('with no game to start, the wrapper says how it is used', async () => {
        const { runUnread } = await fresh();
        expect(await runUnread(['run', '--'], TOO_LONG, OLD_NODE)).toBeNull();
        expect(said).toEqual([]);
    });
});

describe('mabel run when Mabel itself fails', { timeout: 30_000 }, () => {
    const broken = new Error('no such thing\n    and a second line');

    it('PLUGINLOAD-42: before the game has started, one line says why and it starts', async () => {
        const { runAfterFailure } = await fresh();
        expect(await runAfterFailure(line(), broken, () => '~/.local/bin/mabel')).toBe(7);
        expect(ranWith()).toBe('1 game.z64');
        expect(said).toEqual([
            'mabel run: something in Mabel failed, so it may not read this game: no such thing',
        ]);
    });

    it('PLUGINLOAD-42: once it has started it is never started again, and its end is waited for', async () => {
        const { runAfterFailure, startGame } = await fresh();
        const other = path.join(dir, 'other');
        const wait = `setTimeout(() => { require('fs').writeFileSync(process.argv[1], ''); process.exit(5) }, 300)`;
        void startGame(process.execPath, ['-e', wait, other]);
        expect(await runAfterFailure(line(), broken, () => '~/.local/bin/mabel')).toBe(5);
        expect(fs.existsSync(other)).toBe(true);
        expect(ranWith()).toBeNull();
        /* a second failure says nothing more */
        expect(await runAfterFailure(line(), broken, () => '~/.local/bin/mabel')).toBe(5);
        expect(said).toEqual([
            'mabel run: something in Mabel failed, so it may not read this game: no such thing',
        ]);
    });

    it('PLUGINLOAD-42: no game named says how it is used; another command’s failure stands', async () => {
        const { runAfterFailure } = await fresh();
        const command = () => '~/.local/bin/mabel';
        expect(await runAfterFailure(['run', '--'], broken, command)).toBe(2);
        expect(said).toEqual(['Usage: ~/.local/bin/mabel run -- <executable> [args...]']);
        said.length = 0;
        expect(await runAfterFailure(['extract-assets', 'x'], broken, command)).toBeNull();
        expect(said).toEqual([]);
    });
});

describe('the game in `run -- <game>`', () => {
    it.each([
        [
            ['run', '--', 'emu', 'a'],
            ['emu', 'a'],
        ],
        [
            ['run', 'emu', 'a'],
            ['emu', 'a'],
        ],
        [
            ['run', '--', 'emu', '--', 'a'],
            ['emu', '--', 'a'],
        ],
        [['run'], []],
    ])('%j', (args, game) => {
        expect(gameOf(args)).toEqual(game);
    });
});
