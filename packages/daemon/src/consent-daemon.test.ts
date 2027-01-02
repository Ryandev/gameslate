import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { deadlineIn } from '@mabelguide/sources';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { GameState } from '@mabelguide/sdk';
import { ReadingAnnouncer } from './attach/launch-wrapper.js';
import {
    ConsentAnswersSchema,
    ConsentStateSchema,
    type ConsentState,
} from './attach/consent-messages.js';
import { ReadingBlocks } from './attach/reading-blocks.js';
import { MabelDaemon } from './server.js';
import { BUILD_ID, pluginListing, writeAllow } from './testing/consent.js';
import { emptyPluginControl } from './testing/plugin-control.js';

/* The daemon as a launch wrapper and a screen meet it: the first-time prompt end to end. */

let tmp = '';
let daemon: MabelDaemon;
let wrapper: net.Socket;
beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-consent-d-'));
    daemon = new MabelDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        localAssetsDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    const control = emptyPluginControl(tmp, undefined, daemon.consent);
    control.setLoaded(pluginListing('g', [{ id: BUILD_ID, name: 'Build' }]));
    daemon.setPluginControl(control);
    await daemon.start();
    wrapper = net.createConnection(path.join(tmp, 's.sock'));
    await new Promise(r => wrapper.once('connect', r));
});
afterEach(async () => {
    wrapper.destroy();
    await daemon.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
});

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'field',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters: { hearts: 3 },
};
it("SETTINGS-107: a daemon refuses plugin routes that can't answer its prompts", () => {
    /* on 2026-12-23 the shipped daemon was wired this way: it asked, and the answer got a 404 */
    expect(() => daemon.setPluginControl(emptyPluginControl(tmp))).toThrow(
        "can't answer this daemon's first-time prompts",
    );
});

const send = (msg: object) => wrapper.write(`${JSON.stringify(msg)}\n`);
const reading = {
    type: 'bridge:reading',
    gameId: 'g',
    program: 'g.elf',
    pid: 4123,
    buildId: BUILD_ID,
};
const stream = () => send({ type: 'bridge:state', gameId: 'g', state });

async function until(done: () => boolean): Promise<void> {
    const passed = deadlineIn(10_000);
    while (!done()) {
        if (passed()) throw new Error('condition never held');
        await new Promise(r => setTimeout(r, 5));
    }
}

async function screen(): Promise<{ got: ConsentState[]; hello: unknown[]; close: () => void }> {
    const got: ConsentState[] = [];
    const hello: unknown[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws`);
    ws.on('message', (d: Buffer) => {
        const json: unknown = JSON.parse(d.toString('utf8'));
        const parsed = ConsentStateSchema.safeParse(json);
        if (parsed.success) got.push(parsed.data);
        else if (
            typeof json === 'object' &&
            json !== null &&
            'type' in json &&
            json.type === 'hello'
        )
            hello.push(json);
    });
    await new Promise(r => ws.once('open', r));
    return { got, hello, close: () => ws.close() };
}

const answer = (promptId: string, choice: string) =>
    fetch(`http://127.0.0.1:${daemon.port}/api/plugins/consent`, {
        method: 'POST',
        body: JSON.stringify({ promptId, answer: choice }),
    });

