import net from 'node:net';
import type { GameState } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    assertAllowedPacket,
    framePacket,
    GDB_BURST_REPLY_BYTES,
    GDB_IN_FLIGHT_REPLY_BYTES,
    GDB_READ_MAX_BYTES,
    GDB_RECONNECT_MAX_MS,
    GDB_RECONNECT_MS,
    GdbBackoffError,
    GdbClient,
    GdbStream,
    PSX_KSEG0_RAM,
    readPackets,
} from './psx-gdb.js';
import {
    NetcmdBurstTooBigError,
    NetcmdReplyError,
    NetcmdUnansweredError,
    readCommandText,
    type NetcmdRam,
} from '../common/netcmd-link.js';
import { NetcmdConsoleMemory, type NetcmdConsole } from '../common/netcmd-memory.js';
import { FakeDuckStation } from './testing/fake-duckstation.js';

const RAM_BYTES = 0x20_0000;
const RAM: NetcmdRam = { command: 'gdb-m', base: PSX_KSEG0_RAM, bytes: RAM_BYTES };
const CONSOLE: NetcmdConsole = {
    label: 'PlayStation',
    via: 'DuckStation',
    rams: [RAM],
    byteOrder: 'little',
    ramOffset: (address, length) => {
        const offset = Number(address & 0x1fffffffn);
        return address >= 0x80000000n && offset + length <= RAM_BYTES ? offset : null;
    },
};
const MARK = { offset: 0x10000, bytes: Uint8Array.from({ length: 16 }, (_, i) => i + 1) };

const fakes: FakeDuckStation[] = [];
const clients: GdbClient[] = [];
afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    for (const f of fakes.splice(0)) await f.stop();
});

function ramWith(fill: (ram: Uint8Array) => void = () => {}): Uint8Array {
    const ram = Uint8Array.from({ length: RAM_BYTES }, (_, i) => (i * 7) & 0xff);
    ram.set(MARK.bytes, MARK.offset);
    fill(ram);
    return ram;
}

async function duck(ram = ramWith()): Promise<FakeDuckStation> {
    const fake = await FakeDuckStation.start(ram);
    fakes.push(fake);
    return fake;
}

function clientOf(
    fake: FakeDuckStation,
    opts: ConstructorParameters<typeof GdbClient>[1] = {},
): GdbClient {
    const client = new GdbClient(fake.port, opts);
    clients.push(client);
    return client;
}

const read = async (client: GdbClient, offset: number, length: number) => {
    const link = await client.open();
    const [reply] = await link.burst(RAM, [{ offset, length }]);
    return reply;
};

const until = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise(r => setTimeout(r, 5));
};

describe('the packets GameSlate sends', () => {
    it('DUCK-01: only `m` reads of RAM and `c`; every other packet is refused', () => {
        expect(() => assertAllowedPacket('c')).not.toThrow();
        expect(() => assertAllowedPacket('m80010000,2000')).not.toThrow();
        for (const bad of [
            'M80010000,4:00000000',
            'G00',
            'P25=00000000',
            'Z2,80010000,4',
            's',
            'C05',
            'qSupported',
            '?',
            '\u0003',
            'c80010000',
            'm80010000,4;c',
        ]) {
            expect(() => assertAllowedPacket(bad), bad).toThrow(
                'GameSlate never sends DuckStation',
            );
        }
    });

    it('DUCK-03: reads start and end inside main RAM at KSEG0, 8 KB at most a packet', () => {
        expect(() => assertAllowedPacket('m801ffffc,4')).not.toThrow();
        for (const bad of [
            'm801ffffc,5',
            'm801fffff,2',
            'm80200000,4',
            'mbfc00000,4',
            'm1f800000,4',
            'm00010000,4',
            'ma0010000,4',
            'm80010000,2001',
            'm80010000,0',
        ]) {
            expect(() => assertAllowedPacket(bad), bad).toThrow();
        }
        expect(readPackets(RAM, { offset: RAM_BYTES - 4, length: 4 })).toEqual([
            { body: 'm801ffffc,4', bytes: 4 },
        ]);
        expect(() => readPackets(RAM, { offset: RAM_BYTES - 4, length: 5 })).toThrow(
            'passes the end of RAM',
        );
        expect(
            readPackets(RAM, { offset: 0x10000, length: 2 * GDB_READ_MAX_BYTES + 0x1000 }),
        ).toEqual([
            { body: 'm80010000,2000', bytes: 0x2000 },
            { body: 'm80012000,2000', bytes: 0x2000 },
            { body: 'm80014000,1000', bytes: 0x1000 },
        ]);
        /* nor is DuckStation's RAM read with RetroArch's commands */
        expect(() => readCommandText(RAM, { offset: 0, length: 4 })).toThrow(
            "never read through DuckStation's GDB server",
        );
        /* RetroArch's RAM, or another place, is never read through the GDB server */
        expect(() =>
            readPackets(
                { command: 'READ_CORE_MEMORY', base: 0, bytes: RAM_BYTES },
                { offset: 0, length: 4 },
            ),
        ).toThrow("reads only the PlayStation's main RAM");
        expect(() => readPackets({ ...RAM, base: 0xa0000000 }, { offset: 0, length: 4 })).toThrow(
            "reads only the PlayStation's main RAM",
        );
    });

    it('DUCK-01: frames a packet with its checksum', () => {
        expect(framePacket('c')).toBe('$c#63');
        expect(framePacket('m80000000,4')).toBe(
            `$m80000000,4#${([...'m80000000,4'].reduce((s, ch) => s + ch.charCodeAt(0), 0) & 0xff)
                .toString(16)
                .padStart(2, '0')}`,
        );
    });
});

