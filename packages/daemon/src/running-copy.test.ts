import type * as Sources from '@gameslate/sources';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hostIdentity, hostNamesFor } from './host-names.js';
import {
    actOnPortHolder,
    appendOrSay,
    findPortHolder,
    OPEN_EXIT,
    type PortHolder,
} from './running-copy.js';
import { GameSlateDaemon } from './server.js';

/* the daemon asks the current OS about the desktop: pinned to the OS the tests run on, or Linux
 * where there is none (a Mac, which GameSlate doesn't support) */
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor(process.platform === 'win32' ? 'win32' : 'linux'),
    };
});

const { hostname, mdnsFqdn } = hostIdentity(os.hostname());
const OWN_NAMES = hostNamesFor(hostname, mdnsFqdn);

function portOf(server: net.Server): number {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('not listening');
    return address.port;
}

async function listening<S extends net.Server>(server: S): Promise<S> {
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    return server;
}

const closing = (server: net.Server) => new Promise<void>(r => server.close(() => r()));

describe('findPortHolder (TRAY-14)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-running-copy-'));
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    beforeAll(() => daemon.start());
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('TRAY-14: a running GameSlate daemon is told by its own answer', async () => {
        expect(await findPortHolder(daemon.port, OWN_NAMES)).toEqual({ kind: 'gameslate' });
    });

    it('TRAY-14: a GameSlate answering for other names is not taken for this one', async () => {
        const holder = await findPortHolder(daemon.port, ['other.local', 'gameslate-other.local']);
        expect(holder.kind).toBe('other');
    });

    it('TRAY-14: a free port is nothing, so GameSlate starts', async () => {
        const server = await listening(net.createServer());
        const port = portOf(server);
        await closing(server);
        expect(await findPortHolder(port, OWN_NAMES)).toEqual({ kind: 'nothing' });
    });

    it.each([
        [
            'another web server',
            (_req: http.IncomingMessage, res: http.ServerResponse) => {
                res.writeHead(404);
                res.end('not here');
            },
            /web server that isn't GameSlate: it answered \/api\/hostnames with HTTP 404/,
        ],
        [
            'a server answering with something other than JSON',
            (_req: http.IncomingMessage, res: http.ServerResponse) => {
                res.writeHead(200);
                res.end('<html>');
            },
            /something other than JSON/,
        ],
        [
            'a server answering in another shape',
            (_req: http.IncomingMessage, res: http.ServerResponse) => {
                res.writeHead(200);
                res.end(JSON.stringify({ ok: true }));
            },
            /in another shape/,
        ],
        [
            'a server answering for other names',
            (_req: http.IncomingMessage, res: http.ServerResponse) => {
                res.writeHead(200);
                res.end(JSON.stringify({ names: ['elsewhere.local'] }));
            },
            /for other names \(elsewhere\.local\)/,
        ],
        [
            'a server sending more than GameSlate ever would',
            (_req: http.IncomingMessage, res: http.ServerResponse) => {
                res.writeHead(200);
                res.end(JSON.stringify({ names: [...OWN_NAMES, 'x'.repeat(64 * 1024)] }));
            },
            /with over 16384 bytes/,
        ],
    ])('TRAY-14: %s holds the port: other, saying what answered', async (_what, handle, said) => {
        const server = await listening(http.createServer(handle));
        try {
            const holder = await findPortHolder(portOf(server), OWN_NAMES);
            expect(holder.kind).toBe('other');
            expect(holder.kind === 'other' && holder.found).toMatch(said);
        } finally {
            await closing(server);
        }
    });

    it("TRAY-14: a program that doesn't speak HTTP holds the port: other", async () => {
        const sockets: net.Socket[] = [];
        const server = await listening(
            net.createServer(socket => {
                sockets.push(socket);
                socket.end('SSH-2.0-not-a-web-server\r\n');
            }),
        );
        try {
            const holder = await findPortHolder(portOf(server), OWN_NAMES);
            expect(holder.kind).toBe('other');
            expect(holder.kind === 'other' && holder.found).toMatch(
                /doesn't answer as a web server does \(Parse Error/,
            );
        } finally {
            for (const s of sockets) s.destroy();
            await closing(server);
        }
    });

    it('TRAY-14: a program that never answers is unanswered (not taken for another program) once the wait runs out', async () => {
        const sockets: net.Socket[] = [];
        const server = await listening(net.createServer(s => sockets.push(s)));
        try {
            const holder = await findPortHolder(portOf(server), OWN_NAMES, 200);
            expect(holder).toEqual({ kind: 'unanswered', why: 'no answer in 0.2 s' });
        } finally {
            for (const s of sockets) s.destroy();
            await closing(server);
        }
    });
    it('TRAY-14: a holder that drops the connection (a GameSlate restarting) is unanswered, not another program', async () => {
        const server = await listening(net.createServer(socket => socket.destroy()));
        try {
            const holder = await findPortHolder(portOf(server), OWN_NAMES, 4000);
            expect(holder.kind).toBe('unanswered');
            expect(holder.kind === 'unanswered' && holder.why).toMatch(/hang up|ECONNRESET/);
        } finally {
            await closing(server);
        }
    });

    it('TRAY-14: a holder that cuts its answer off is unanswered at once, not at the deadline', async () => {
        const server = await listening(
            http.createServer((_req, res) => {
                res.writeHead(200, { 'Content-Length': '100' });
                res.write('{"names":');
                setTimeout(() => res.socket?.destroy(), 20);
            }),
        );
        try {
            const holder = await findPortHolder(portOf(server), OWN_NAMES, 4000);
            expect(holder).toEqual({ kind: 'unanswered', why: 'aborted' });
        } finally {
            await closing(server);
        }
    });

    it('TRAY-14: a program that answers a byte at a time is unanswered once the whole wait runs out', async () => {
        const drips: ReturnType<typeof setInterval>[] = [];
        const server = await listening(
            http.createServer((_req, res) => {
                res.writeHead(200);
                drips.push(setInterval(() => res.write(' '), 50));
            }),
        );
        try {
            const holder = await findPortHolder(portOf(server), OWN_NAMES, 300);
            expect(holder).toEqual({ kind: 'unanswered', why: 'no answer in 0.3 s' });
        } finally {
            for (const d of drips) clearInterval(d);
            server.closeAllConnections();
            await closing(server);
        }
    });
});