describe('the first-time read prompt, end to end (SETTINGS-107, 108)', () => {
    it('SETTINGS-107: the game starts and a wrapper streams, but nothing is read until Allow is answered on any screen', async () => {
        const first = await screen();
        const second = await screen();
        send(reading);
        stream();
        await until(() => first.got.some(s => s.prompts.length === 1));
        /* the daemon takes none of it: no game is active, no reading record */
        expect(daemon.activeGame()).toBeNull();
        expect(daemon.readingNow.list()).toEqual([]);
        const id = first.got.at(-1)?.prompts[0]?.promptId ?? '';
        expect((await answer(id, 'allow')).status).toBe(200);
        /* the first answer wins: the same question answered again is refused */
        expect((await answer(id, 'never')).status).toBe(409);
        await until(() => second.got.at(-1)?.prompts.length === 0);
        stream();
        await until(() => daemon.activeGame() === 'g');
        expect(daemon.readingNow.list()).toMatchObject([
            { gameId: 'g', pid: 4123, buildId: BUILD_ID },
        ]);
        first.close();
        second.close();
    });

    it('SETTINGS-108: the answer outlives the daemon: a new one reads at once', async () => {
        send(reading);
        await until(() => daemon.consent.stateFor({ canChange: true }).prompts.length === 1);
        await answer(
            daemon.consent.stateFor({ canChange: true }).prompts[0]?.promptId ?? '',
            'allow',
        );
        const file = path.join(tmp, 'reading-consents.json');
        expect(JSON.parse(fs.readFileSync(file, 'utf8')).entries).toHaveLength(1);
        wrapper.destroy();
        await daemon.stop();
        daemon = new MabelDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: path.join(tmp, 's.sock'),
            network: { saved: false, fixed: false },
        });
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        control.setLoaded(pluginListing('g', [{ id: BUILD_ID, name: 'Build' }]));
        daemon.setPluginControl(control);
        await daemon.start();
        wrapper = net.createConnection(path.join(tmp, 's.sock'));
        await new Promise(r => wrapper.once('connect', r));
        send(reading);
        stream();
        await until(() => daemon.activeGame() === 'g');
    });

    it('SETTINGS-108: a daemon that restarts mid-game is told again what the wrapper opened, and an Allowed build keeps streaming', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        const link = { send: (msg: object) => (send(msg), true) };
        const announcer = new ReadingAnnouncer(link);
        announcer.announce({ ...reading, type: 'bridge:reading' } as never);
        stream();
        await until(() => daemon.activeGame() === 'g');
        wrapper.destroy();
        await daemon.stop();
        daemon = new MabelDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: path.join(tmp, 's.sock'),
            network: { saved: false, fixed: false },
        });
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        control.setLoaded(pluginListing('g', [{ id: BUILD_ID, name: 'Build' }]));
        daemon.setPluginControl(control);
        await daemon.start();
        wrapper = net.createConnection(path.join(tmp, 's.sock'));
        await new Promise(r => wrapper.once('connect', r));
        /* the wrapper's link connected again: it says what it opened, then streams as before */
        announcer.resend();
        stream();
        await until(() => daemon.activeGame() === 'g');
        expect(daemon.readingNow.list()).toMatchObject([
            { gameId: 'g', pid: 4123, buildId: BUILD_ID },
        ]);
        expect(daemon.consent.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('SETTINGS-108: Never shows the player why nothing is read', async () => {
        send(reading);
        await until(() => daemon.consent.stateFor({ canChange: true }).prompts.length === 1);
        await answer(
            daemon.consent.stateFor({ canChange: true }).prompts[0]?.promptId ?? '',
            'never',
        );
        stream();
        const live = await screen();
        expect(live.got).toEqual([]);
        await until(() => live.hello.length === 1);
        expect(live.hello[0]).toMatchObject({
            unsupportedBuild: 'Not read: you chose Never for Game with Demo plugin.',
        });
        expect(daemon.activeGame()).toBeNull();
        live.close();
    });

    it('SETTINGS-296: a wrapper already streaming is not read once live is off, and is again when it is back on', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        const store = (live: boolean) =>
            fs.writeFileSync(
                path.join(tmp, 'permissions.json'),
                JSON.stringify({
                    version: 1,
                    games: { g: { read: true, live, filesAgain: false } },
                    held: {},
                }),
            );
        store(false);
        send(reading);
        stream();
        await new Promise(r => setTimeout(r, 300));
        expect(daemon.activeGame()).toBeNull();
        expect(daemon.readingNow.list()).toEqual([]);
        store(true);
        send(reading);
        stream();
        await until(() => daemon.activeGame() === 'g');
    });

    it('SETTINGS-113: while an update waits for its answer a map build for the game is refused, and starts again after Allow', async () => {
        const entry = {
            pluginId: 'demo',
            gameId: 'g',
            builds: [BUILD_ID],
            listed: [BUILD_ID],
            answer: 'allow',
        };
        fs.writeFileSync(
            path.join(tmp, 'reading-consents.json'),
            JSON.stringify({ entries: [entry] }),
        );
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        daemon.setPluginControl(control);
        control.setLoaded(pluginListing('g', [{ id: BUILD_ID, name: 'Build' }]));
        expect(control.startJob('g', '~/Games/g')).not.toMatch(/paused/);
        control.setLoaded(
            pluginListing('g', [
                { id: BUILD_ID, name: 'Build' },
                { id: 'new', name: 'New' },
            ]),
        );
        expect(control.startJob('g', '~/Games/g')).toMatch(/paused/);
        const pause = daemon.consent.stateFor({ canChange: true }).paused[0];
        expect((await answer(`update:${pause?.pauseId}`, 'allow')).status).toBe(200);
        expect(control.startJob('g', '~/Games/g')).not.toMatch(/paused/);
    });

    it('SETTINGS-107: a body that is no answer is refused', async () => {
        const r = await answer('', 'maybe');
        expect(r.status).toBe(400);
    });
});

const forgetBody = (body: string) =>
    fetch(`http://127.0.0.1:${daemon.port}/api/plugins/consent-forget`, { method: 'POST', body });
const forget = (pluginId: string, gameId: string) =>
    forgetBody(JSON.stringify({ pluginId, gameId }));

const answersNow = async () =>
    ConsentAnswersSchema.parse(
        await (await fetch(`http://127.0.0.1:${daemon.port}/api/plugins/answers`)).json(),
    ).answers;

describe('forgetting an answer, end to end (SETTINGS-119)', () => {
    it('SETTINGS-119: the answers are listed, the route forgets one and the screen is asked again; a body that names nothing is refused', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        expect(await answersNow()).toMatchObject([{ answer: 'allow', game: { id: 'g' } }]);
        const s = await screen();
        send(reading);
        stream();
        await until(() => daemon.activeGame() === 'g');
        expect((await forget('demo', 'nothing')).status).toBe(409);
        expect((await forget('demo', 'g')).status).toBe(200);
        expect(await answersNow()).toEqual([]);
        await until(() => s.got.at(-1)?.prompts.length === 1);
        expect(
            JSON.parse(fs.readFileSync(path.join(tmp, 'reading-consents.json'), 'utf8')),
        ).toEqual({
            entries: [],
        });
        expect((await forgetBody('{}')).status).toBe(400);
        s.close();
    });
});

