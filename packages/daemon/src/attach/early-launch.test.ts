import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@mabelguide/sources';
import { LaunchWrapperIpc } from '../ipc-server.js';
import { readProcStat } from './launch-descent.js';

/* these tests drive the Linux code paths: the barrel's currentOs is pinned to Linux */
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor('linux') };
});

/* PLUGINLOAD-53, 56: a launch begins with the game and its introduction to the daemon, before anything loads */
let dir = '';
let ipc: LaunchWrapperIpc | null = null;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-early-'));
    /* a process starts one game: each test asks for a fresh module */
    vi.resetModules();
});
afterEach(async () => {
    await ipc?.stop();
    ipc = null;
    fs.rmSync(dir, { recursive: true, force: true });
});

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what: string, check: () => boolean) => {
    for (let tries = 0; tries < 250 && !check(); tries++) await pause(20);
    if (!check()) throw new Error(`timed out waiting for ${what}`);
};
async function daemon(): Promise<{ socket: string; wrappers: () => unknown[] }> {
    const socket = path.join(dir, 's');
    const server = new LaunchWrapperIpc(socket, { onMessage: () => {}, onGameGone: () => {} });
    ipc = server;
    await server.start();
    return { socket, wrappers: () => server.wrappers() };
}

describe('beginLaunch', () => {
    it('PLUGINLOAD-58: a link let go of is not made again, sent on or not, and one let go of while it connects is closed', async () => {
        const { socket, wrappers } = await daemon();
        const { beginLaunch, dropEarlyLink } = await import('./early-launch.js');
        const early = beginLaunch(['sh', '-c', 'sleep 30'], { kind: 'unix-socket', path: socket });
        try {
            /* let go before the connection is made: the daemon never keeps it */
            dropEarlyLink();
            await pause(200);
            expect(wrappers()).toEqual([]);
            expect(early?.link.send({ type: 'bridge:hello', pid: process.pid })).toBe(false);
            await pause(200);
            expect(wrappers()).toEqual([]);
        } finally {
            if (early?.game.pid !== undefined) process.kill(early.game.pid, 'SIGKILL');
        }
    });

    it('PLUGINLOAD-58: a link that was made is closed when it is let go of, while the game runs on', async () => {
        const { socket, wrappers } = await daemon();
        const { beginLaunch, dropEarlyLink } = await import('./early-launch.js');
        const early = beginLaunch(['sh', '-c', 'sleep 30'], { kind: 'unix-socket', path: socket });
        try {
            await until('the hello', () => wrappers().length > 0);
            dropEarlyLink();
            await until('the link closed', () => wrappers().length === 0);
            /* and a later send does not make it again */
            await pause(100);
            expect(early?.link.send({ type: 'bridge:hello', pid: process.pid })).toBe(false);
            await pause(200);
            expect(wrappers()).toEqual([]);
            expect(early?.hasEnded()).toBe(false);
        } finally {
            if (early?.game.pid !== undefined) process.kill(early.game.pid, 'SIGKILL');
        }
    });

    it('PLUGINLOAD-53, 56: starts the game and says hello to the daemon, with nothing else asked of it', async () => {
        const { socket, wrappers } = await daemon();
        const { beginLaunch } = await import('./early-launch.js');
        const early = beginLaunch(['sh', '-c', 'sleep 30'], { kind: 'unix-socket', path: socket });
        expect(early).not.toBeNull();
        try {
            const pid = early?.game.pid ?? 0;
            expect(pid).toBeGreaterThan(1);
            /* a direct child of this process: the wrapper's own */
            expect(readProcStat(pid)?.ppid).toBe(process.pid);
            await until('the hello', () => wrappers().length > 0);
            expect(wrappers()).toEqual([
                { pid: process.pid, startTime: readProcStat(process.pid)?.startTime },
            ]);
            expect(early?.hasEnded()).toBe(false);
        } finally {
            if (early?.game.pid !== undefined) process.kill(early.game.pid, 'SIGKILL');
            await early?.game.ended;
            early?.link.end();
        }
        await until('the end', () => early?.hasEnded() ?? false);
    });

    it('PLUGINLOAD-53: a game that cannot be started is said once, and its end is the launch end', async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { socket } = await daemon();
        const { beginLaunch } = await import('./early-launch.js');
        const early = beginLaunch(['/nonexistent/game'], { kind: 'unix-socket', path: socket });
        expect(await early?.game.ended).toBe(127);
        early?.link.end();
        expect(said).toHaveBeenCalledTimes(1);
        said.mockRestore();
    });

    it('PLUGINLOAD-53: no game named, or no way to reach the daemon, starts nothing', async () => {
        const { beginLaunch } = await import('./early-launch.js');
        const marker = path.join(dir, 'ran');
        const command = ['touch', marker];
        expect(beginLaunch([], { kind: 'unix-socket', path: path.join(dir, 's') })).toBeNull();
        expect(beginLaunch(command, { kind: 'none', why: 'Linux only' })).toBeNull();
        await pause(200);
        expect(fs.existsSync(marker)).toBe(false);
    });
});

describe('runLaunchWrapper after beginLaunch', () => {
    it('PLUGINLOAD-56: goes on with the game and the link begun, and ends with the game', async () => {
        const { socket, wrappers } = await daemon();
        const { beginLaunch } = await import('./early-launch.js');
        const { runLaunchWrapper, WrapperProblems } = await import('./launch-wrapper.js');
        const { ImageHashes } = await import('../pack/image-hashes.js');
        const { FakeOpener } = await import('../testing/fake-opener.js');
        const endpoint = { kind: 'unix-socket', path: socket } as const;
        const marker = path.join(dir, 'count');
        const command = ['sh', '-c', `echo x >> ${marker}; sleep 1; exit 4`];
        const early = beginLaunch(command, endpoint);
        const connections = vi.spyOn(net, 'createConnection');
        const code = await runLaunchWrapper(
            command,
            endpoint,
            {
                plugins: [],
                providers: new Map(),
                hashes: new ImageHashes({ file: null, log: () => {} }),
                problems: new WrapperProblems(),
                opener: new FakeOpener(),
                gate: { refused: () => false, titleOf: id => id },
            },
            early,
        );
        expect(code).toBe(4);
        /* the game ran once, and the daemon met one wrapper */
        expect(fs.readFileSync(marker, 'utf8')).toBe('x\n');
        /* the link begun is the one used: no second connection was made after it */
        expect(connections).not.toHaveBeenCalled();
        expect(wrappers().length).toBeLessThanOrEqual(1);
    });
});
