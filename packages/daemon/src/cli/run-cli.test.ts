import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { osFor } from '@mabelguide/sources';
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
function mabel(args: string[], fault = ''): Promise<Ended> {
    const first = `data:text/javascript,${encodeURIComponent(fault)}`;
    const child = spawn(process.execPath, ['--import', first, bundle, ...args], {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { PATH: process.env.PATH, HOME: dir, XDG_RUNTIME_DIR: dir },
        /* one that never ends fails the test, and isn't left running */
        timeout: 30_000,
        killSignal: 'SIGKILL',
    });
    let err = '';
    child.stderr.on('data', chunk => (err += String(chunk)));
    return new Promise(resolve => {
        /* not 'close': a game left behind would hold stderr open */
        child.on('exit', code => resolve({ code, err }));
    });
}
const play = (fault?: string) => mabel(['run', '--', process.execPath, '-e', GAME, log()], fault);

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
        /* the spawned program says the command of the system it runs on (LINUXINSTALL-80) */
        const command = osFor(os.platform() === 'win32' ? 'win32' : 'linux').mabelCommand();
        const usage = { code: 2, err: `Usage: ${command} run -- <executable> [args...]\n` };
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
