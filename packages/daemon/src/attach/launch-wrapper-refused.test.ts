import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_FILES_SDK, SDK_API } from '@mabelguide/sdk';
import type * as Sources from '@mabelguide/sources';
import type * as ProcessMatch from './process-match.js';
import type { IpcMessage } from '../config/boundaries.js';
import { posixHost } from '../game-folders/folder-host.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { loadPlugins } from '../plugins/loader.js';
import { FakeOpener } from '../testing/fake-opener.js';
import { WrappedGame, WrapperProblems } from './launch-wrapper.js';

/*
 * GAMECODE-25, 26: a game file that fails in any way, met by a launch wrapper's tick. The tick is
 * a bare timer, so nothing may throw out of it; no memory is opened for the game; the screens are
 * told once, and the file is not run again at every tick. The process table is faked, the plugin
 * is real.
 */

const table = vi.hoisted(() => ({
    children: new Map<number, number[]>(),
    opened: Array<number>(),
}));
const found = vi.hoisted(() => ({ match: {} }));

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const processes = {
        listPids: () => [...table.children.values()].flat(),
        parentPid: () => 1,
        openMemory: (pid: number) => {
            table.opened.push(pid);
            return { read: () => null, close: () => {} };
        },
        exePath: (pid: number) => `/games/p${pid}`,
        isRunning: () => true,
        stat: () => ({ startTime: '1' }),
    };
    return {
        ...actual,
        currentOs: () => actual.osFor('linux'),
        processesOf: () => processes,
        openPluginSession: () => ({ poll: () => null, gone: () => false, close: () => {} }),
    };
});

vi.mock('./process-match.js', async importOriginal => ({
    ...(await importOriginal<typeof ProcessMatch>()),
    matchPluginForPid: () => ({ kind: 'matched', match: found.match }),
    buildIdOf: () => 'abc',
}));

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

const describedAs = (text: string) => `globalThis.__gs = { describe: () => ${text} };\n`;
const BAD_FILES: Array<[string, string]> = [
    ['exposes no __gs', 'var nothing = 1;\n'],
    ['describes with no text', describedAs('5')],
    ['describes with bad JSON', describedAs('"not json"')],
    ['describes what fails the schema', describedAs('JSON.stringify({ id: "p", packs: 3 })')],
    ['throws as it loads', 'throw new Error("no");\n'],
];

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function writePlugin(text: string): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wrapper-refused-'));
    roots.push(root);
    const dir = path.join(root, 'p');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.js'), text);
    const source = {
        gameId: 'a',
        stateSchemaVersion: 2,
        capabilities: [],
        supportedBuildIds: [['abc', { region: 'us' }]],
        executableHints: ['abc.exe'],
    };
    fs.writeFileSync(
        path.join(dir, 'manifest.json'),
        JSON.stringify({
            id: 'p',
            name: 'P',
            version: '1.0.0',
            sdkApi: SDK_API,
            minSdk: LIVE_FILES_SDK,
            games: [
                {
                    id: 'a',
                    title: 'a',
                    builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
                    live: {
                        file: 'a.js',
                        sha256: createHash('sha256').update(text).digest('hex'),
                        sources: [source],
                        pinCategories: [],
                    },
                },
            ],
        }),
    );
    return root;
}

describe('GAMECODE-25, 26: a launch wrapper meets a game file that fails', () => {
    beforeEach(() => {
        table.children = new Map([[1, [11]]]);
        table.opened = [];
    });

    it.each(BAD_FILES)(
        'GAMECODE-25, 26: a file that %s opens no memory, is said once, and throws nothing in ten ticks',
        async (_name, text) => {
            const lines: string[] = [];
            const loaded = await loadPlugins([writePlugin(text)], {
                coreVersion: '1.0.0',
                log: line => lines.push(line),
                gameFolders: GAME_FOLDERS,
                sdkVersion: LIVE_FILES_SDK,
            });
            const [plugin] = loaded.sources;
            if (!plugin) throw new Error('no source loaded');
            found.match = { plugin };
            const sent: IpcMessage[] = [];
            const game = new WrappedGame(
                {
                    plugins: loaded.sources,
                    providers: new Map(),
                    hashes: new ImageHashes({ file: null, log: () => {} }),
                    problems: new WrapperProblems(),
                    opener: new FakeOpener(),
                    gate: { refused: () => false, titleOf: id => id },
                },
                { send: (m: IpcMessage) => (sent.push(m), true) } as never,
            );
            const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            for (let i = 0; i < 10; i++) await game.tick(1);
            expect(table.opened).toEqual([]);
            expect(sent).toEqual([
                { type: 'bridge:unsupported', detail: 'a: its file failed as it was run' },
            ]);
            /* each run of the file says why it failed, on the PC: one in ten ticks */
            expect(lines.filter(l => l.includes('failed to open'))).toHaveLength(1);
            quiet.mockRestore();
            for (const s of loaded.sandboxes.values()) s.dispose();
        },
    );
});