describe('actOnPortHolder (TRAY-14)', () => {
    const page = { program: 'explorer.exe', url: 'http://192.168.1.20:4310/' };
    async function act(holder: PortHolder, openAllowed = true, opens = true) {
        const openPage = vi.fn(() => Promise.resolve(opens));
        const said: string[] = [];
        const logged: string[] = [];
        const code = await actOnPortHolder(holder, {
            port: 4310,
            page,
            openAllowed,
            openPage,
            say: l => said.push(l),
            logLines: ls => logged.push(...ls),
        });
        return { code, openPage, said, logged };
    }

    it('TRAY-14: a GameSlate on the port is opened in the browser, exiting 0 (never 75, a restart)', async () => {
        const r = await act({ kind: 'gameslate' });
        expect(r.openPage).toHaveBeenCalledExactlyOnceWith(page);
        expect(r.code).toBe(0);
        expect(OPEN_EXIT.opened).toBe(0);
        expect(r.logged).toEqual([]);
    });

    it("TRAY-14: a browser that won't start ends with 13, so GameSlate.cmd's window stops on it", async () => {
        const r = await act({ kind: 'gameslate' }, true, false);
        expect(r.openPage).toHaveBeenCalledOnce();
        expect(r.code).toBe(13);
        expect(OPEN_EXIT.notOpened).toBe(13);
    });

    it('TRAY-14: with GAMESLATE_OPEN_PAGE=0 (CI), the page is named, not opened', async () => {
        const r = await act({ kind: 'gameslate' }, false);
        expect(r.openPage).not.toHaveBeenCalled();
        expect(r.code).toBe(OPEN_EXIT.opened);
        expect(r.said.join('\n')).toContain(page.url);
    });

    it('TRAY-14: a free port starts GameSlate (10), opening nothing', async () => {
        const r = await act({ kind: 'nothing' });
        expect(r.code).toBe(10);
        expect(r.openPage).not.toHaveBeenCalled();
    });

    it('TRAY-14: another program on the port is said, with the port and what answered, in the log too (11)', async () => {
        const r = await act({
            kind: 'other',
            found: 'a web server that isn’t GameSlate: it answered HTTP 404',
        });
        expect(r.code).toBe(11);
        expect(r.openPage).not.toHaveBeenCalled();
        expect(r.logged.join('\n')).toMatch(/another program holds its port, 4310/);
        expect(r.logged.join('\n')).toContain('answered HTTP 404');
    });
});

describe('actOnPortHolder, no answer (TRAY-14)', () => {
    it("TRAY-14: no answer is said as no answer, with GameSlate's tray named, never as another program (12)", async () => {
        const logged: string[] = [];
        const openPage = vi.fn(() => Promise.resolve(true));
        const code = await actOnPortHolder(
            { kind: 'unanswered', why: 'no answer in 10 s' },
            {
                port: 4310,
                page: { program: 'explorer.exe', url: 'http://192.168.1.20:4310/' },
                openAllowed: true,
                openPage,
                say: () => {},
                logLines: ls => logged.push(...ls),
            },
        );
        expect(code).toBe(12);
        expect(openPage).not.toHaveBeenCalled();
        const said = logged.join('\n');
        expect(said).toMatch(/can't tell what holds its port, 4310: no answer in 10 s/);
        expect(said).toMatch(/GameSlate's icon is in the tray/);
        expect(said).not.toMatch(/another program holds its port/);
    });
});

describe('appendOrSay (TRAY-14)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-running-log-'));
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it("TRAY-14: appends the lines to GameSlate.log in Windows' line ends", () => {
        const log = path.join(tmp, 'GameSlate.log');
        fs.writeFileSync(log, 'GameSlate is starting.\r\n');
        const said: string[] = [];
        appendOrSay(log, ['held', '  found'], l => said.push(l));
        expect(fs.readFileSync(log, 'utf8')).toBe('GameSlate is starting.\r\nheld\r\n  found\r\n');
        expect(said).toEqual([]);
    });

    it('TRAY-14: a log that refuses the lines (held open by a running GameSlate) is said in the window, not a crash', () => {
        const said: string[] = [];
        /* a folder in the log's place refuses an append, as a log another writer holds does */
        appendOrSay(tmp, ['held', '  found'], l => said.push(l));
        expect(said).toEqual([expect.stringMatching(/^ {2}\(not written to GameSlate\.log: /)]);
    });
});
