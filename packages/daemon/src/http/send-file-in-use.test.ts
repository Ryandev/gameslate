import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Duplex } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { FsAssetStore } from '../assets/store.js';
import { sendFile } from './static-files.js';

/*
 * A page that takes its time over a file, while a map build replaces that file. The Windows CI job
 * runs this too: there the replace itself is refused while the file is open.
 */

/* more than every buffer on the way, and random, so gzip can't shrink it: the send is still going
 * for as long as the page doesn't read */
const BIG_BYTES = 4 * 1024 * 1024;

/* A page's end of the connection that takes nothing until told. Not a real socket: Windows took
 * all of a 32 MB send into its own buffers while the page read none of it (CI, 2026-12-28). */
class SlowPage extends Duplex {
    bytes = 0;
    private reading = false;
    private held: (() => void) | null = null;

    override _read(): void {
        /* a page sends nothing more after its request */
    }

    override _write(chunk: Buffer, _encoding: BufferEncoding, taken: () => void): void {
        this.bytes += chunk.length;
        if (this.reading) taken();
        else this.held = taken;
        this.emit('offered');
    }

    readOn(): void {
        this.reading = true;
        this.held?.();
    }
}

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
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    /* asks for the file, and comes back once the answer has begun to arrive */
    async function ask(file: string, encoding: string) {
        const page = new SlowPage();
        const socket = page as unknown as Socket;
        const req = new http.IncomingMessage(socket);
        req.method = 'GET';
        req.url = `/${file}`;
        req.headers = { 'accept-encoding': encoding };
        const res = new http.ServerResponse(req);
        res.assignSocket(socket);
        const begun = once(page, 'offered');
        sendFile(req, res, path.join(dir, file), {});
        await begun;
        return { page, res };
    }

    it.each([
        ['plain', 'atlas.png', 'identity'],
        ['gzipped', 'manifest.json', 'gzip'],
    ])(
        'ASSETS-69: is not open while it is sent, so a build can replace it (%s)',
        async (_, file, encoding) => {
            const at = path.join(dir, file);
            fs.writeFileSync(at, crypto.randomBytes(BIG_BYTES));
            const { page, res } = await ask(file, encoding);
            expect(res.statusCode).toBe(200);
            expect(res.writableFinished).toBe(false);
            expect(openFiles()).not.toContain(fs.realpathSync(at));

            /* the build's own replace, with its own waits: the page is slower than any of them */
            new FsAssetStore(dir).writeAtomic(file, 'new');
            expect(res.writableFinished).toBe(false);
            expect(fs.readFileSync(at, 'utf8')).toBe('new');

            /* and the page still gets the whole of what it asked for */
            const sent = once(res, 'finish');
            page.readOn();
            await sent;
            expect(page.bytes).toBeGreaterThan(BIG_BYTES);
        },
    );
});
