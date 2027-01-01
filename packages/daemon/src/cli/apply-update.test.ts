import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askGame, runApplyUpdate, runToEnd } from './apply-update.js';

/* docs/specs/linux-install.md: the real PC behind the Linux updater */

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/* a server on a port of its own that answers every request the same way */
async function answering(status: number, body: string) {
    const asked: string[] = [];
    const server = http.createServer((req, res) => {
        asked.push(req.url ?? '');
        res.writeHead(status).end(body);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const at = server.address();
    const port = typeof at === 'object' && at !== null ? at.port : 0;
    return { port, asked, close: () => new Promise(done => server.close(done)) };
}

describe('whether a game is being read', () => {
    it.each([
        [200, '{"ok":true,"activeGameId":"a-game","seq":4}', { reading: true }],
        [200, '{"ok":true,"activeGameId":null,"seq":0}', { reading: false }],
        [200, '{"ok":true}', null],
        [200, '<html>another program</html>', null],
        [403, '{"ok":true,"activeGameId":null}', null],
    ])('LINUXINSTALL-64: %i %s', async (status, body, said) => {
        const mabel = await answering(status, body);
        try {
            expect(await askGame(mabel.port)).toEqual(said);
            expect(mabel.asked).toEqual(['/healthz']);
        } finally {
            await mabel.close();
        }
    });

    it('LINUXINSTALL-64: a Mabel that isn’t there didn’t say', async () => {
        const gone = await answering(200, '');
        await gone.close();
        expect(await askGame(gone.port)).toBeNull();
    });
});

describe('runToEnd', () => {
    it('says what a program ended with, and null for one that was killed', async () => {
        expect(await runToEnd('sh', ['-c', 'exit 12'])).toBe(12);
        expect(await runToEnd('sh', ['-c', 'kill -KILL $$'])).toBeNull();
        await expect(runToEnd('no-such-program-here', [])).rejects.toThrow('ENOENT');
    });
});

describe('mabel apply-update', () => {
    it('LINUXINSTALL-66, 69: takes the request from beside Mabel’s socket, and an install with no version record updates nothing', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-apply-update-'));
        try {
            const pc = {
                bundleDir: path.join(dir, 'mabel'),
                socketPath: path.join(dir, 'run/mabel.sock'),
                port: 1,
                version: '2.6.0',
                fetchFor: () => () => Promise.reject(new Error('nothing is fetched')),
            };
            fs.mkdirSync(pc.bundleDir);
            fs.mkdirSync(path.dirname(pc.socketPath));
            const request = path.join(dir, 'run/update-now');
            fs.writeFileSync(request, '');
            expect(await runApplyUpdate(pc)).toBe(0);
            expect(fs.existsSync(request)).toBe(false);
            const result: unknown = JSON.parse(
                fs.readFileSync(path.join(pc.bundleDir, 'update/result.json'), 'utf8'),
            );
            expect(result).toMatchObject({
                installed: '2.6.0',
                outcome: { kind: 'off', reason: 'not-a-release' },
            });
            await expect(runApplyUpdate({ ...pc, socketPath: null })).rejects.toThrow('no folder');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