describe('the connection', () => {
    it('DUCK-02: connects to 127.0.0.1 only', async () => {
        const fake = await duck();
        const client = clientOf(fake);
        await client.open();
        await until(() => fake.connections.length > 0);
        expect(fake.connections).toEqual(['127.0.0.1']);
    });

    it('DUCK-02: the client itself names 127.0.0.1, whatever else would answer', async () => {
        const fake = await duck();
        const connect = vi.spyOn(net, 'connect');
        try {
            const client = new GdbClient(fake.port);
            clients.push(client);
            await client.open();
            expect(connect.mock.calls).toEqual([[{ host: '127.0.0.1', port: fake.port }]]);
        } finally {
            connect.mockRestore();
        }
    });

    it('DUCK-06: with nothing dropped, connects are still a wait apart', async () => {
        const server = net.createServer();
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        await new Promise<void>(r => server.close(() => r()));
        if (!address || typeof address === 'string') throw new Error('no port');
        let now = 0;
        let tries = 0;
        const client = new GdbClient(address.port, {
            now: () => now,
            connect: port => {
                tries++;
                return net.connect({ host: '127.0.0.1', port });
            },
        });
        clients.push(client);
        await expect(client.open()).rejects.toBeInstanceOf(NetcmdUnansweredError);
        now += GDB_RECONNECT_MS - 1;
        await expect(client.open()).rejects.toThrow('connected to a moment ago');
        expect(tries).toBe(1);
        now += 1;
        await expect(client.open()).rejects.toBeInstanceOf(NetcmdUnansweredError);
        expect(tries).toBe(2);
    });

    it('DUCK-06: a client closed while it connects leaves no connection', async () => {
        const fake = await duck();
        const client = new GdbClient(fake.port);
        const opening = client.open();
        client.close();
        await expect(opening).rejects.toBeInstanceOf(NetcmdUnansweredError);
        await expect(client.open()).rejects.toBeInstanceOf(NetcmdUnansweredError);
        await until(() => fake.connections.length > 0);
        await until(() => fake.openConnections === 0);
        expect(fake.received).toEqual([]);
    });

    it('DUCK-06: sends `c` once, first, so the game the connect paused runs on', async () => {
        const fake = await duck();
        const client = clientOf(fake);
        await read(client, 0x100, 4);
        await read(client, 0x200, 4);
        expect(fake.received).toEqual(['c', 'm80000100,4', 'm80000200,4']);
        expect(fake.paused).toBe(false);
        expect(fake.connections).toHaveLength(1);
    });

    it("DUCK-06: the player's pause stays: a stop notice is skipped and `c` isn't sent again", async () => {
        const fake = await duck();
        const client = clientOf(fake);
        await read(client, 0x100, 4);
        fake.playerPauses();
        fake.faults.push('stop-first');
        const reply = await read(client, 0x100, 4);
        expect(reply).toEqual({ kind: 'bytes', bytes: fake.ram.slice(0x100, 0x104) });
        expect(fake.received.filter(p => p === 'c')).toHaveLength(1);
        expect(fake.paused).toBe(true);
    });

    it('DUCK-06: a dropped connection is made again no sooner than the wait, which doubles', async () => {
        const fake = await duck();
        let now = 0;
        const client = clientOf(fake, { now: () => now });
        await read(client, 0x100, 4);
        fake.faults.push('junk');
        await expect(read(client, 0x100, 4)).rejects.toBeInstanceOf(NetcmdReplyError);
        expect(client.reconnectWaitMs).toBe(2 * GDB_RECONNECT_MS);
        now += 2 * GDB_RECONNECT_MS - 1;
        const waiting = await client.open().then(
            () => null,
            (e: unknown) => e,
        );
        /* the wait is said with why, not taken for DuckStation not running */
        expect(waiting).toBeInstanceOf(GdbBackoffError);
        expect(String(waiting)).toContain("a reply that isn't a packet GameSlate asked for");
        now += 1;
        await read(client, 0x100, 4);
        expect(fake.connections).toHaveLength(2);
        /* an answered burst ends the backing off */
        expect(client.reconnectWaitMs).toBe(GDB_RECONNECT_MS);
        for (let i = 0; i < 10; i++) {
            fake.faults.push('junk');
            now += GDB_RECONNECT_MAX_MS;
            await expect(read(client, 0x100, 4)).rejects.toBeInstanceOf(NetcmdReplyError);
        }
        expect(client.reconnectWaitMs).toBe(GDB_RECONNECT_MAX_MS);
    });

    it("DUCK-06: DuckStation not listening isn't an answer", async () => {
        const server = net.createServer();
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const address = server.address();
        await new Promise<void>(r => server.close(() => r()));
        if (!address || typeof address === 'string') throw new Error('no port');
        const client = new GdbClient(address.port);
        clients.push(client);
        await expect(client.open()).rejects.toBeInstanceOf(NetcmdUnansweredError);
    });
});

