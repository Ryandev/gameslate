import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IpcMessageParsed } from './boundaries.js';
import { LaunchWrapperIpc } from './ipc-server.js';

const state = { locationId: 'a', inventory: [], objectives: {}, flags: {} };

let dir = '';
let ipc: LaunchWrapperIpc | null = null;
afterEach(async () => {
    await ipc?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
});

async function started() {
    /* Short path: Unix socket paths are limited to ~100 bytes. */
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsipc-'));
    const sock = path.join(dir, 's');
    const messages: IpcMessageParsed[] = [];
    const gone: string[] = [];
    ipc = new LaunchWrapperIpc(sock, {
        onMessage: m => messages.push(m),
        onGameGone: g => gone.push(g),
    });
    await ipc.start();
    const conn = net.createConnection(sock);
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

    it('a wrapper that streamed a game and disconnects means the game is gone', async () => {
        const { conn, gone } = await started();
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
        await settle();
        conn.end();
        await settle();
        expect(gone).toEqual(['g']);
        expect(ipc?.hasBridge()).toBe(false);
    });

    it('stop removes the socket file', async () => {
        const { sock, conn } = await started();
        conn.destroy();
        await ipc?.stop();
        ipc = null;
        expect(fs.existsSync(sock)).toBe(false);
    });
});
