import * as esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { loaded } from '../testing/plugin-control.js';
import { lookForListing, type LookAsk } from './listing-look.js';
import { listingThread, LOOK_LIMIT_MS } from './listing-thread.js';

/* The plugin list's look on a real thread (docs/specs/settings.md, SETTINGS-851): it finds what a
 * look on this thread finds, and this thread's own disk calls are none. */

const repo = path.resolve(import.meta.dirname, '../../../..');

let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-listing-thread-')));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
});

/* the daemon's entry as far as this thread goes: the same worker, bundled as the daemon is */
async function entryFile(source: string): Promise<string> {
    const outfile = path.join(home, 'entry.mjs');
    await esbuild.build({
        stdin: { contents: source, resolveDir: import.meta.dirname, loader: 'ts' },
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        external: ['koffi'],
        banner: {
            js: "import { createRequire as requireFrom } from 'node:module'; const require = requireFrom(import.meta.url);",
        },
        alias: {
            '@mabelguide/sdk/assets-core': path.join(repo, 'packages/sdk/src/host/assets-core.ts'),
            '@mabelguide/sdk/host': path.join(repo, 'packages/sdk/src/host/index.ts'),
            '@mabelguide/sdk/plugin': path.join(repo, 'packages/sdk/src/plugin/index.ts'),
            '@mabelguide/sdk': path.join(repo, 'packages/sdk/src/index.ts'),
            '@mabelguide/sources': path.join(repo, 'packages/sources/src/index.ts'),
        },
    });
    return outfile;
}

function world() {
    const dir = path.join(home, 'Apps', 'copy');
    fs.mkdirSync(path.join(home, 'Games', 'g'), { recursive: true });
    fs.writeFileSync(path.join(home, 'Games', 'g', 'g.bin'), 'x');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'g.bin'), 'x');
    const plugin = loaded().plugins[0];
    const game = plugin?.manifest.games[0];
    if (!plugin || !game) throw new Error('no game');
    game.inputs = [{ label: 'Copy', folders: ['~/Games/g'], files: ['*.bin'] }];
    const running = new RunningFolders(
        path.join(home, 'cfg'),
        () => {},
        () => ({ exePath: () => path.join(dir, 'game'), environment: () => '' }),
    );
    running.seen(game, 1);
    const ask: LookAsk = {
        games: [
            {
                pluginId: 'demo',
                game,
                offered: true,
                maps: { dir: path.join(home, 'maps', 'g'), installed: null },
            },
        ],
        plugins: [{ id: 'demo', dir: home }],
        blockedFolders: ['~/Games/other'],
    };
    return { running, ask };
}

const WORKER =
    "import { runListingLookWorker } from './listing-thread.ts'; runListingLookWorker();";