describe('replies', () => {
    it('DUCK-04: E00 says DuckStation has no memory there; the connection stays', async () => {
        const fake = await duck();
        const client = clientOf(fake);
        fake.faults.push('E00');
        expect(await read(client, 0x100, 4)).toEqual({ kind: 'no-memory' });
        expect(await read(client, 0x100, 4)).toEqual({
            kind: 'bytes',
            bytes: fake.ram.slice(0x100, 0x104),
        });
        expect(fake.connections).toHaveLength(1);
    });

    it('DUCK-04: E01, a `-`, a bad checksum, a short reply or text outside a packet fails the burst and drops the connection, never quoting it', async () => {
        for (const fault of ['E01', 'nak', 'bad-checksum', 'short', 'junk'] as const) {
            const fake = await duck();
            let now = 0;
            const client = clientOf(fake, { now: () => now });
            await read(client, 0x100, 4);
            fake.faults.push(fault);
            const failed = await read(client, 0x100, 4).then(
                () => null,
                (e: unknown) => e,
            );
            expect(failed, fault).toBeInstanceOf(NetcmdReplyError);
            expect(String(failed)).not.toContain('HTTP');
            expect(String(failed)).not.toContain('Bad Request');
            now += GDB_RECONNECT_MAX_MS;
            await read(client, 0x100, 4);
            expect(fake.connections, fault).toHaveLength(2);
        }
    });

    it('DUCK-04: a packet nothing asked for drops the connection', async () => {
        const fake = await duck();
        let now = 0;
        const client = clientOf(fake, { now: () => now });
        await read(client, 0x100, 4);
        fake.sendUnasked('00000000');
        await until(() => client.reconnectWaitMs > GDB_RECONNECT_MS);
        now += GDB_RECONNECT_MAX_MS;
        expect(await read(client, 0x100, 4)).toEqual({
            kind: 'bytes',
            bytes: fake.ram.slice(0x100, 0x104),
        });
        expect(fake.connections).toHaveLength(2);
    });

    it('DUCK-04: the stream is cut into packets across chunks, skipping `+`', () => {
        const stream = new GdbStream();
        expect(stream.push('+$0102')).toEqual([]);
        expect(
            stream.push(
                `03#${'010203'
                    .split('')
                    .reduce((s, c) => s + c.charCodeAt(0), 0)
                    .toString(16)
                    .slice(-2)}+`,
            ),
        ).toEqual([{ kind: 'bytes', bytes: Uint8Array.from([1, 2, 3]) }]);
        expect(new GdbStream().push(framePacket('E00'))).toEqual([{ kind: 'unreadable' }]);
        expect(new GdbStream().push(framePacket('S02'))).toEqual([{ kind: 'stop' }]);
        for (const bad of [
            framePacket('E01'),
            framePacket(''),
            framePacket('0'),
            framePacket('0G'),
            framePacket('ABCD'),
            '-',
            'x',
        ]) {
            expect(new GdbStream().push(bad), bad).toEqual([{ kind: 'malformed' }]);
        }
        /* a packet that never ends is cut off past the longest GameSlate asks for */
        expect(new GdbStream().push(`$${'0'.repeat(2 * GDB_READ_MAX_BYTES + 8)}`)).toEqual([
            { kind: 'malformed' },
        ]);
    });
});

