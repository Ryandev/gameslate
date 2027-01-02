import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { SDK_API } from '@mabelguide/sdk';
import * as esbuild from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/* PLUGINLOAD-42, with the real entry bundled and run as a process of its own, as the mabel command runs it. */

const REPO = path.resolve(import.meta.dirname, '../../../..');
let bundles = '';
let bundle = '';
beforeAll(async () => {
    bundles = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-run-bundle-'));
    bundle = path.join(bundles, 'mabel.mjs');
    await esbuild.build({
        absWorkingDir: REPO,
        entryPoints: ['packages/daemon/src/cli/main.ts'],
        outfile: bundle,
        bundle: true,
        platform: 'node',
        format: 'esm',
        external: ['koffi'],
        define: { __MABEL_VERSION__: '"0"', __MABEL_UPDATE_ROOT_KEY__: 'null' },
        banner: {
            js: "import { createRequire as requireFrom } from 'node:module'; const require = requireFrom(import.meta.url);",
        },
        alias: {
            '@mabelguide/sdk/assets-core': path.join(REPO, 'packages/sdk/src/host/assets-core.ts'),
            '@mabelguide/sdk/host': path.join(REPO, 'packages/sdk/src/host/index.ts'),
            '@mabelguide/sdk/plugin': path.join(REPO, 'packages/sdk/src/plugin/index.ts'),
            '@mabelguide/sdk': path.join(REPO, 'packages/sdk/src/index.ts'),
            '@mabelguide/sources': path.join(REPO, 'packages/sources/src/index.ts'),
        },
    });
    /* the plugins' engine sits beside the bundle, as in a build */
    const fromSdk = createRequire(path.join(REPO, 'packages/sdk/package.json'));
    const engine = path.dirname(
        fromSdk.resolve('@jitl/quickjs-wasmfile-release-sync/package.json'),
    );
    fs.copyFileSync(
        path.join(engine, 'dist/emscripten-module.wasm'),
        path.join(bundles, 'quickjs.wasm'),
    );
}, 120_000);
afterAll(() => fs.rmSync(bundles, { recursive: true, force: true }));

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-run-cli-'));
    fs.mkdirSync(path.join(dir, '.local/share/mabel'), { recursive: true });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const breakPlugins = () => fs.writeFileSync(path.join(dir, '.local/share/mabel/plugins'), '');

/* a stand-in game: a line in a file as it starts and, a second later, as it ends, with 7 */
const GAME = `
const say = what => require('fs').appendFileSync(process.argv[1], what);
say('started ');
setTimeout(() => { say('ended '); process.exit(7); }, 1000);`;
const log = () => path.join(dir, 'game.log');
const played = (): string => (fs.existsSync(log()) ? fs.readFileSync(log(), 'utf8') : '');

interface Ended {
    code: number | null;
    err: string;
}
/* `fault` is a script that runs in the same process before Mabel does */
function mabel(
    args: string[],
    fault = '',
    env: Record<string, string> = {},
    spawned: (pid: number) => void = () => undefined,
): Promise<Ended> {
    const first = `data:text/javascript,${encodeURIComponent(fault)}`;
    const child = spawn(process.execPath, ['--import', first, bundle, ...args], {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { PATH: process.env.PATH, HOME: dir, XDG_RUNTIME_DIR: dir, ...env },
        /* one that never ends fails the test, and isn't left running */
        timeout: 30_000,
        killSignal: 'SIGKILL',
    });
    spawned(child.pid ?? 0);
    let err = '';
    child.stderr.on('data', chunk => (err += String(chunk)));
    return new Promise(resolve => {
        /* not 'close': a game left behind would hold stderr open */
        child.on('exit', code => resolve({ code, err }));
    });
}
const play = (fault?: string, env?: Record<string, string>) =>
    mabel(['run', '--', process.execPath, '-e', GAME, log()], fault, env);

