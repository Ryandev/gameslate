import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/* The mabel command as it is installed (deploy/mabel), with its Node or its program gone: for good, or for the
 * moment an update swaps them. `run` is how a console's launcher starts a game (PLUGINLOAD-42). */

const COMMAND = path.resolve(import.meta.dirname, '../deploy/mabel');
const UNREAD = "mabel run: Mabel isn't all there, so this game runs unread.\n";

let home = '';
const dataFile = (name: string) => path.join(home, '.local/share/mabel', name);
const script = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\n${text}\n`, { mode: 0o755 });
};
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-command-'));
    script(dataFile('node/bin/node'), 'echo "node $*"; exit 3');
    fs.writeFileSync(dataFile('mabel.mjs'), '');
    script(path.join(home, 'game'), 'echo "game [$1] [$2] $# $MABEL_WRAPPED"; exit 7');
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const run = (...args: string[]) => {
    const env = { ...process.env, HOME: home, MABEL_WRAPPED: '' };
    const { status, stdout, stderr } = spawnSync('bash', [COMMAND, ...args], {
        encoding: 'utf8',
        env,
    });
    return { status, stdout, stderr };
};
const game = () => path.join(home, 'game');

const GONE: [string, () => void][] = [
    ['its Node is gone', () => fs.rmSync(dataFile('node'), { recursive: true })],
    ['its Node can’t be run', () => fs.chmodSync(dataFile('node/bin/node'), 0o644)],
    ['its program is gone', () => fs.rmSync(dataFile('mabel.mjs'))],
    ['all of it is gone', () => fs.rmSync(dataFile(''), { recursive: true })],
];

describe('the mabel command', { timeout: 60_000 }, () => {
    it('hands everything to Mabel when it is there', () => {
        const { status, stdout } = run('run', '--', game(), 'a b');
        expect(status).toBe(3);
        expect(stdout).toBe(
            `node --max-semi-space-size=4 ${dataFile('mabel.mjs')} run -- ${game()} a b\n`,
        );
    });

    it.each(GONE)('PLUGINLOAD-42: %s: `run` starts the game with its arguments', (_, breakIt) => {
        breakIt();
        const ran = { status: 7, stdout: 'game [a b] [--] 2 1\n', stderr: UNREAD };
        expect(run('run', '--', game(), 'a b', '--')).toEqual(ran);
        expect(run('run', game(), 'a b', 'c')).toEqual({ ...ran, stdout: 'game [a b] [c] 2 1\n' });
    });

    it.each(GONE)('PLUGINLOAD-42: %s: another command, or no game, still fails', (_, breakIt) => {
        breakIt();
        for (const args of [['status'], ['run'], ['run', '--'], []]) {
            const { status, stderr } = run(...args);
            expect(status, args.join(' ')).not.toBe(0);
            expect(stderr).not.toContain('unread');
        }
    });

    it('PLUGINLOAD-42: a Node that can be found and not started: the game runs', () => {
        /* as when an update takes it away just after the look: its interpreter isn't there */
        fs.writeFileSync(dataFile('node/bin/node'), '#!/nowhere/sh\n', { mode: 0o755 });
        const { status, stdout, stderr } = run('run', '--', game(), 'a');
        expect([status, stdout]).toEqual([7, 'game [a] [] 1 1\n']);
        expect(stderr).toContain(UNREAD);
    });

    it('PLUGINLOAD-42: a game that isn’t there ends with the code a shell gives', () => {
        fs.rmSync(dataFile('mabel.mjs'));
        expect(run('run', '--', path.join(home, 'gone')).status).toBe(127);
    });

    it('PLUGINLOAD-42: a game whose name starts with a dash is run, not taken for an option', () => {
        fs.rmSync(dataFile('mabel.mjs'));
        fs.renameSync(game(), path.join(home, '-c'));
        /* found by its name alone, as any command is */
        const { status, stdout } = spawnSync('bash', [COMMAND, 'run', '--', '-c', 'a b'], {
            encoding: 'utf8',
            env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` },
        });
        expect([status, stdout]).toEqual([7, 'game [a b] [] 1 1\n']);
    });

    it('PLUGINLOAD-42: a closed log doesn’t stop the game', () => {
        fs.rmSync(dataFile('mabel.mjs'));
        /* stderr is a pipe nobody reads: a write to it would end the shell */
        const closed = 'mkfifo "$1"; exec 3<>"$1"; exec 2>"$1"; exec 3<&-; shift; exec bash "$@"';
        const args = ['-c', closed, 'sh', path.join(home, 'pipe'), COMMAND, 'run', '--', game()];
        const { status, stdout } = spawnSync('bash', args, {
            encoding: 'utf8',
            env: { ...process.env, HOME: home },
        });
        expect([status, stdout]).toEqual([7, 'game [] [] 0 1\n']);
    });
});
