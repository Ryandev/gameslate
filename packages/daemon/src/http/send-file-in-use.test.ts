import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FsAssetStore } from '../assets/store.js';
import { sendFile } from './static-files.js';

/*
 * A page that takes its time over a file, while a map build replaces that file. The Windows CI job
 * runs this too: there the replace itself is refused while the file is open.
 */

/* far more than two sockets can hold between them, and random, so gzip can't shrink it: the send
 * is still going for as long as the page doesn't read */
const BIG_BYTES = 32 * 1024 * 1024;

/* the open files of this process, where /proc lists them; none are known on Windows, whose own
 * refusal to replace an open file is the check there */
function openFiles(): string[] {
    if (process.platform !== 'linux') return [];
    return fs.readdirSync('/proc/self/fd').flatMap(fd => {
        try {
            return [fs.readlinkSync(`/proc/self/fd/${fd}`)];
        } catch {
            /* Recovered: the descriptor readdir itself used is closed again by now */
            return [];
        }
    });
}

describe('a file sent to a page that reads slowly', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-send-'));
    const responses: http.ServerResponse[] = [];
    let server: http.Server;
    let base = '';
    beforeAll(async () => {
        server = http.createServer((req, res) => {
            responses.push(res);
            sendFile(req, res, path.join(dir, (req.url ?? '/').slice(1)), {});
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => {
        server.close();
        server.closeAllConnections();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    /* the page has the answer's headers, and reads nothing of its body until told */
    const ask = (file: string, encoding: string) =>
        new Promise<http.IncomingMessage>((resolve, reject) => {
            const headers = { 'Accept-Encoding': encoding };
            http.get(`${base}/${file}`, { headers, agent: false }, resolve).on('error', reject);
        });

    async function byteCount(answer: http.IncomingMessage): Promise<number> {
        let bytes = 0;
        for await (const chunk of answer) bytes += (chunk as Buffer).length;
        return bytes;
    }

    it.each([
        ['plain', 'atlas.png', 'identity'],
        ['gzipped', 'manifest.json', 'gzip'],
    ])(
        'ASSETS-69: is not open while it is sent, so a build can replace it (%s)',
        async (_, file, encoding) => {
            const at = path.join(dir, file);
            fs.writeFileSync(at, crypto.randomBytes(BIG_BYTES));
            const answer = await ask(file, encoding);
            expect(answer.statusCode).toBe(200);
            expect(responses.at(-1)?.writableFinished).toBe(false);
            expect(openFiles()).not.toContain(fs.realpathSync(at));

            /* the build's own replace with its own waits, which stop this whole process, the send
             * included: the page is slower than any of them */
            new FsAssetStore(dir).writeAtomic(file, 'new');
            expect(responses.at(-1)?.writableFinished).toBe(false);
            expect(fs.readFileSync(at, 'utf8')).toBe('new');

            /* and the page still gets the whole of what it asked for */
            expect(await byteCount(answer)).toBeGreaterThanOrEqual(BIG_BYTES);
            expect(await byteCount(await ask(file, encoding))).toBe(3);
        },
    );
});