describe('bursts', () => {
    it('DUCK-03: a read longer than 8 KB comes back whole, from several packets', async () => {
        const fake = await duck();
        const client = clientOf(fake);
        const length = 2 * GDB_READ_MAX_BYTES + 100;
        expect(await read(client, 0x20000, length)).toEqual({
            kind: 'bytes',
            bytes: fake.ram.slice(0x20000, 0x20000 + length),
        });
        expect(fake.received.slice(1)).toHaveLength(3);
    });

    it('DUCK-05: at most 32 KB of reply text is unanswered at once', async () => {
        const fake = await duck();
        const client = clientOf(fake);
        const link = await client.open();
        const reads = Array.from({ length: 12 }, (_, i) => ({
            offset: 0x40000 + i * GDB_READ_MAX_BYTES,
            length: GDB_READ_MAX_BYTES,
        }));
        const replies = await link.burst(RAM, reads);
        expect(replies.map(r => (r.kind === 'bytes' ? r.bytes.length : 0))).toEqual(
            reads.map(() => GDB_READ_MAX_BYTES),
        );
        expect(fake.maxUnanswered).toBeGreaterThan(GDB_READ_MAX_BYTES);
        expect(fake.maxUnanswered).toBeLessThanOrEqual(GDB_IN_FLIGHT_REPLY_BYTES);
    });

    it('DUCK-05: a burst over 256 KB of replies is refused before anything is sent', async () => {
        const fake = await duck();
        const client = clientOf(fake);
        const link = await client.open();
        /* each 8 KB read's reply is 2 * 8192 + 5 bytes: 15 of them and a remainder fill 256 KB */
        const full = 2 * GDB_READ_MAX_BYTES + 5;
        const whole = Math.floor(GDB_BURST_REPLY_BYTES / full);
        const rest = (GDB_BURST_REPLY_BYTES - whole * full - 5) / 2;
        const readsOf = (restBytes: number) => [
            ...Array.from({ length: whole }, (_, i) => ({
                offset: i * GDB_READ_MAX_BYTES,
                length: GDB_READ_MAX_BYTES,
            })),
            { offset: whole * GDB_READ_MAX_BYTES, length: restBytes },
        ];
        expect(() => link.burst(RAM, readsOf(Math.floor(rest) + 1))).toThrow(
            NetcmdBurstTooBigError,
        );
        /* a round trip after, so a packet wrongly sent first would be seen */
        expect(await read(client, 0x100, 4)).toEqual({
            kind: 'bytes',
            bytes: fake.ram.slice(0x100, 0x104),
        });
        expect(fake.received).toEqual(['c', 'm80000100,4']);
        await expect(link.burst(RAM, readsOf(Math.floor(rest)))).resolves.toHaveLength(whole + 1);
    });

    it('DUCK-05: a late burst fails but keeps the connection, and its late replies are skipped', async () => {
        const fake = await duck();
        /* room for a loaded machine: the late reply is held until released, not timed */
        let replyTimeoutMs = 50;
        const client = clientOf(fake, {
            get replyTimeoutMs() {
                return replyTimeoutMs;
            },
        });
        const link = await client.open();
        fake.faults.push('late');
        await expect(link.burst(RAM, [{ offset: 0x100, length: 4 }])).rejects.toBeInstanceOf(
            NetcmdUnansweredError,
        );
        replyTimeoutMs = 30_000;
        /* what the late burst still owes counts against the bound: two reads whose replies
         * come to exactly 32 KB alone don't both go out while it's owed */
        const fill = (GDB_IN_FLIGHT_REPLY_BYTES - (2 * GDB_READ_MAX_BYTES + 5) - 5) / 2;
        const waiting = link.burst(RAM, [
            { offset: 0x40000, length: GDB_READ_MAX_BYTES },
            { offset: 0x42000, length: fill },
        ]);
        const second = `m80042000,${fill.toString(16)}`;
        expect(second).toBe('m80042000,1ffb');
        await until(() => fake.received.includes('m80040000,2000'));
        expect(fake.received).not.toContain(second);
        fake.releaseLate();
        await expect(waiting).resolves.toHaveLength(2);
        expect(fake.received).toContain(second);
        expect(fake.maxUnanswered).toBeLessThanOrEqual(GDB_IN_FLIGHT_REPLY_BYTES);
        expect(await read(client, 0x200, 4)).toEqual({
            kind: 'bytes',
            bytes: fake.ram.slice(0x200, 0x204),
        });
        expect(fake.connections).toHaveLength(1);
    });
});

