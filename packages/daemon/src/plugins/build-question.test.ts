import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BuildQuestion, UNKNOWN_GAME } from './build-question.js';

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

/* the route itself, on a bare server (who may call it is route-levels.test.ts's table) */
let server: http.Server;
let port = 0;
const store = new BuildQuestion(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gs-build-question-routes-')),
    () => {},
);
store.offeredBy(e => e.gameId === 'oot' && e.pluginId === 'soh');
beforeAll(async () => {
    const post = store.routes().find(r => r.method === 'POST');
    server = http.createServer((req, res) => post?.handle(req, res, ''));
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
});
afterAll(() => server.close());

const send = async (body: string) => {
    const resp = await fetch(`http://127.0.0.1:${port}/api/build-question`, {
        method: 'POST',
        body,
    });
    return { status: resp.status, body: (await resp.json()) as unknown };
};

describe('the route', () => {
    it('FIRSTRUN-12: there is no GET: the memory is read in GET /api/plugins, one place', () => {
        expect(store.routes().map(r => r.method)).toEqual(['POST']);
    });

    it('FIRSTRUN-12: says not now and takes it back, for a game a plugin offers', async () => {
        expect(await send(JSON.stringify({ ...SOH, declined: true }))).toEqual({
            status: 200,
            body: { ok: true },
        });
        expect(store.isDeclined('oot', 'soh')).toBe(true);
        await send(JSON.stringify({ ...SOH, declined: false }));
        expect(store.isDeclined('oot', 'soh')).toBe(false);
    });

    it('FIRSTRUN-12: a game no loaded plugin offers is refused and keeps nothing, so the memory cannot be filled with made-up games', async () => {
        for (const entry of [
            { gameId: 'made-up', pluginId: 'soh' },
            { gameId: 'oot', pluginId: 'other' },
        ]) {
            const said = await send(JSON.stringify({ ...entry, declined: true }));
            expect(said).toEqual({ status: 400, body: { error: UNKNOWN_GAME } });
        }
        expect(store.declined()).toEqual([]);
    });

    it.each([
        ['an extra field (a name, a path)', { ...SOH, declined: true, name: 'Ocarina' }],
        ['an id that is no plugin id', { gameId: 'oot', pluginId: '../x', declined: true }],
        ['no answer', SOH],
        ['an empty game id', { gameId: '', pluginId: 'soh', declined: true }],
    ])('FIRSTRUN-12: %s is refused and keeps nothing', async (_what, body) => {
        expect((await send(JSON.stringify(body))).status).toBe(400);
        expect(store.declined()).toEqual([]);
    });

    it('FIRSTRUN-12: a body that is not JSON, or too large, is refused', async () => {
        expect((await send('{')).status).toBe(400);
        expect((await send('x'.repeat(5000))).status).toBe(413);
    });
});