describe('SETTINGS-851: the look on its own thread', () => {
    it('SETTINGS-851: it finds what a look here finds, the folder of a running game included, and asks this thread for no disk', async () => {
        const { running, ask } = world();
        const file = await entryFile(WORKER);
        const here = lookForListing(
            gameFolderRoots(home, () => {}, undefined, running),
            ask,
            () => {},
        );
        expect(here.checked[0]?.[1].choices.found?.folder).toBe('~/Apps/copy');
        const thread = listingThread({ entryFile: file, home, running, log: () => {} });
        const list = vi.spyOn(fs, 'readdirSync');
        const stat = vi.spyOn(fs, 'statSync');
        const found = await thread.look(ask);
        const mine = [...list.mock.calls, ...stat.mock.calls].map(c => String(c[0]));
        expect(mine.filter(p => p.startsWith(path.join(home, 'Games')))).toEqual([]);
        expect(found).toEqual(here);
        /* the same thread answers the next */
        expect(await thread.look(ask)).toEqual(here);
    });

    it('SETTINGS-644: a folder agreed to and forgotten while the thread looks is in nothing it finds', async () => {
        const { running, ask } = world();
        const record = path.join(home, 'cfg', 'game-folders.json');
        const agreed = { 'demo/g': [path.join(home, 'Apps', 'copy')] };
        const thread = listingThread({
            entryFile: await entryFile(WORKER),
            home,
            running,
            log: () => {},
        });
        const nothingAgreed = await thread.look(ask);
        const look = thread.look(ask);
        /* written before the thread can answer: were it to read the file, it would find this */
        fs.mkdirSync(path.dirname(record), { recursive: true });
        fs.writeFileSync(
            record,
            JSON.stringify({ agreed, declined: {}, files: {}, declinedFiles: {} }),
        );
        expect(running.agreed('demo', 'g')).toHaveLength(1);
        expect(await look).toEqual(nothingAgreed);
        /* and the next look knows of it */
        expect(await thread.look(ask)).not.toEqual(nothingAgreed);
    });

    it('SETTINGS-851: a thread that stops fails the look it was making, and the next look starts another', async () => {
        const { running, ask } = world();
        const file = await entryFile(
            "import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => process.exit(3));",
        );
        const thread = listingThread({ entryFile: file, home, running, log: () => {} });
        await expect(thread.look(ask)).rejects.toThrow(/stopped \(exit 3\)/);
        await entryFile(WORKER);
        expect((await thread.look(ask)).checked).toHaveLength(2);
    });

    it('SETTINGS-851: a look the disk never answers is given up, and no second thread is held beside it', async () => {
        const { running, ask } = world();
        const file = await entryFile(
            "import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => {});",
        );
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const terminate = vi
                .spyOn(Worker.prototype, 'terminate')
                .mockReturnValue(Promise.resolve(0));
            const thread = listingThread({ entryFile: file, home, running, log: () => {} });
            const [look] = await Promise.allSettled([
                thread.look(ask),
                vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS),
            ]);
            expect(look).toMatchObject({
                status: 'rejected',
                reason: { message: expect.stringContaining('given up') as string },
            });
            expect(terminate).toHaveBeenCalledTimes(1);
            await expect(thread.look(ask)).rejects.toThrow(/still does not answer/);
            /* the drive answers at last: the thread ends, and the next look starts another */
            const old = terminate.mock.contexts[0];
            if (!(old instanceof Worker)) throw new Error('no thread');
            terminate.mockRestore();
            await old.terminate();
            await entryFile(WORKER);
            expect((await thread.look(ask)).checked).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('SETTINGS-891: the thread says it is held while a look is under way, and after it was given up until it ends', async () => {
        const { running, ask } = world();
        const file = await entryFile(
            "import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => {});",
        );
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const terminate = vi
                .spyOn(Worker.prototype, 'terminate')
                .mockReturnValue(Promise.resolve(0));
            const thread = listingThread({ entryFile: file, home, running, log: () => {} });
            expect(thread.held?.()).toBe(false);
            const asked = thread.look(ask).catch((e: unknown) => e);
            await vi.waitFor(() => expect(thread.held?.()).toBe(true));
            await vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS);
            await asked;
            /* given up, but the drive has not let the thread go */
            expect(thread.held?.()).toBe(true);
            const old = terminate.mock.contexts[0];
            if (!(old instanceof Worker)) throw new Error('no thread');
            terminate.mockRestore();
            await old.terminate();
            await vi.waitFor(() => expect(thread.held?.()).toBe(false));
        } finally {
            vi.useRealTimers();
        }
    });

    it('SETTINGS-851: the daemon gives its list the thread, and its entry file runs it', () => {
        const read = (file: string) =>
            fs.readFileSync(path.join(import.meta.dirname, '../cli', file), 'utf8');
        expect(read('cli.ts')).toMatch(/listingDisk: listingThread\(\{ entryFile,/);
        expect(read('run-cli.ts')).toMatch(
            /isListingLookWorker\(job\)\) \{\s*runListingLookWorker\(\)/,
        );
    });

    it('SETTINGS-851: a line a look has to say is logged when it is new, not at every look', async () => {
        const { running, ask } = world();
        fs.mkdirSync(path.join(home, 'Elsewhere', '.ssh'), { recursive: true });
        fs.symlinkSync(path.join(home, '.ssh'), path.join(home, 'ROMs'));
        const lines: string[] = [];
        const thread = listingThread({
            entryFile: await entryFile(WORKER),
            home,
            running,
            log: l => lines.push(l),
        });
        await thread.look(ask);
        await thread.look(ask);
        expect(lines.filter(l => l.includes('left out of the game folders'))).toHaveLength(1);
    });
});
