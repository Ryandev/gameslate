import { afterEach, describe, expect, it } from 'vitest';
import {
    assertAllowedCommand,
    NETCMD_READ_MAX_BYTES,
    NetcmdBurstTooBigError,
    NetcmdReplyError,
    NetcmdTry,
    NetcmdUnansweredError,
    readCommandText,
    type NetcmdRam,
} from './netcmd-link.js';
import { FakeRetroArch } from './testing/fake-retroarch.js';

const RAM_BYTES = 0x200000;
const MEMORY: NetcmdRam = { command: 'READ_CORE_MEMORY', base: 0, bytes: RAM_BYTES };
const CORE_RAM: NetcmdRam = {
    command: 'READ_CORE_RAM',
    base: 0,
    bytes: RAM_BYTES,
    seams: [0x10000],
};
/* every datagram GameSlate may send, in its one form */
const ALLOWED = /^(VERSION|READ_CORE_(MEMORY|RAM) [0-9a-f]+ [1-9][0-9]*)$/;
const TIMEOUT_MS = 2000;

const fakes: FakeRetroArch[] = [];
const tries: NetcmdTry[] = [];
async function fakeRetroArch(...args: Parameters<typeof FakeRetroArch.start>) {
    const fake = await FakeRetroArch.start(...args);
    fakes.push(fake);
    return fake;
}
async function tryOn(fake: FakeRetroArch, timeoutMs = TIMEOUT_MS) {
    const t = await NetcmdTry.open(fake.port, timeoutMs);
    tries.push(t);
    return t;
}
afterEach(async () => {
    for (const t of tries.splice(0)) t.close();
    for (const f of fakes.splice(0)) await f.stop();
});

const ramOf = () => Uint8Array.from({ length: RAM_BYTES }, (_, i) => (i * 7) & 0xff);

describe('the commands sent', () => {
    it('NETCMD-01: only VERSION, READ_CORE_MEMORY and READ_CORE_RAM are ever sent', async () => {
        for (const refused of [
            'GET_STATUS',
            'WRITE_CORE_MEMORY 0 00',
            'WRITE_CORE_RAM 0 00',
            'LOAD_CORE /tmp/x.so',
            'QUIT',
            'GET_CONFIG_PARAM savefile_directory',
            'VERSION\nQUIT',
            'READ_CORE_MEMORY 0 0',
            'READ_CORE_MEMORY 0 4 QUIT',
        ]) {
            expect(() => assertAllowedCommand(refused), refused).toThrow(/never sends/);
        }
        for (const allowed of ['VERSION', 'READ_CORE_MEMORY 3c998 4', 'READ_CORE_RAM 0 16384']) {
            expect(() => assertAllowedCommand(allowed)).not.toThrow();
        }
        const fake = await fakeRetroArch(ramOf(), { coreRam: true });
        const link = await tryOn(fake);
        expect(await link.version()).toBe('1.22.2');
        await link.burst(MEMORY, [{ offset: 0, length: 4 }]);
        const second = await tryOn(fake);
        await second.burst(CORE_RAM, [{ offset: 0x10, length: 8 }]);
        expect(fake.received.length).toBe(3);
        for (const datagram of fake.received) expect(datagram).toMatch(ALLOWED);
    });

    it("NETCMD-02: it sends from this machine's loopback address, to it", async () => {
        const fake = await fakeRetroArch(ramOf());
        const link = await tryOn(fake);
        expect(link.boundAddress).toBe('127.0.0.1');
        await link.burst(MEMORY, [{ offset: 0, length: 4 }]);
        expect(fake.senders.map(s => s.address)).toEqual(['127.0.0.1']);
    });

    it("NETCMD-03: a read past RAM's end, over 16 KB, or across a seam is refused before it's sent", async () => {
        expect(readCommandText(MEMORY, { offset: RAM_BYTES - 4, length: 4 })).toBe(
            'READ_CORE_MEMORY 1ffffc 4',
        );
        expect(() => readCommandText(MEMORY, { offset: RAM_BYTES - 4, length: 5 })).toThrow(
            /passes the end of RAM/,
        );
        expect(() =>
            readCommandText(MEMORY, { offset: 0, length: NETCMD_READ_MAX_BYTES + 1 }),
        ).toThrow(/over 16384/);
        expect(() => readCommandText(MEMORY, { offset: -1, length: 4 })).toThrow();
        expect(() => readCommandText(MEMORY, { offset: 0, length: 0 })).toThrow();
        expect(readCommandText(CORE_RAM, { offset: 0xfffc, length: 4 })).toBe(
            'READ_CORE_RAM fffc 4',
        );
        expect(() => readCommandText(CORE_RAM, { offset: 0xfffc, length: 5 })).toThrow(/seam/);
        const fake = await fakeRetroArch(ramOf());
        const link = await tryOn(fake);
        expect(() =>
            link.burst(MEMORY, [
                { offset: 0, length: 4 },
                { offset: RAM_BYTES - 2, length: 4 },
            ]),
        ).toThrow(/passes the end/);
        await new Promise(r => setTimeout(r, 50));
        expect(fake.received).toEqual([]);
    });
});