describe('a burst cut short', () => {
    it('DUCK-05: owes only the replies of packets it sent, so the next burst gets its own', async () => {
        const fake = await duck();
        let replyTimeoutMs = 50;
        const client = clientOf(fake, {
            get replyTimeoutMs() {
                return replyTimeoutMs;
            },
        });
        const link = await client.open();
        fake.faults.push('late');
        /* three 8 KB reads: only one fits in flight, so one is sent and owed when it times out */
        await expect(
            link.burst(RAM, [{ offset: 0x8000, length: 3 * GDB_READ_MAX_BYTES }]),
        ).rejects.toBeInstanceOf(NetcmdUnansweredError);
        expect(fake.received.filter(p => p.startsWith('m'))).toEqual(['m80008000,2000']);
        replyTimeoutMs = 30_000;
        fake.releaseLate();
        expect(await read(client, 0x200, 4)).toEqual({
            kind: 'bytes',
            bytes: fake.ram.slice(0x200, 0x204),
        });
        expect(fake.connections).toHaveLength(1);
    });
});

describe('samples over the GDB server', () => {
    it('DUCK-07: a torn copy is fetched again over the same connection', async () => {
        const COUNTER = 0x3c998;
        const fake = await duck(ramWith(ram => ram.set([1, 0, 0, 0], COUNTER)));
        const client = clientOf(fake);
        const memory = new NetcmdConsoleMemory({
            open: () => client.open(),
            ram: RAM,
            console: CONSOLE,
            buildId: 'SLUS-00001.0badf00d',
            mark: MARK,
        });
        const poll = (): GameState | null => {
            const counter = memory.read(0x8003c998n, 4);
            const other = memory.read(0x80050000n, 4);
            return counter && other ? ({ locationId: String(counter.data[0]) } as GameState) : null;
        };
        /* the first sample learns the read set */
        expect(await memory.sample(poll)).toEqual({ locationId: '1' });
        /* the counter moves between the bracket's two reads of the next burst */
        const readsBefore = fake.received.filter(p => p.startsWith('m')).length;
        const counterReads = () => fake.received.filter(p => p === 'm8003c998,4').length;
        const counterBefore = counterReads();
        fake.beforeRead = index => {
            if (index === readsBefore + 1) fake.ram[COUNTER] = 2;
        };
        expect(await memory.sample(poll)).toEqual({ locationId: '2' });
        /* two bursts, each reading the counter as the bracket's two ends and in the read set:
         * the torn one and the one after */
        expect(counterReads() - counterBefore).toBe(2 * 3);
        expect(fake.connections).toHaveLength(1);
        memory.close();
    });
});
