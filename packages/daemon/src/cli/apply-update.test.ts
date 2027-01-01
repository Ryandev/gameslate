import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askGame, runApplyUpdate, runToEnd, servicePort, updaterOptions } from './apply-update.js';

/* the build writes both in (UPDATES-11, UPDATES-35): null here, which would pass for "not passed on" */
vi.mock('../updates/tester-updater.js', async original => ({
    ...(await original<object>()),
    UPDATE_ROOT_KEY: 'the root key of this build',
}));
vi.mock('../updates/statement-floor.js', async original => ({
    ...(await original<object>()),
    BUILT_IN_STATEMENT_FLOOR: { serial: 7, sha256: 'a', keyId: 'b' },
}));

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

    it('LINUXINSTALL-64: an answer that sends it elsewhere, or that is longer than one of Mabel’s, is none', async () => {
        const elsewhere = await answering(200, '{"ok":true,"activeGameId":null}');
        const sends = http.createServer((_req, res) =>
            res.writeHead(302, { Location: `http://127.0.0.1:${elsewhere.port}/healthz` }).end(),
        );
        sends.listen(0, '127.0.0.1');
        await once(sends, 'listening');
        const at = sends.address();
        const long = await answering(
            200,
            `{"ok":true,"activeGameId":null,"more":"${'x'.repeat(5000)}"}`,
        );
        try {
            expect(await askGame(typeof at === 'object' && at !== null ? at.port : 0)).toBeNull();
            expect(elsewhere.asked).toEqual([]);
            expect(await askGame(long.port)).toBeNull();
        } finally {
            await new Promise(done => sends.close(done));
            await elsewhere.close();
            await long.close();
        }
    });

    it('LINUXINSTALL-64: the port is the one Mabel’s service is set to, the last one named', async () => {
        const says = (text: string) => servicePort(['sh', '-c', `echo "${text}"`]);
        expect(await says('MABEL_PORT=4310')).toBe(4310);
        expect(await says('MABEL_PORT=4310 OTHER=x MABEL_PORT=4444 MABEL_NETWORK_ACCESS=off')).toBe(
            4444,
        );
        expect(await says('NOT_MABEL_PORT=1')).toBeNull();
        expect(await servicePort(['no-such-program-here'])).toBeNull();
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
    it('LINUXINSTALL-60: checks with the root key and the statement floor this build holds', () => {
        const options = updaterOptions({
            bundleDir: '/nowhere',
            configDir: '/nowhere/config',
            socketPath: '/nowhere/run/mabel.sock',
            port: 1,
            version: '2.6.0',
            fetchFor: () => () => Promise.reject(new Error('nothing is fetched')),
        });
        expect(options.rootKey).toBe('the root key of this build');
        expect(options.floor).toMatchObject({ serial: 7 });
    });

    it('LINUXINSTALL-64: reads the Updates switch from Mabel’s settings and the install beside it', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-apply-update-'));
        try {
            const options = updaterOptions({
                bundleDir: dir,
                configDir: path.join(dir, 'config'),
                socketPath: path.join(dir, 'run/mabel.sock'),
                port: 1,
                version: '2.6.0',
                fetchFor: () => () => Promise.reject(new Error('nothing is fetched')),
            });
            expect(options.isSwitchOn()).toBe(true);
            fs.writeFileSync(path.join(dir, 'updates-start-off'), '');
            expect(options.isSwitchOn()).toBe(false);
            fs.rmSync(path.join(dir, 'updates-start-off'));
            fs.mkdirSync(path.join(dir, 'config'));
            fs.writeFileSync(path.join(dir, 'config/updates.json'), '{');
            expect(() => options.isSwitchOn()).toThrow();
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('LINUXINSTALL-66, 69: takes the request from beside Mabel’s socket, and an install with no version record updates nothing', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-apply-update-'));
        try {
            const pc = {
                bundleDir: path.join(dir, 'mabel'),
                configDir: path.join(dir, 'config'),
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