describe('the replies taken', () => {
    it('gives the bytes of every read of a burst, in order', async () => {
        const ram = ramOf();
        const fake = await fakeRetroArch(ram);
        const replies = await (
            await tryOn(fake)
        ).burst(MEMORY, [
            { offset: 0x3c998, length: 4 },
            { offset: 0x100, length: 16 },
            { offset: 0x3c998, length: 4 },
        ]);
        expect(replies).toEqual([
            { kind: 'bytes', bytes: ram.slice(0x3c998, 0x3c99c) },
            { kind: 'bytes', bytes: ram.slice(0x100, 0x110) },
            { kind: 'bytes', bytes: ram.slice(0x3c998, 0x3c99c) },
        ]);
    });

    it('NETCMD-04: a reply from another port is dropped, never taken', async () => {
        const fake = await fakeRetroArch(ramOf());
        fake.faults.push('other-port');
        await expect(
            (await tryOn(fake, 300)).burst(MEMORY, [{ offset: 0, length: 4 }]),
        ).rejects.toBeInstanceOf(NetcmdUnansweredError);
    });

    it.each(['short', 'oversized', 'malformed'] as const)(
        'NETCMD-04: a %s reply fails the burst',
        async fault => {
            const fake = await fakeRetroArch(ramOf());
            fake.faults.push(fault);
            const burst = (await tryOn(fake)).burst(MEMORY, [{ offset: 0, length: 4 }]);
            await expect(burst).rejects.toBeInstanceOf(NetcmdReplyError);
        },
    );

    it("NETCMD-04: a short reply's error names no reply text", async () => {
        const fake = await fakeRetroArch(ramOf());
        fake.faults.push('short');
        const burst = (await tryOn(fake)).burst(MEMORY, [{ offset: 0, length: 4 }]);
        await expect(burst).rejects.toThrow(
            'RetroArch answered 3 bytes of 4 at READ_CORE_MEMORY 0',
        );
    });

    it('NETCMD-05: a lost reply fails the burst: the reply after it is out of place', async () => {
        const fake = await fakeRetroArch(ramOf());
        fake.faults.push('drop');
        const burst = (await tryOn(fake)).burst(MEMORY, [
            { offset: 0, length: 4 },
            { offset: 8, length: 4 },
        ]);
        await expect(burst).rejects.toBeInstanceOf(NetcmdUnansweredError);
    });

    it('NETCMD-05: a lost last reply fails the burst when its time is up', async () => {
        const fake = await fakeRetroArch(ramOf());
        fake.faults.push('drop');
        const burst = (await tryOn(fake, 200)).burst(MEMORY, [{ offset: 0, length: 4 }]);
        await expect(burst).rejects.toBeInstanceOf(NetcmdUnansweredError);
    });

    it('NETCMD-05: a burst whose replies would pass the bound is refused before sending', async () => {
        const fake = await fakeRetroArch(ramOf());
        const link = await tryOn(fake);
        const reads = Array.from({ length: 6 }, (_, i) => ({
            offset: i * NETCMD_READ_MAX_BYTES,
            length: NETCMD_READ_MAX_BYTES,
        }));
        expect(() => link.burst(MEMORY, reads)).toThrow(NetcmdBurstTooBigError);
        expect(link.burstReplyBytes).toBeLessThanOrEqual(256 * 1024);
        await new Promise(r => setTimeout(r, 50));
        expect(fake.received).toEqual([]);
    });

    it('answers "no memory" when the core has none there', async () => {
        const fake = await fakeRetroArch(ramOf(), { memoryBase: null });
        const [reply] = await (await tryOn(fake)).burst(MEMORY, [{ offset: 0, length: 4 }]);
        expect(reply).toEqual({ kind: 'no-memory' });
    });

    it('VERSION is null when nothing answers', async () => {
        const fake = await fakeRetroArch(ramOf());
        const port = fake.port;
        await fake.stop();
        fakes.splice(0);
        const link = await NetcmdTry.open(port, 200);
        tries.push(link);
        expect(await link.version()).toBeNull();
    });
});
