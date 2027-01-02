import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readPluginManifest } from '@mabelguide/sdk/host';
import { newRigRoot, writeRigPlugin } from '../testing/open-rig.js';
import { posixHost } from '../game-folders/folder-host.js';
import { pluginThreads } from './plugin-threads.js';

const GAME_FOLDERS = {
    home: '/home/user',
    folders: [],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: '/home/user',
    host: posixHost,
    buildFoldersProblem: null,
};

/* `pluginThreads` is what the daemon's entry gives the installer and the reload (PLUGINLOAD-47): each of its two
 * functions starts a thread of the entry file it was given, as its own kind of job, and runs none of the code here. */

let home = '';
let root = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-threads-')));
    root = newRigRoot();
});
afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
});

it('PLUGINLOAD-47: the installer’s check and the reload’s open each start a thread of the entry file, of their own kind', async () => {
    const dir = writeRigPlugin(root);
    const read = readPluginManifest(dir);
    if ('problem' in read) throw new Error(read.problem);
    const started = path.join(home, 'started.txt');
    const entry = path.join(home, 'entry.mjs');
    fs.writeFileSync(
        entry,
        `import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
fs.appendFileSync(${JSON.stringify(started)}, workerData.kind + '\\n');
parentPort.postMessage(workerData.kind === 'mabel-install-check'
    ? { lines: [], answer: { kind: 'done', problem: 'said here' } }
    : { lines: [], problems: [], answer: { kind: 'refused', reason: 'said there' } });`,
    );
    const threads = pluginThreads({
        entryFile: entry,
        home,
        coreVersion: '9.9.9',
        log: () => undefined,
        engineDropped: () => undefined,
    });
    expect(await threads.inspect(dir, read.manifest)).toBe('said here');
    const candidate = { dir, manifest: read.manifest };
    const opts = { coreVersion: '9.9.9', log: () => undefined, gameFolders: GAME_FOLDERS };
    expect(await threads.openPlugin(candidate, opts)).toBe('said there');
    expect(fs.readFileSync(started, 'utf8').trim().split('\n')).toEqual([
        'mabel-install-check',
        'mabel-open-plugin',
    ]);
});
