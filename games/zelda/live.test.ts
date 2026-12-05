import { gameMemoryOf, type MemoryReader } from '@gameslate/sources';
import { describe, expect, it } from 'vitest';
import type { ActorLabel, ActorLayout } from './live.js';
import { keeseLabel, labelActor, PC_X64, readEnemies, readNpcs, zeldaPosition } from './live.js';

/* The plugin's view of the fake process (what the core hands a session). */
const fakeReader = (...args: Parameters<typeof fakeReaderProcess>) =>
    gameMemoryOf(fakeReaderProcess(...args));

/* A small actor layout and a fake process holding a few actors linked through `next`. */
const LAYOUT: ActorLayout = {
    id: 0x00,
    room: 0x03,
    params: 0x1c,
    worldPos: 0x24,
    shapeRotY: 0x30,
    next: 0x40,
    update: 0x48,
    bytes: 0x50,
    platform: PC_X64,
};
const HEAD = 0x100000n;

interface FakeActor {
    at: bigint;
    id: number;
    x: number;
    z: number;
    next: bigint;
    live?: boolean;
    room?: number;
}

function fakeReaderProcess(actors: FakeActor[], head: bigint): MemoryReader {
    const mem = new Map<bigint, Buffer>();
    const headBuf = Buffer.alloc(8);
    headBuf.writeBigUInt64LE(head);
    mem.set(HEAD, headBuf);
    for (const a of actors) {
        const b = Buffer.alloc(LAYOUT.bytes);
        b.writeUInt16LE(a.id, LAYOUT.id);
        b.writeInt8(a.room ?? 2, LAYOUT.room);
        b.writeFloatLE(a.x, LAYOUT.worldPos);
        b.writeFloatLE(5, LAYOUT.worldPos + 4);
        b.writeFloatLE(a.z, LAYOUT.worldPos + 8);
        b.writeUInt16LE(0x4000, LAYOUT.shapeRotY);
        b.writeBigUInt64LE(a.next, LAYOUT.next);
        b.writeBigUInt64LE(a.live === false ? 0n : 0xdeadn, LAYOUT.update);
        mem.set(a.at, b);
    }
    return {
        pid: 1,
        exePath: '/fake',
        buildId: null,
        isPie: false,
        moduleBase: 0n,
        symbols: new Map(),
        refreshMappings: () => undefined,
        imageRegions: () => [],
        readableRegions: () => [],
        isValidRange: () => true,
        resolveSymbol: () => null,
        read: (address, length) => mem.get(address)?.subarray(0, length) ?? null,
        close: () => undefined,
    };
}

const label = (id: number): string | null =>
    id === 7 ? 'Octorok' : id === 8 ? 'Shopkeeper' : null;

describe('Zelda actor lists', () => {
    it('reads labelled live actors, stops at a cycle and skips unlabelled or dead ones', () => {
        const reader = fakeReader(
            [
                { at: 0x200000n, id: 7, x: 10.04, z: -3, next: 0x200100n },
                { at: 0x200100n, id: 9, x: 0, z: 0, next: 0x200200n },
                { at: 0x200200n, id: 7, x: 1, z: 1, next: 0x200300n, live: false },
                { at: 0x200300n, id: 7, x: 99999, z: 0, next: 0x200000n },
            ],
            0x200000n,
        );
        expect(readEnemies(reader, [HEAD], LAYOUT, label)).toEqual([
            { id: 'live_200000', label: 'Octorok', x: 10, y: 5, z: -3, headingDeg: 90, roomId: 2 },
        ]);
    });

    it('keeps one of two same-label NPCs standing on the same spot', () => {
        const reader = fakeReader(
            [
                { at: 0x300000n, id: 8, x: 0, z: 0, next: 0x300100n },
                { at: 0x300100n, id: 8, x: 10, z: 10, next: 0x300200n },
                { at: 0x300200n, id: 8, x: 40, z: 0, next: 0n, room: -1 },
            ],
            0x300000n,
        );
        const npcs = readNpcs(reader, [HEAD], LAYOUT, label);
        expect(npcs.map(n => n.id)).toEqual(['npc_300000', 'npc_300200']);
        expect(npcs[1]).not.toHaveProperty('roomId');
    });
});

describe('actor labels', () => {
    it('picks a variant from params', () => {
        const table = new Map<number, ActorLabel>([
            [0x13, keeseLabel],
            [0x2, 'Stalfos'],
        ]);
        expect(labelActor(table, 0x13, 1)).toBe('Fire Keese');
        expect(labelActor(table, 0x13, 4)).toBe('Ice Keese');
        expect(labelActor(table, 0x13, 0)).toBe('Keese');
        expect(labelActor(table, 0x2, 0)).toBe('Stalfos');
        expect(labelActor(table, 0x99, 0)).toBeNull();
    });
});

describe('zeldaPosition', () => {
    it('only places Link in phases with a position and inside the world', () => {
        const pos = { x: 1.26, y: 2, z: -3 };
        expect(zeldaPosition(pos, 0x8000, 3, 'in_stage')).toEqual({
            x: 1.3,
            y: 2,
            z: -3,
            headingDeg: 180,
            roomId: 3,
        });
        expect(zeldaPosition(pos, 0, 3, 'menu')).toBeNull();
        expect(zeldaPosition({ ...pos, x: 40000 }, 0, 3, 'in_stage')).toBeNull();
    });
});
