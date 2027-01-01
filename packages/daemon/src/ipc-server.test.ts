import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProcStat } from './attach/launch-descent.js';
import {
    EnemyActorSchema,
    GameStateSchema,
    NpcActorSchema,
    OptionalStateFieldSchema,
    STATE_LIMITS,
} from '@mabelguide/sdk';
import {
    LaunchWrapperIpc,
    MAX_IPC_LINE_CHARS,
    socketPathProblem,
    type WrapperMessage,
} from './ipc-server.js';

const state = {
    phase: 'in_stage',
    provenance: { source: 'ram' },
    locationId: 'a',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

let dir = '';
let ipc: LaunchWrapperIpc | null = null;
let client: net.Socket | null = null;
afterEach(async () => {
    /* the client goes first: a server stopped under a client still writing (a test that failed
     * mid-write) gives the client an EPIPE no test handles, which hides the real failure */
    client?.destroy();
    client = null;
    await ipc?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
});

async function started() {
    /* Short path: Unix socket paths are limited to ~100 bytes. */
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsipc-'));
    const sock = path.join(dir, 's');
    const messages: WrapperMessage[] = [];
    const gone: string[] = [];
    const noWrappers = { count: 0 };
    /* a fake /proc: pid 4242 is a wrapper started at tick 777; others have exited */
    const readStat = (pid: number): ProcStat | null =>
        pid === 4242 ? { ppid: 1, startTime: '777' } : null;
    ipc = new LaunchWrapperIpc(
        sock,
        {
            onMessage: m => messages.push(m),
            onGameGone: g => gone.push(g),
            onNoWrappers: () => void noWrappers.count++,
        },
        readStat,
    );
    await ipc.start();
    const conn = net.createConnection(sock);
    client = conn;
    await new Promise(r => conn.once('connect', r));
    return { sock, conn, messages, gone, noWrappers };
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

    /* every way to leave some of these out */
    const leavingOut = <T extends object>(whole: T, keys: readonly (keyof T)[]) =>
        keys.reduce<object[]>(
            (all, key) => [...all, ...all.map(o => ({ ...o, [key]: undefined }))],
            [whole],
        );

    it('MAP-230: takes an actor with no place from a wrapper exactly where the sdk does', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { conn, messages } = await started();
        const actor = { id: 'a', label: 'A', boss: true, x: 1, y: 2, z: 3 };
        const actors = leavingOut(actor, ['x', 'y', 'z', 'boss']);
        const states = [
            ...actors.map(a => ({
                taken: EnemyActorSchema.safeParse(a).success,
                state: { ...state, enemies: [a] },
            })),
            ...actors.map(a => ({
                taken: NpcActorSchema.safeParse(a).success,
                state: { ...state, npcs: [a] },
            })),
        ].map((s, i) => ({ ...s, state: { ...s.state, locationId: `place-${i}` } }));
        for (const s of states)
            conn.write(
                JSON.stringify({ type: 'bridge:state', gameId: 'g', state: s.state }) + '\n',
            );
        conn.write(JSON.stringify({ type: 'bridge:stopped', gameId: 'g' }) + '\n');
        await vi.waitFor(() => expect(messages.at(-1)?.type).toBe('bridge:stopped'), 5000);
        const arrived = messages.flatMap(m => (m.type === 'bridge:state' ? [m.state] : []));
        const sent = states.filter(s => s.taken).map(s => s.state);
        /* a boss and another with a place, a boss with none; a person with a place, either way */
        expect(sent).toHaveLength(5);
        expect(arrived).toEqual(JSON.parse(JSON.stringify(sent)));
        vi.restoreAllMocks();
    });

    it('takes a state whatever the sdk lets a plugin leave out of it or of a boss', async () => {
        const { conn, messages } = await started();
        const boss = {
            id: 'a',
            label: 'A',
            x: 1,
            y: 2,
            z: 3,
            headingDeg: 90,
            roomId: 4,
            cell: 'r1',
            health: { left: 1, full: 2 },
            notes: 'a',
            boss: true,
        };
        const whole = {
            ...state,
            provenance: { source: 'ram', asOf: 0, frame: 1 },
            position: { x: 1, y: 2, z: 3, headingDeg: 0, roomId: 4 },
            difficulty: 'hard',
            variant: 'v',
            enemies: [boss],
            npcs: [{ id: 'n', label: 'N', x: 1, y: 2, z: 3 }],
            partners: [{ player: 2 }],
            counters: { hearts: 3 },
            flagSets: { gs: [1] },
            inventoryUnread: ['bow'],
            equipped: null,
            objectiveProgress: { o: { current: 1, target: 2 } },
        };
        GameStateSchema.parse(whole);
        const less = [
            whole,
            ...OptionalStateFieldSchema.options.map(key => {
                /* a field the sdk gains has to be in the whole state above */
                expect(whole).toHaveProperty(key);
                return { ...whole, [key]: undefined };
            }),
            ...Object.keys(boss).map(key => ({
                ...whole,
                enemies: [{ ...boss, [key]: undefined }],
            })),
            { ...whole, enemies: [{ id: 'a', label: 'A', boss: true }] },
        ].filter(s => GameStateSchema.safeParse(s).success);
        expect(less.length).toBeGreaterThan(OptionalStateFieldSchema.options.length + 5);
        for (const s of less)
            conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state: s }) + '\n');
        await vi.waitFor(() => expect(messages).toHaveLength(less.length), 5000);
    });

    it('#326: a character cut across two chunks arrives whole, at every byte offset', async () => {
        const { conn, messages } = await started();
        const detail = 'caf\u00e9 \u65e5\u672c \u{1F600}.exe';
        const bytes = Buffer.from(JSON.stringify({ type: 'bridge:unsupported', detail }) + '\n');
        for (let cut = 1; cut < bytes.length; cut++) {
            conn.write(bytes.subarray(0, cut));
            /* the first half is on the wire before the second, so they arrive as two chunks */
            await new Promise(r => setImmediate(r));
            conn.write(bytes.subarray(cut));
            await vi.waitFor(() => expect(messages).toHaveLength(cut), { timeout: 5000 });
        }
        expect(messages.every(m => m.type === 'bridge:unsupported' && m.detail === detail)).toBe(
            true,
        );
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

    it('closes a connection whose line outgrows any state, and still takes a full-size one', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { conn, messages } = await started();
        const big = { ...state, pad: 'x'.repeat(STATE_LIMITS.stateJsonChars - 1024) };
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state: big }) + '\n');
        /* half a megabyte takes longer than a settle to cross and parse on a loaded machine;
         * the wait has room and isn't a budget */
        await vi.waitFor(() => expect(messages.map(m => m.type)).toEqual(['bridge:state']), {
            timeout: 5000,
        });
        const closed = new Promise(r => conn.once('close', r));
        conn.write('x'.repeat(MAX_IPC_LINE_CHARS + 1));
        await closed;
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('longer than any state'));
        warn.mockRestore();
    });

    it('SETTINGS-825: the last wrapper leaving is said, one leaving with another still connected is not', async () => {
        const { sock, conn, noWrappers } = await started();
        const second = net.createConnection(sock);
        await new Promise(r => second.once('connect', r));
        conn.end();
        await settle();
        expect(noWrappers.count).toBe(0);
        second.end();
        await settle();
        expect(noWrappers.count).toBe(1);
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

    it('SHELL-33: a wrapper that disconnects takes back its last unsupported line, and only that one', async () => {
        const { conn, messages } = await started();
        const say = (detail: string) =>
            conn.write(JSON.stringify({ type: 'bridge:unsupported', detail }) + '\n');
        say('first');
        say('second');
        await settle();
        conn.end();
        await settle();
        expect(messages.at(-1)).toEqual({ type: 'bridge:unsupported-gone', detail: 'second' });
    });

    it('SHELL-33: a line the wrapper already took back is not taken back again on disconnect', async () => {
        const { conn, messages } = await started();
        conn.write(JSON.stringify({ type: 'bridge:unsupported', detail: 'x' }) + '\n');
        conn.write(JSON.stringify({ type: 'bridge:unsupported-gone', detail: 'x' }) + '\n');
        await settle();
        conn.end();
        await settle();
        expect(messages.filter(m => m.type === 'bridge:unsupported-gone')).toHaveLength(1);
    });

    /* "Closing the sandbox" item 4: only a connected wrapper's descendants are read */
    it('knows a wrapper by its hello, pinned to its start time, until it disconnects', async () => {
        const { conn, messages } = await started();
        conn.write(JSON.stringify({ type: 'bridge:hello', pid: 4242 }) + '\n');
        await settle();
        expect(ipc?.wrappers()).toEqual([{ pid: 4242, startTime: '777' }]);
        expect(ipc?.hasUnintroduced()).toBe(false);
        expect(messages).toEqual([]);
        conn.end();
        await settle();
        expect(ipc?.wrappers()).toEqual([]);
    });

    it('knows no wrapper that sent no hello (one from an older bundle)', async () => {
        const { conn } = await started();
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
        await settle();
        expect(ipc?.wrappers()).toEqual([]);
        expect(ipc?.hasUnintroduced()).toBe(true);
    });

    it('knows no wrapper whose pid has exited', async () => {
        const { conn } = await started();
        conn.write(JSON.stringify({ type: 'bridge:hello', pid: 5000 }) + '\n');
        conn.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
        await settle();
        expect(ipc?.hasBridge()).toBe(true);
        expect(ipc?.wrappers()).toEqual([]);
        expect(ipc?.hasUnintroduced()).toBe(true);
    });

    it('REPORTS-31: only an introduced wrapper may raise the stopped line', async () => {
        const stop = {
            type: 'bridge:reading-stopped',
            record: {
                source: 'plugin',
                plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
                problem: { kind: 'threw', gameId: 'g' },
            },
        };
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { conn, messages } = await started();
        conn.write(JSON.stringify(stop) + '\n');
        await settle();
        expect(messages).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('no known launch wrapper'));
        /* a hello whose pid has gone introduces nothing */
        conn.write(JSON.stringify({ type: 'bridge:hello', pid: 5000 }) + '\n');
        conn.write(JSON.stringify(stop) + '\n');
        await settle();
        expect(messages).toEqual([]);
        conn.write(JSON.stringify({ type: 'bridge:hello', pid: 4242 }) + '\n');
        conn.write(JSON.stringify(stop) + '\n');
        await settle();
        expect(messages.map(m => m.type)).toEqual(['bridge:reading-stopped']);
        warn.mockRestore();
    });

    it('stop removes the socket file', async () => {
        const { sock, conn } = await started();
        conn.destroy();
        await ipc?.stop();
        ipc = null;
        expect(fs.existsSync(sock)).toBe(false);
    });
});

describe('socketPathProblem (#41, OSDIR-06)', () => {
    const pathOf = (bytes: number) => '/' + 'a'.repeat(bytes - 1);

    it('takes a path of 107 bytes where 108 is the limit', () => {
        expect(socketPathProblem(pathOf(107), 108)).toBeNull();
    });

    it('refuses 108, naming the limit, the path and MABEL_SOCK', () => {
        const long = pathOf(108);
        expect(socketPathProblem(long, 108)).toBe(
            `the socket path is 108 bytes, past the 107 a unix socket may have here: ${long} (set MABEL_SOCK to a shorter one)`,
        );
    });

    it('OSDIR-05: with no endpoint (null) the daemon listens on nothing and stopping is safe', async () => {
        ipc = new LaunchWrapperIpc(null, {
            onMessage: () => undefined,
            onGameGone: () => undefined,
        });
        await ipc.start();
        expect(ipc.hasBridge()).toBe(false);
        await ipc.stop();
    });
});
