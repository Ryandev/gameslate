import { gameMemoryOf, type MemoryReader } from '@gameslate/sources';
import { describe, expect, it } from 'vitest';
import { PD_STRUCT_OFFSETS_514BF7A as O } from './offsets.js';
import { readChrSlots, readInventoryList } from './source.js';

const BASE = 0x100000n;
const STRIDE = 0x40n;

/* The plugin's view of the fake process (what the core hands a session). */
const inventory = (...args: Parameters<typeof inventoryProcess>) =>
    gameMemoryOf(inventoryProcess(...args));

/* invitems laid out at BASE + i*STRIDE; next[i] is the index linked to (null = 0 pointer). */
function inventoryProcess(
    items: Array<{ type: number; weapon: number; next: number | null }>,
): MemoryReader {
    const mem = Buffer.alloc(items.length * Number(STRIDE));
    items.forEach((it, i) => {
        const at = i * Number(STRIDE);
        mem.writeInt32LE(it.type, at + O.invitem.type);
        if (it.type === 1) mem.writeInt16LE(it.weapon, at + O.invitem.weap_weapon1);
        else mem.writeInt32LE(it.weapon, at + O.invitem.weap_weapon1);
        mem.writeBigUInt64LE(
            it.next === null ? 0n : BASE + BigInt(it.next) * STRIDE,
            at + O.invitem.next,
        );
    });
    const inRange = (a: bigint, n: number) =>
        a >= BASE && a + BigInt(n) <= BASE + BigInt(mem.length);
    return {
        pid: 1,
        exePath: '/pd',
        buildId: null,
        isPie: false,
        moduleBase: 0n,
        symbols: new Map(),
        refreshMappings: () => undefined,
        imageRegions: () => [],
        readableRegions: () => [],
        isValidRange: inRange,
        resolveSymbol: () => null,
        read: (a, n) =>
            inRange(a, n)
                ? Buffer.from(mem.subarray(Number(a - BASE), Number(a - BASE) + n))
                : null,
        close: () => undefined,
    };
}

describe('readInventoryList', () => {
    it('walks the circular list once, keeping weapon numbers of weapon and dual items', () => {
        const r = inventory([
            { type: 1, weapon: 2, next: 1 },
            { type: 2, weapon: 99, next: 2 },
            { type: 3, weapon: 5, next: 0 },
        ]);
        expect(readInventoryList(r, BASE)).toEqual([2, 5]);
    });

    it('stops after 32 items on a corrupt, never-closing chain', () => {
        const n = 40;
        const r = inventory(
            Array.from({ length: n }, (_, i) => ({
                type: 1,
                weapon: i + 1,
                next: i + 1 < n ? i + 1 : null,
            })),
        );
        expect(readInventoryList(r, BASE)).toHaveLength(32);
    });

    it('stops on a loop that skips the head', () => {
        const r = inventory([
            { type: 1, weapon: 1, next: 1 },
            { type: 1, weapon: 2, next: 2 },
            { type: 1, weapon: 3, next: 1 },
        ]);
        expect(readInventoryList(r, BASE)).toEqual([1, 2, 3]);
    });
});

describe('readChrSlots', () => {
    it('reads active g_ChrSlots entries and skips Joanna and model-less slots', () => {
        const chrSlotsSym = BASE;
        const numChrSlotsSym = BASE + 0x10n;
        const slotsBase = BASE + 0x100n;
        const prop0 = BASE + 0x1000n;
        const propJoanna = BASE + 0x1100n;
        const mem = Buffer.alloc(0x1400);

        mem.writeBigUInt64LE(slotsBase, Number(chrSlotsSym - BASE));
        mem.writeInt32LE(3, Number(numChrSlotsSym - BASE));

        /* slot 0: active guard */
        const s0 = Number(slotsBase - BASE);
        mem.writeInt16LE(7, s0 + O.chrdata.chrnum);
        mem.writeInt8(1, s0 + O.chrdata.actiontype);
        mem.writeInt16LE(0x6e, s0 + O.chrdata.bodynum);
        mem.writeBigUInt64LE(prop0, s0 + O.chrdata.prop);
        mem.writeBigUInt64LE(0x200000n, s0 + O.chrdata.model);
        mem.writeUInt8(0x02, s0 + O.chrdata.team);
        mem.writeInt16LE(5, s0 + O.chrdata.floorroom);

        const p0 = Number(prop0 - BASE);
        mem.writeUInt8(3, p0 + O.prop.type);
        mem.writeFloatLE(120, p0 + O.prop.pos + 0);
        mem.writeFloatLE(10, p0 + O.prop.pos + 4);
        mem.writeFloatLE(-40, p0 + O.prop.pos + 8);
        mem.writeInt16LE(9, p0 + O.prop.rooms);

        /* slot 1: Joanna's own prop -> skipped */
        const s1 = s0 + O.chrdata.size;
        mem.writeInt16LE(0, s1 + O.chrdata.chrnum);
        mem.writeBigUInt64LE(propJoanna, s1 + O.chrdata.prop);
        mem.writeBigUInt64LE(0x200000n, s1 + O.chrdata.model);

        /* slot 2: unused chrnum = -1 -> skipped */
        const s2 = s1 + O.chrdata.size;
        mem.writeInt16LE(-1, s2 + O.chrdata.chrnum);

        const inRange = (a: bigint, n: number) =>
            a >= BASE && a + BigInt(n) <= BASE + BigInt(mem.length);
        const reader = gameMemoryOf({
            pid: 1,
            exePath: '/pd',
            buildId: null,
            isPie: false,
            moduleBase: 0n,
            symbols: new Map(),
            refreshMappings: () => undefined,
            imageRegions: () => [],
            readableRegions: () => [],
            isValidRange: inRange,
            resolveSymbol: () => null,
            read: (a, n) =>
                inRange(a, n)
                    ? Buffer.from(mem.subarray(Number(a - BASE), Number(a - BASE) + n))
                    : null,
            close: () => undefined,
        });

        expect(readChrSlots(reader, chrSlotsSym, numChrSlotsSym, propJoanna)).toEqual([
            {
                chrnum: 7,
                headnum: 0,
                actionType: 1,
                bodynum: 0x6e,
                hidden: 0,
                hidden2: 0,
                chrflags: 0,
                team: 0x02,
                propType: 3,
                pos: { x: 120, y: 10, z: -40 },
                roomId: 9,
            },
        ]);
    });
});
