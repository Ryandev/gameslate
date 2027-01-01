import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    NO_RESTART_EXIT,
    NODE_FLOORS,
    oldNodeLine,
} from '../packages/daemon/src/cli/node-floor.js';

/* PLUGINLOAD-41: on a Node too old to open a plugin, Mabel says so in one line and stops. */

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('which Node is too old', () => {
    it.each([
        [
            '18.20.4',
            'Mabel needs Node 22.19 or newer; this is 18.20.4. Install Mabel again to get it.',
        ],
        [
            '20.20.2',
            'Mabel needs Node 22.19 or newer; this is 20.20.2. Install Mabel again to get it.',
        ],
        [
            '22.14.0',
            'Mabel needs Node 22.19 or newer; this is 22.14.0. Install Mabel again to get it.',
        ],
        [
            '22.18.0',
            'Mabel needs Node 22.19 or newer; this is 22.18.0. Install Mabel again to get it.',
        ],
        ['22.19.0', null],
        ['22.23.2', null],
        [
            '23.0.0',
            'Mabel needs Node 23.9 or newer; this is 23.0.0. Install Mabel again to get it.',
        ],
        [
            '23.8.0',
            'Mabel needs Node 23.9 or newer; this is 23.8.0. Install Mabel again to get it.',
        ],
        ['23.9.0', null],
        ['24.0.0', null],
        ['27.0.0-alpha.0.4.0', null],
    ])('PLUGINLOAD-41: %s', (version, line) => {
        expect(oldNodeLine(version, ['daemon'])).toBe(line);
    });

    it('PLUGINLOAD-41: only a command that loads plugins is told', () => {
        const stopped = (...args: string[]) => oldNodeLine('22.14.0', args) !== null;
        for (const args of [[], ['daemon'], ['run', '--', 'game'], ['extract-assets', 'x']])
            expect(stopped(...args), args.join(' ')).toBe(true);
        for (const command of ['status', 'open', 'pairing', 'installer-offer', 'apply-update'])
            expect(stopped(command), command).toBe(false);
        /* the developer's build starts the daemon with its own options */
        expect(stopped('--programs', 'list.json')).toBe(true);
    });

    it('PLUGINLOAD-41: the Node Mabel ships with will do, on Linux and Windows', () => {
        const pins = [
            read('deploy/linux/node-pin').split(' ')[0],
            /"version": "([^"]+)"/.exec(read('deploy/windows/node.json'))?.[1],
        ];
        for (const pin of pins) {
            expect(pin).toMatch(/^v\d+\.\d+\.\d+$/);
            expect(oldNodeLine((pin ?? '').slice(1), ['daemon']), pin).toBeNull();
        }
    });

    it('PLUGINLOAD-41: engines says the same', () => {
        expect(JSON.parse(read('package.json')).engines).toEqual({
            node: `^${NODE_FLOORS[22]}.0 || >=${NODE_FLOORS[23]}.0`,
        });
    });
});

describe('the stop itself', () => {
    let dir = '';
    let bundle = '';
    beforeAll(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-node-floor-'));
        bundle = path.join(dir, 'stop.mjs');
        await build({
            absWorkingDir: ROOT,
            entryPoints: ['packages/daemon/src/cli/stop-on-old-node.ts'],
            outfile: bundle,
            bundle: true,
            platform: 'node',
            target: 'node20',
            format: 'esm',
            footer: { js: 'console.log("went on");' },
        });
    });
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    const PIPED = { stderr: 'pipe' } as const;
    /* this Node, saying it is another */
    const runAs = (version: string, to: { stderr: number | 'pipe' }, ...args: string[]) => {
        const says = `Object.defineProperty(process.versions, 'node', { value: '${version}' })`;
        const first = `data:text/javascript,${encodeURIComponent(says)}`;
        const run = spawnSync(process.execPath, ['--import', first, bundle, ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', to.stderr],
        });
        return { status: run.status, out: run.stdout, err: run.stderr };
    };

    it('PLUGINLOAD-41: one line, and an exit code the service isn’t restarted after', () => {
        expect(runAs('22.14.0', PIPED, 'daemon')).toEqual({
            status: NO_RESTART_EXIT,
            out: '',
            err: 'Mabel needs Node 22.19 or newer; this is 22.14.0. Install Mabel again to get it.\n',
        });
        expect(read('deploy/mabel.service')).toContain(
            `\nRestartPreventExitStatus=${NO_RESTART_EXIT}\n`,
        );
        const fine = { status: 0, out: 'went on\n', err: '' };
        expect(runAs('22.19.0', PIPED, 'daemon')).toEqual(fine);
        expect(runAs('22.14.0', PIPED, 'status')).toEqual(fine);
        /* said, and the game starts all the same (unread-run.test.ts) */
        expect(runAs('22.14.0', PIPED, 'run', '--', 'game')).toEqual({
            status: 0,
            out: 'went on\n',
            err: 'Mabel needs Node 22.19 or newer; this is 22.14.0. Install Mabel again to get it.\n',
        });
    });

    it('PLUGINLOAD-41, PLUGINLOAD-42: a line that can’t be written changes neither end', () => {
        /* stderr open for reading only, as a write fails on a full disk */
        const unwritable = fs.openSync(path.join(ROOT, 'package.json'), 'r');
        try {
            const daemon = runAs('22.14.0', { stderr: unwritable }, 'daemon');
            expect([daemon.status, daemon.out]).toEqual([NO_RESTART_EXIT, '']);
            const game = runAs('22.14.0', { stderr: unwritable }, 'run', '--', 'game');
            expect([game.status, game.out]).toEqual([0, 'went on\n']);
        } finally {
            fs.closeSync(unwritable);
        }
    });

    /* modules run in the order they are imported, so the first import of all runs first */
    it('PLUGINLOAD-41: it is the first thing of Mabel that runs, in every build', () => {
        const ours = (file: string) =>
            [...read(file).matchAll(/^import (?!type )(?:[^']* from )?'(\.[^']*)';$/gm)].map(
                found => found[1],
            );
        expect(ours('packages/daemon/src/cli/run-cli.ts')[0]).toBe('./stop-on-old-node.js');
        expect(ours('packages/daemon/src/cli/main.ts')).toEqual(['./run-cli.js']);
        for (const entry of ['tools/demo-daemon-main.ts', 'tools/dev-windows-main.ts'])
            expect(ours(entry)[0], entry).toBe('../packages/daemon/src/cli/run-cli.js');
    });
});