describe('mabel run when Mabel itself fails', { timeout: 60_000 }, () => {
    it('PLUGINLOAD-42: a plugins folder that is a file: one line, and the game runs once', async () => {
        breakPlugins();
        const { code, err } = await play();
        expect(code).toBe(7);
        expect(played()).toBe('started ended ');
        expect(err).toMatch(
            /^mabel run: something in Mabel failed, so it may not read this game: ENOTDIR.*\n$/,
        );
    });

    it('PLUGINLOAD-42: an error thrown from a timer while the game runs does not end the command', async () => {
        const fault = `
import fs from 'node:fs';
const timer = setInterval(() => {
    if (!fs.existsSync(${JSON.stringify(log())})) return;
    clearInterval(timer);
    throw new Error('a late fault');
}, 20);`;
        const { code, err } = await play(fault);
        expect(code).toBe(7);
        expect(played()).toBe('started ended ');
        expect(err).toBe(
            'mabel run: something in Mabel failed, so it may not read this game: a late fault\n',
        );
    });

    it('PLUGINLOAD-42: one thrown before the game has started, with the start going on: it runs once', async () => {
        const fault = `
const on = process.on;
process.on = function (name, ...rest) {
    if (name === 'uncaughtException') process.nextTick(() => { throw new Error('an early fault'); });
    return on.call(this, name, ...rest);
};`;
        const { code, err } = await play(fault);
        expect(code).toBe(7);
        expect(played()).toBe('started ended ');
        expect(err).toBe(
            'mabel run: something in Mabel failed, so it may not read this game: an early fault\n',
        );
    });

    it('PLUGINLOAD-42: a game that can’t even be asked for is said once, and the command ends', async () => {
        const { code, err } = await mabel(['run', '--', '']);
        expect(code).toBe(126);
        expect(err).toMatch(/^mabel run: Couldn't start : .*\n$/);
    });

    it('PLUGINLOAD-42: no game named says how it is used, with its plugins broken too', async () => {
        const usage = { code: 2, err: 'Usage: mabel run -- <executable> [args...]\n' };
        expect(await mabel(['run', '--'])).toEqual(usage);
        breakPlugins();
        expect(await mabel(['run', '--'])).toEqual(usage);
        expect(await mabel(['run'])).toEqual(usage);
    });

    it('PLUGINLOAD-42: another command still ends with its failure', async () => {
        breakPlugins();
        const { code, err } = await mabel(['extract-assets', 'x']);
        expect(code).toBe(1);
        expect(err).toContain('Fatal Mabel error:');
    });
});

/* what the wrapper's process records, in a file of its own: each process writes only its own file, so no test
 * leans on which of two processes wrote first */
const loadLog = () => path.join(dir, 'load.log');
const daemonLog = () => path.join(dir, 'daemon.log');
/* a fault's code that waits until `file` holds `word` (at most ten seconds), the process doing nothing else */
const waitsFor = (file: string, word: string) => `
for (let tries = 0; tries < 500; tries++) {
    if (fs.existsSync(${JSON.stringify(file)}) && fs.readFileSync(${JSON.stringify(file)}, 'utf8').includes(${JSON.stringify(word)})) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
}`;
/* a load of the plugins that waits for the game to have started, and then takes its time and fails (or goes on):
 * the folder is read, the wrapper's record says so, whether the game had started, and that the load is done. What
 * the game did is never waited for by anything but this, so a load that came first is a record of "no-game". */
const slowLoad = (ms: number, then = '') => `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const read = fs.readdirSync;
const note = what => fs.appendFileSync(${JSON.stringify(loadLog())}, what);
fs.readdirSync = function (target, ...rest) {
    if (String(target).endsWith('/mabel/plugins')) {
        note('load ');
        ${waitsFor(log(), 'started')}
        note(fs.existsSync(${JSON.stringify(log())}) && fs.readFileSync(${JSON.stringify(log())}, 'utf8').includes('started') ? 'saw-game ' : 'no-game ');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms});
        note('loaded ');
        ${then}
    }
    return read.call(this, target, ...rest);
};
syncBuiltinESMExports();`;
const recorded = (file: string): string =>
    fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';

describe(
    'mabel run starts the game before the plugins load (PLUGINLOAD-53)',
    { timeout: 60_000 },
    () => {
        beforeEach(() => fs.mkdirSync(path.join(dir, '.local/share/mabel/plugins')));

        it('PLUGINLOAD-53: the game is started while the plugins load, and a load that fails starts nothing twice', async () => {
            const { code, err } = await play(slowLoad(600, "throw new Error('the load failed');"));
            expect(code).toBe(7);
            /* the load held on until the game had started, and the game ran once */
            expect(recorded(loadLog())).toBe('load saw-game loaded ');
            expect(played()).toBe('started ended ');
            expect(err).toBe(
                'mabel run: something in Mabel failed, so it may not read this game: the load failed\n',
            );
        });

        it('PLUGINLOAD-53: what decides that a game goes unread is still asked first: the game starts once, before anything loads', async () => {
            /* a path too long to reach the daemon by: the game runs unread, and no plugin is loaded at all */
            const long = path.join(dir, 'x'.repeat(200));
            const { code } = await play(slowLoad(600), {
                XDG_RUNTIME_DIR: long,
                MABEL_SOCK: path.join(long, 's'),
            });
            expect(code).toBe(7);
            expect(played()).toBe('started ended ');
        });
    },
);

/* a stand-in game that waits for the stop: its line, and 0 */
const STAYS = `
const say = what => require('fs').appendFileSync(process.argv[1], what);
say('started ');
process.on('SIGTERM', () => { say('stopped '); process.exit(0); });
setTimeout(() => process.exit(9), 30000);`;

/* plugins, each a live file the fault below names in the log when it is read */
function writePlugins(count: number): void {
    const root = path.join(dir, '.local/share/mabel/plugins');
    fs.mkdirSync(root, { recursive: true });
    for (let index = 0; index < count; index++) {
        const id = `tiny${index}`;
        const folder = path.join(root, id);
        fs.mkdirSync(folder);
        const description = { id, packs: [], sources: [] };
        const code = `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description))} };\n`;
        fs.writeFileSync(path.join(folder, 'live.js'), code);
        const game = { id: `game${index}`, title: id, builds: [] };
        fs.writeFileSync(
            path.join(folder, 'manifest.json'),
            JSON.stringify({
                id,
                name: id,
                version: '1.0.0',
                sdkApi: SDK_API,
                testedWith: ['0'],
                code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
                games: [game],
            }),
        );
    }
}
/* Mabel fails, from a timer, once the daemon has seen the wrapper's hello: a wait for it inside the load would stop
 * the very process that says it */
const failsAfterHello = () => `
const watch = setInterval(() => {
    if (fs.existsSync(${JSON.stringify(daemonLog())}) && fs.readFileSync(${JSON.stringify(daemonLog())}, 'utf8').includes('hello')) {
        clearInterval(watch);
        throw new Error('the load failed');
    }
}, 20);`;

/* each plugin's code file is read slowly, after the first has waited for the stop: the wrapper's record names
 * each one */
const slowPlugins = (stopSent: string) => `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const read = fs.readFileSync;
let first = true;
fs.readFileSync = function (target, ...rest) {
    if (String(target).endsWith('/live.js')) {
        if (first) {
            first = false;
            ${waitsFor(stopSent, 'sent')}
        }
        fs.appendFileSync(${JSON.stringify(loadLog())}, 'live ');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    }
    return read.call(this, target, ...rest);
};
syncBuiltinESMExports();`;

describe('mabel run while the plugins load (PLUGINLOAD-54, 55, 58)', { timeout: 60_000 }, () => {
    it('PLUGINLOAD-54: a game that has ended stops the load: the plugins after it are not loaded', async () => {
        writePlugins(8);
        /* each plugin is read slowly, so the game that ends at once has ended before the second is reached */
        const stopSent = path.join(dir, 'stop.sent');
        fs.writeFileSync(stopSent, 'sent');
        const { code } = await mabel(
            ['run', '--', process.execPath, '-e', ''],
            slowPlugins(stopSent),
        );
        expect(code).toBe(0);
        const loaded = recorded(loadLog()).split('live ').length - 1;
        expect(loaded).toBeGreaterThan(0);
        /* the one being loaded when the game ended is the last */
        expect(loaded).toBeLessThanOrEqual(2);
    });

    it('PLUGINLOAD-55: a stop sent to the command while the plugins load reaches the game, and the later plugins are not loaded', async () => {
        writePlugins(8);
        const stopSent = path.join(dir, 'stop.sent');
        let waited = 0;
        const { code } = await mabel(
            ['run', '--', process.execPath, '-e', STAYS, log()],
            slowPlugins(stopSent),
            {},
            pid => {
                /* the stop is sent once the game says it has started, and the first plugin is let go after it */
                const timer = setInterval(() => {
                    if (played().includes('started') || ++waited > 1_000) {
                        clearInterval(timer);
                        process.kill(pid, 'SIGTERM');
                        fs.writeFileSync(stopSent, 'sent');
                    }
                }, 20);
            },
        );
        expect(code).toBe(0);
        expect(played()).toBe('started stopped ');
        /* it waits for the plugin being loaded, not for all of them: of eight, the later are never opened */
        const loaded = recorded(loadLog()).split('live ').length - 1;
        expect(loaded).toBeGreaterThan(0);
        expect(loaded).toBeLessThanOrEqual(3);
    });

    it('PLUGINLOAD-58: a load that fails lets go of the link to the daemon while the game runs on', async () => {
        fs.mkdirSync(path.join(dir, '.local/share/mabel/plugins'), { recursive: true });
        /* a stand-in daemon that says what it sees of the wrapper's link */
        const socket = path.join(dir, 's');
        const server = net.createServer(link => {
            link.on('data', () => fs.appendFileSync(daemonLog(), 'hello '));
            link.on('close', () => fs.appendFileSync(daemonLog(), 'closed '));
        });
        await new Promise<void>(resolve => server.listen(socket, resolve));
        /* the game waits for the daemon to see the link closed, which it can only do while the game runs */
        const WATCHES = `
const fs = require('fs');
const say = what => fs.appendFileSync(process.argv[1], what);
say('started ');
for (let tries = 0; tries < 400; tries++) {
    if (fs.existsSync(process.argv[2]) && fs.readFileSync(process.argv[2], 'utf8').includes('closed')) {
        say('closed-while-running ');
        process.exit(0);
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
}
say('link-still-open ');
process.exit(3);`;
        try {
            const { code } = await mabel(
                ['run', '--', process.execPath, '-e', WATCHES, log(), daemonLog()],
                slowLoad(0) + failsAfterHello(),
                { MABEL_SOCK: socket },
            );
            expect(played()).toBe('started closed-while-running ');
            expect(code).toBe(0);
        } finally {
            server.close();
        }
    });
});
