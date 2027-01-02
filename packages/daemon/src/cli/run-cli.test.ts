import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* PLUGINLOAD-42, through the real entry: whatever fails before the player's game has started, it starts. */

let dir = '';
const said: string[] = [];
const argv = process.argv;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-run-cli-'));
    said.length = 0;
    vi.stubEnv('HOME', dir);
    vi.stubEnv('XDG_RUNTIME_DIR', dir);
    vi.spyOn(console, 'error').mockImplementation(line => void said.push(String(line)));
    /* which OS runs, and which game: both are kept for the process */
    vi.resetModules();
});
afterEach(() => {
    process.argv = argv;
    process.removeAllListeners('uncaughtException');
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

/* a stand-in game: a line in a file each time it starts, and ends with 7 */
const GAME = `require('fs').appendFileSync(process.argv[1], 'started\\n'); process.exit(7)`;
const starts = (): string => {
    const file = path.join(dir, 'starts');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
};

async function exitOf(...args: string[]): Promise<number> {
    process.argv = [process.execPath, 'mabel.mjs', ...args];
    const { runCli } = await import('./run-cli.js');
    return new Promise(resolve => {
        vi.spyOn(process, 'exit').mockImplementation(code => {
            resolve(Number(code));
            return undefined as never;
        });
        runCli();
    });
}
const play = () => exitOf('run', '--', process.execPath, '-e', GAME, path.join(dir, 'starts'));

describe('mabel run when Mabel itself fails', { timeout: 60_000 }, () => {
    it('PLUGINLOAD-42: a plugins folder that is a file: one line, and the game runs once', async () => {
        fs.mkdirSync(path.join(dir, '.local/share/mabel'), { recursive: true });
        fs.writeFileSync(path.join(dir, '.local/share/mabel/plugins'), '');
        expect(await play()).toBe(7);
        expect(starts()).toBe('started\n');
        expect(said).toHaveLength(1);
        expect(said[0]).toMatch(
            /^mabel run: Mabel can't read this game, so it runs unread: ENOTDIR/,
        );
    });

    it('PLUGINLOAD-42: another command still ends with its failure', async () => {
        fs.mkdirSync(path.join(dir, '.local/share/mabel'), { recursive: true });
        fs.writeFileSync(path.join(dir, '.local/share/mabel/plugins'), '');
        expect(await exitOf('extract-assets', 'x')).toBe(1);
        expect(said).toContain('Fatal Mabel error:');
    });
});