describe('REPORTS-25: the stopped line of a game that may not be read', () => {
    const stopped = {
        type: 'bridge:reading-stopped',
        record: {
            source: 'plugin',
            plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
            problem: { kind: 'over-time', gameId: 'g' },
        },
        retryInMs: 0,
    };
    const block = () => {
        new ReadingBlocks(tmp, () => {}).setGame('g', true, true);
        daemon.consent.refresh();
    };
    const update = () => {
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        daemon.setPluginControl(control);
        control.setLoaded(
            pluginListing('g', [
                { id: BUILD_ID, name: 'Build' },
                { id: 'new', name: 'New' },
            ]),
        );
        daemon.consent.refresh();
    };
    /* the wrapper's messages come in order: once this one is seen, those before it were handled */
    async function handled(): Promise<void> {
        const mark = `mark ${Math.random()}`;
        const seen = vi.spyOn(daemon, 'reportUnsupported');
        send({ type: 'bridge:unsupported', detail: mark });
        await until(() => seen.mock.calls.some(([detail]) => detail === mark));
        seen.mockRestore();
    }

    it.each<[string, () => unknown]>([
        ['Forget', () => forget('demo', 'g')],
        ['Block', block],
        ['an update that pauses it', update],
    ])(
        '%s takes it down, and a wrapper that goes on trying does not put it back',
        async (_what, take) => {
            writeAllow(tmp, 'g', [BUILD_ID]);
            send({ type: 'bridge:hello', pid: process.pid });
            send(reading);
            send(stopped);
            await until(() => daemon.reading.now() !== null);
            await take();
            expect(daemon.reading.now()).toBeNull();
            send({ ...stopped, retryInMs: 240_000 });
            await handled();
            expect(daemon.reading.now()).toBeNull();
        },
    );

    it('from a wrapper that has not said what it reads, it is not put up and nothing is asked', async () => {
        send({ type: 'bridge:hello', pid: process.pid });
        send(stopped);
        await handled();
        expect(daemon.reading.now()).toBeNull();
        expect(daemon.consent.stateFor({ canChange: true }).prompts).toEqual([]);
    });

    it('is not put up while the player has not answered, and is after Allow', async () => {
        send({ type: 'bridge:hello', pid: process.pid });
        send(reading);
        send(stopped);
        await handled();
        expect(daemon.reading.now()).toBeNull();
        const [asked] = daemon.consent.stateFor({ canChange: true }).prompts;
        expect((await answer(asked?.promptId ?? '', 'allow')).status).toBe(200);
        send(stopped);
        await until(() => daemon.reading.now() !== null);
    });
});

describe('a game stops being read while it runs (SETTINGS-121)', () => {
    /* the types of the messages a screen is sent, to see it told the game stopped */
    async function typesSeen(): Promise<{ types: string[]; close: () => void }> {
        const types: string[] = [];
        const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws`);
        ws.on('message', (d: Buffer) => {
            const json: unknown = JSON.parse(d.toString('utf8'));
            if (typeof json === 'object' && json !== null && 'type' in json)
                types.push(String(json.type));
        });
        await new Promise(r => ws.once('open', r));
        return { types, close: () => ws.close() };
    }

    async function readingGame() {
        writeAllow(tmp, 'g', [BUILD_ID]);
        const s = await typesSeen();
        send(reading);
        stream();
        await until(() => daemon.activeGame() === 'g');
        return s;
    }

    it('SETTINGS-121: forgetting the answer of a running game ends its live session and asks again; Allow starts a new one', async () => {
        const s = await readingGame();
        expect((await forget('demo', 'g')).status).toBe(200);
        await until(() => s.types.includes('game:stopped'));
        expect(daemon.activeGame()).toBeNull();
        expect(daemon.readingNow.list()).toEqual([]);
        const asked = daemon.consent.stateFor({ canChange: true }).prompts;
        expect(asked).toHaveLength(1);
        expect((await answer(asked[0]?.promptId ?? '', 'allow')).status).toBe(200);
        stream();
        await until(() => daemon.activeGame() === 'g');
        s.close();
    });

    it('SETTINGS-121: an update that adds a program ends the live session of a running game; Allow starts a new one', async () => {
        const s = await readingGame();
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        daemon.setPluginControl(control);
        control.setLoaded(
            pluginListing('g', [
                { id: BUILD_ID, name: 'Build' },
                { id: 'new', name: 'New' },
            ]),
        );
        daemon.consent.refresh();
        await until(() => s.types.includes('game:stopped'));
        expect(daemon.activeGame()).toBeNull();
        const pause = daemon.consent.stateFor({ canChange: true }).paused[0];
        expect((await answer(`update:${pause?.pauseId}`, 'allow')).status).toBe(200);
        stream();
        await until(() => daemon.activeGame() === 'g');
        s.close();
    });
});
