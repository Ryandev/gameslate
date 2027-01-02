import * as esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readPluginManifest } from '@mabelguide/sdk/host';
import type { PluginManifest } from '@mabelguide/sdk';
import { newRigRoot, writeRigPlugin } from '../testing/open-rig.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { inspectInOwnEngine } from './install-check.js';
import { inspectOnThread } from './install-check-worker.js';

/* The installer's check on a thread of its own (PLUGINLOAD-43, PLUGINLOAD-44): the daemon's loop goes on
 * while a plugin's code is opened, the answer is the one the check gives here, and a thread that
 * fails is a failed check with words. */

const repo = path.resolve(import.meta.dirname, '../../../..');

let home = '';
let root = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-thread-')));
    root = newRigRoot();
});
afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
});

/* the daemon's entry as far as this thread goes: the worker, bundled as the daemon is, with the
 * engine's file beside it as the bundle has it */
async function entryFile(): Promise<string> {
    const outfile = path.join(home, 'entry.mjs');
    const worker = JSON.stringify(path.join(import.meta.dirname, 'install-check-worker.ts'));
    await esbuild.build({
        stdin: {
            contents: `import { workerData } from 'node:worker_threads';
import { isInstallCheckWorker, runInstallCheckWorker } from ${worker};
if (isInstallCheckWorker(workerData)) await runInstallCheckWorker();`,
            resolveDir: import.meta.dirname,
            loader: 'ts',
        },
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
    fs.copyFileSync(
        path.join(
            repo,
            'node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm',
        ),
        path.join(home, 'quickjs.wasm'),
    );
    return outfile;
}

/* a thread's file of its own, for the ways a thread can fail */
function stubEntry(source: string): string {
    const file = path.join(home, `stub-${fs.readdirSync(home).length}.mjs`);
    fs.writeFileSync(file, source);
    return file;
}

function manifestOf(dir: string): PluginManifest {
    const read = readPluginManifest(dir);
    if ('problem' in read) throw new Error(read.problem);
    return read.manifest;
}

const checkOn = (
    entry: string,
    dir: string,
    manifest: PluginManifest,
    more: { limitMs?: number; log?: (line: string) => void } = {},
) =>
    inspectOnThread(dir, manifest, {
        entryFile: entry,
        home,
        coreVersion: '9.9.9',
        log: more.log ?? (() => undefined),
        engineDropped: () => undefined,
        ...(more.limitMs === undefined ? {} : { limitMs: more.limitMs }),
    });

const checkHere = (dir: string, manifest: PluginManifest) =>
    inspectInOwnEngine(dir, manifest, {
        coreVersion: '9.9.9',
        log: () => undefined,
        gameFolders: gameFolderRoots(home, () => undefined),
        engineDropped: () => undefined,
    });

/* what a check came to, thrown or not, so the two ways can be compared */
const settled = (check: Promise<string | null>) =>
    check.then(
        problem => ({ problem }),
        (fault: unknown) => ({ threw: fault instanceof Error ? fault.message : String(fault) }),
    );

/* work for the engine that takes a good while, and ends: the daemon's loop has turns to spare while it runs */
const SOME_WORK = 'let total = 0; for (let i = 0; i < 4_000_000; i++) total += i;';

describe('PLUGINLOAD-43: the installer check on a thread', () => {
    it('PLUGINLOAD-43: the daemon’s loop turns while one plugin is checked', async () => {
        const dir = writeRigPlugin(root, { code: { top: SOME_WORK } });
        const manifest = manifestOf(dir);
        const entry = await entryFile();
        let turns = 0;
        let running = true;
        const tick = () => {
            turns += 1;
            if (running) setImmediate(tick);
        };
        setImmediate(tick);
        const problem = await checkOn(entry, dir, manifest);
        running = false;
        expect(problem).toBeNull();
        expect(turns).toBeGreaterThanOrEqual(10);
    }, 60_000);

    it('PLUGINLOAD-43: a plugin that can run, and one that can’t, get the answers they get here', async () => {
        const entry = await entryFile();
        const good = writeRigPlugin(root, { id: 'good', game: 'good-game' });
        const goodManifest = manifestOf(good);
        expect(await checkOn(entry, good, goodManifest)).toBeNull();
        expect(await checkHere(good, goodManifest)).toBeNull();

        /* one the core refuses by its words */
        const old = writeRigPlugin(root, { id: 'old', game: 'old-game' });
        const oldManifest = { ...manifestOf(old), sdkApi: manifestOf(old).sdkApi + 1 };
        const refusedHere = await checkHere(old, oldManifest);
        expect(refusedHere).toMatch(/plugin contract/);
        expect(await checkOn(entry, old, oldManifest)).toBe(refusedHere);

        /* one whose code throws: both ways say the same thing */
        const broken = writeRigPlugin(root, {
            id: 'broken',
            game: 'broken-game',
            code: { top: "throw new Error('no');" },
        });
        const brokenManifest = manifestOf(broken);
        const here = await settled(checkHere(broken, brokenManifest));
        expect(here).not.toEqual({ problem: null });
        expect(await settled(checkOn(entry, broken, brokenManifest))).toEqual(here);
    }, 60_000);

    it('PLUGINLOAD-43: the thread is given a folder, a manifest and a version, and gives back text', async () => {
        const dir = writeRigPlugin(root, { id: 'lines', game: 'lines-game' });
        const manifest = manifestOf(dir);
        const seen = stubEntry(`import { parentPort, workerData } from 'node:worker_threads';
parentPort.postMessage({ lines: [JSON.stringify(Object.keys(workerData).sort())], answer: { kind: 'done', problem: null } });`);
        const lines: string[] = [];
        await checkOn(seen, dir, manifest, { log: line => lines.push(line) });
        expect(lines).toEqual([JSON.stringify(['coreVersion', 'dir', 'home', 'kind', 'manifest'])]);
        /* what comes back is read as data: anything else is no answer */
        const odd = stubEntry(`import { parentPort } from 'node:worker_threads';
parentPort.postMessage({ lines: [], answer: { kind: 'done', problem: { run: 'this' } } });`);
        await expect(checkOn(odd, dir, manifest)).rejects.toThrow(/answer nobody can read/);
    });
});

describe('PLUGINLOAD-44: a thread that fails is a failed check', () => {
    it('PLUGINLOAD-44: one that throws', async () => {
        const dir = writeRigPlugin(root);
        const entry = stubEntry("throw new Error('the thread broke');");
        await expect(checkOn(entry, dir, manifestOf(dir))).rejects.toThrow(
            /the check of demo failed: the thread broke/,
        );
    });

    it('PLUGINLOAD-44: one that ends', async () => {
        const dir = writeRigPlugin(root);
        const entry = stubEntry('process.exit(3);');
        await expect(checkOn(entry, dir, manifestOf(dir))).rejects.toThrow(
            /the check of demo stopped \(exit 3\)/,
        );
    });

    it('PLUGINLOAD-44: one that never answers is stopped at its limit, and the daemon goes on', async () => {
        const dir = writeRigPlugin(root);
        const entry = stubEntry('setInterval(() => undefined, 1000);');
        let turns = 0;
        const timer = setInterval(() => (turns += 1), 5);
        try {
            await expect(checkOn(entry, dir, manifestOf(dir), { limitMs: 300 })).rejects.toThrow(
                /the check of demo did not end in time/,
            );
        } finally {
            clearInterval(timer);
        }
        expect(turns).toBeGreaterThan(5);
    });
});
