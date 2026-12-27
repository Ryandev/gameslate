import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import { BuildQuestion } from './build-question.js';

/* "Not now" to the build question, kept by the core (FIRSTRUN-12). */

const dirs: string[] = [];
const tmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-build-question-'));
    dirs.push(dir);
    return dir;
};
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const SOH = { gameId: 'oot', pluginId: 'soh' };

describe('what is kept', () => {
    it('FIRSTRUN-12: a not now is kept for that game and plugin, after a restart too, with their ids and nothing else', () => {
        const dir = tmp();
        const lines: string[] = [];
        const first = new BuildQuestion(dir, l => lines.push(l));
        expect(first.declined()).toEqual([]);
        expect(first.set(SOH, true)).toBeNull();
        expect(first.set(SOH, true)).toBeNull();
        expect(first.declined()).toEqual([SOH]);
        expect(new BuildQuestion(dir, () => {}).declined()).toEqual([SOH]);
        expect(JSON.parse(fs.readFileSync(path.join(dir, 'build-question.json'), 'utf8'))).toEqual({
            declined: [SOH],
        });
        expect(lines).toEqual([]);
    });

    it('FIRSTRUN-12: another game of the same plugin is not declined, and forgetting is by that game', () => {
        const q = new BuildQuestion(tmp(), () => {});
        q.set(SOH, true);
        q.set({ gameId: 'mm', pluginId: 'soh' }, true);
        q.set(SOH, false);
        expect(q.declined()).toEqual([{ gameId: 'mm', pluginId: 'soh' }]);
    });

    it('FIRSTRUN-12: the same game of another plugin is its own answer', () => {
        const q = new BuildQuestion(tmp(), () => {});
        q.set(SOH, true);
        q.set({ gameId: 'oot', pluginId: 'other' }, true);
        q.set({ gameId: 'oot', pluginId: 'other' }, false);
        expect(q.declined()).toEqual([SOH]);
    });

    it('FIRSTRUN-12: a memory that is damaged or holds anything more is read as no one said not now, and said in the log', () => {
        for (const bad of [
            '{',
            '{"declined":[{"gameId":"a","pluginId":"soh","name":"x"}]}',
            '[]',
        ]) {
            const dir = tmp();
            fs.writeFileSync(path.join(dir, 'build-question.json'), bad);
            const lines: string[] = [];
            expect(new BuildQuestion(dir, l => lines.push(l)).declined()).toEqual([]);
            expect(lines[0]).toContain('is damaged');
        }
    });

    it('FIRSTRUN-12: a memory that cannot be written is said, and nothing changes', () => {
        const dir = tmp();
        fs.writeFileSync(path.join(dir, 'blocker'), 'a file where the folder should be');
        const q = new BuildQuestion(path.join(dir, 'blocker'), () => {});
        expect(q.set(SOH, true)).toBe("GameSlate couldn't save that");
        expect(q.declined()).toEqual([]);
    });

    it('FIRSTRUN-12: it stops at a number of games, so a device that may change plugins cannot fill the disk', () => {
        const q = new BuildQuestion(tmp(), () => {});
        for (let i = 0; i < 500; i++)
            expect(q.set({ gameId: `g${i}`, pluginId: 'soh' }, true)).toBeNull();
        expect(q.set({ gameId: 'one-more', pluginId: 'soh' }, true)).toBe(
            "GameSlate can't remember any more games",
        );
        expect(q.declined()).toHaveLength(500);
    });
});

let daemon: GameSlateDaemon;
let dir: string;
beforeAll(async () => {
    dir = tmp();
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
    daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    await daemon.start();
});
afterAll(async () => {
    await daemon.stop();
});

function pc(method: string, body?: string) {
    return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
        http.request(
            {
                host: '127.0.0.1',
                port: daemon.port,
                method,
                path: '/api/build-question',
                agent: false,
                headers: { host: `localhost:${daemon.port}`, 'content-type': 'application/json' },
            },
            res => {
                const chunks: Buffer[] = [];
                res.on('data', (c: Buffer) => chunks.push(c));
                res.on('end', () =>
                    resolve({
                        status: res.statusCode ?? 0,
                        body: JSON.parse(Buffer.concat(chunks).toString() || 'null'),
                    }),
                );
            },
        )
            .on('error', reject)
            .end(body);
    });
}

describe('the routes, on a running daemon', () => {
    it('FIRSTRUN-12: the PC’s page says not now, reads it back, and takes it back', async () => {
        const said = await pc('POST', JSON.stringify({ ...SOH, declined: true }));
        expect(said).toEqual({ status: 200, body: { declined: [SOH] } });
        expect(await pc('GET')).toEqual({ status: 200, body: { declined: [SOH] } });
        const back = await pc('POST', JSON.stringify({ ...SOH, declined: false }));
        expect(back.body).toEqual({ declined: [] });
    });

    it.each([
        ['an extra field (a name, a path)', { ...SOH, declined: true, name: 'Ocarina' }],
        ['an id that is no plugin id', { gameId: 'oot', pluginId: '../x', declined: true }],
        ['no answer', SOH],
        ['an empty game id', { gameId: '', pluginId: 'soh', declined: true }],
    ])('FIRSTRUN-12: %s is refused and keeps nothing', async (_what, body) => {
        expect((await pc('POST', JSON.stringify(body))).status).toBe(400);
        expect(daemon.buildQuestion.declined()).toEqual([]);
    });

    it('FIRSTRUN-12: a body that is not JSON, or too large, is refused', async () => {
        expect((await pc('POST', '{')).status).toBe(400);
        expect((await pc('POST', 'x'.repeat(5000))).status).toBe(413);
    });
});
