import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { ServerWsMessageSchema } from '@gameslate/sdk';
import { GameSlateDaemon } from '../server.js';

/* GUIDES-18: a guide saved or removed on one screen reaches the screens already open, through
 * the live socket, as a nudge that names nothing: the list is read from the PC's own page. */

let tmp = '';
const open: WebSocket[] = [];
let daemon: GameSlateDaemon | null = null;

afterEach(async () => {
    for (const ws of open.splice(0)) ws.close();
    await daemon?.stop();
    daemon = null;
    fs.rmSync(tmp, { recursive: true, force: true });
});

/** a screen: every frame it was sent, as the text that crossed the socket */
async function screen(port: number): Promise<{ texts: string[] }> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    open.push(ws);
    const texts: string[] = [];
    await new Promise<void>(resolve => {
        ws.on('message', (d: Buffer) => {
            const text = d.toString('utf8');
            texts.push(text);
            if (ServerWsMessageSchema.parse(JSON.parse(text)).type === 'hello') resolve();
        });
    });
    return { texts };
}

const post = (port: number, route: string, body: object) =>
    fetch(`http://127.0.0.1:${port}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });

const NUDGE = '{"type":"guides:changed"}';

async function seen(texts: string[], count: number): Promise<void> {
    for (let i = 0; i < 300 && texts.filter(t => t === NUDGE).length < count; i++)
        await new Promise(r => setTimeout(r, 20));
}

describe('guides on every open screen', () => {
    /* real sockets and a real daemon: its own timeout, not a budget under test */
    it('GUIDES-18: a save and a removal each reach every screen already open, as exactly the nudge', async () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-guide-live-'));
        daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: path.join(tmp, 's.sock'),
            network: { saved: false, fixed: false },
            guideFetch: () => Promise.resolve(new Response('ok')),
        });
        await daemon.start();
        const first = await screen(daemon.port);
        const second = await screen(daemon.port);

        const saved = await post(daemon.port, '/api/guides', {
            gameId: 'g',
            url: 'https://www.ign.com/guides/x',
        });
        expect(saved.status).toBe(200);
        await seen(first.texts, 1);
        await seen(second.texts, 1);
        for (const { texts } of [first, second])
            expect(texts.filter(t => t.includes('guides'))).toEqual([NUDGE]);

        const reply: unknown = await saved.json();
        const id =
            typeof reply === 'object' && reply !== null && 'guide' in reply
                ? (reply.guide as { id: string }).id
                : '';
        await post(daemon.port, '/api/guides/remove', { gameId: 'g', id });
        await seen(first.texts, 2);
        await seen(second.texts, 2);
        for (const { texts } of [first, second])
            expect(texts.filter(t => t.includes('guides'))).toEqual([NUDGE, NUDGE]);
    }, 30_000);

    it('GUIDES-18: a nudge that carries anything is not a message the page knows', () => {
        expect(
            ServerWsMessageSchema.safeParse({ type: 'guides:changed', gameId: 'g' }).success,
        ).toBe(false);
        expect(ServerWsMessageSchema.safeParse(JSON.parse(NUDGE)).success).toBe(true);
    });
});
