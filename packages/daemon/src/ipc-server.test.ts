import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProcStat } from './launch-descent.js';
import { STATE_LIMITS } from '@gameslate/sdk';
import {
    LaunchWrapperIpc,
    MAX_IPC_LINE_CHARS,
    socketPathProblem,
    type WrapperMessage,
} from './ipc-server.js';

const state = {
    phase: 'in_stage',
    provenance: { source: 'ram' },
    locationId: 'a',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

let dir = '';
let ipc: LaunchWrapperIpc | null = null;
let client: net.Socket | null = null;
afterEach(async () => {
    /* the client goes first: a server stopped under a client still writing (a test that failed
     * mid-write) gives the client an EPIPE no test handles, which hides the real failure */
    client?.destroy();
    client = null;
    await ipc?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
});

async function started() {
    /* Short path: Unix socket paths are limited to ~100 bytes. */
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsipc-'));
    const sock = path.join(dir, 's');
    const messages: WrapperMessage[] = [];
    const gone: string[] = [];
    /* a fake /proc: pid 4242 is a wrapper started at tick 777; others have exited */
    const readStat = (pid: number): ProcStat | null =>
        pid === 4242 ? { ppid: 1, startTime: '777' } : null;
    ipc = new LaunchWrapperIpc(
        sock,
        { onMessage: m => messages.push(m), onGameGone: g => gone.push(g) },
        readStat,
    );
    await ipc.start();
    const conn = net.createConnection(sock);
    client = conn;
    await new Promise(r => conn.once('connect', r));
    return { sock, conn, messages, gone };
}
const settle = () => new Promise(r => setTimeout(r, 30));

describe('LaunchWrapperIpc', () => {
    it('creates an owner-only socket and reports a connected wrapper', async () => {
        const { sock } = await started();
        expect(fs.statSync(sock).mode & 0o777).toBe(0o600);
        await settle();
        expect(ipc?.hasBridge()).toBe(true);
    });

    it('parses one message per line, across chunk boundaries', async () => {
        const { conn, messages } = await started();
        const line = JSON.stringify({ type: 'bridge:state', gameId: 'g', state });
        conn.write(line.slice(0, 10));
        conn.write(
            line.slice(10) +
                '\n' +
                JSON.stringify({ type: 'bridge:unsupported', detail: 'x.exe' }) +
                '\n',
        );
        await settle();
        expect(messages.map(m => m.type)).toEqual(['bridge:state', 'bridge:unsupported']);
    });

    it('skips noise and malformed lines (warning once) and keeps going', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { conn, messages } = await started();
        conn.write('not json\n{"type":"bridge:state"}\n{"type":"bridge:state"}\n\n');
        conn.write(JSON.stringify({ type: 'bridge:stopped', gameId: 'g' }) + '\n');
        await settle();
        expect(messages.map(m => m.type)).toEqual(['bridge:stopped']);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    it('closes a connection whose line outgrows any state, and still takes a full-size one', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { conn, messages } = await started();
        const big = { ...state, pad: 'x'.repeat(STATE_LIMITS.stateJsonChars - 1024) };
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state: big }) + '\n');
        /* half a megabyte takes longer than a settle to cross and parse on a loaded machine;
         * the wait has room and isn't a budget */
        await vi.waitFor(() => expect(messages.map(m => m.type)).toEqual(['bridge:state']), {
            timeout: 5000,
        });
        const closed = new Promise(r => conn.once('close', r));
        conn.write('x'.repeat(MAX_IPC_LINE_CHARS + 1));
        await closed;
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('longer than any state'));
        warn.mockRestore();
    });

    it('a wrapper that streamed a game and disconnects means the game is gone', async () => {
        const { conn, gone } = await started();
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
        await settle();
        conn.end();
        await settle();
        expect(gone).toEqual(['g']);
        expect(ipc?.hasBridge()).toBe(false);
    });

    /* "Closing the sandbox" item 4: only a connected wrapper's descendants are read */
    it('knows a wrapper by its hello, pinned to its start time, until it disconnects', async () => {
        const { conn, messages } = await started();
        conn.write(JSON.stringify({ type: 'bridge:hello', pid: 4242 }) + '\n');
        await settle();
        expect(ipc?.wrappers()).toEqual([{ pid: 4242, startTime: '777' }]);
        expect(ipc?.hasUnintroduced()).toBe(false);
        expect(messages).toEqual([]);
        conn.end();
        await settle();
        expect(ipc?.wrappers()).toEqual([]);
    });

    it('knows no wrapper that sent no hello (one from an older bundle)', async () => {
        const { conn } = await started();
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
        await settle();
        expect(ipc?.wrappers()).toEqual([]);
        expect(ipc?.hasUnintroduced()).toBe(true);
    });

    it('knows no wrapper whose pid has exited', async () => {
        const { conn } = await started();
        conn.write(JSON.stringify({ type: 'bridge:hello', pid: 5000 }) + '\n');
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
        await settle();
        expect(ipc?.hasBridge()).toBe(true);
        expect(ipc?.wrappers()).toEqual([]);
        expect(ipc?.hasUnintroduced()).toBe(true);
    });

    it('stop removes the socket file', async () => {
        const { sock, conn } = await started();
        conn.destroy();
        await ipc?.stop();
        ipc = null;
        expect(fs.existsSync(sock)).toBe(false);
    });
});

describe('socketPathProblem (#41)', () => {
    const pathOf = (bytes: number) => '/' + 'a'.repeat(bytes - 1);

    it.each([
        ['darwin', 103, null],
        ['linux', 107, null],
    ] as const)('takes a %s path of %i bytes', (platform, bytes, problem) => {
        expect(socketPathProblem(pathOf(bytes), platform)).toBe(problem);
    });

    it('refuses a macOS path of 104 bytes, naming the limit and the path', () => {
        const long = pathOf(104);
        expect(socketPathProblem(long, 'darwin')).toBe(
            `the socket path is 104 bytes, past the 103 a unix socket may have on darwin: ${long} (set GAMESLATE_SOCK to a shorter one)`,
        );
    });

    it('allows on Linux what macOS refuses, up to 107', () => {
        expect(socketPathProblem(pathOf(104), 'linux')).toBeNull();
        expect(socketPathProblem(pathOf(108), 'linux')).toMatch(/past the 107/);
    });

    it('is checked before the daemon listens, so the error says why', async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsipc-'));
        const sock = path.join(dir, 'x'.repeat(200));
        ipc = new LaunchWrapperIpc(sock, {
            onMessage: () => undefined,
            onGameGone: () => undefined,
        });
        await expect(ipc.start()).rejects.toThrow(/the socket path is \d+ bytes, past the/);
    });
});
