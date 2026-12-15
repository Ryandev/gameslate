import { describe, expect, it } from 'vitest';
import {
    listVmuFiles,
    parseVmi,
    putVmsOnCard,
    VMI_BYTES,
    VMU_BLOCK,
    VMU_BLOCKS,
} from './vmu-card.js';

/* a VMU as the BIOS formats one: root 255, FAT 254, directory 253 down to 241, 200 user blocks */
function formatVmu(): Uint8Array {
    const card = new Uint8Array(VMU_BLOCKS * VMU_BLOCK);
    const view = new DataView(card.buffer);
    const root = 255 * VMU_BLOCK;
    card.fill(0x55, root, root + 16);
    view.setUint16(root + 0x46, 254, true);
    view.setUint16(root + 0x48, 1, true);
    view.setUint16(root + 0x4a, 253, true);
    view.setUint16(root + 0x4c, 13, true);
    view.setUint16(root + 0x50, 200, true);
    const fat = (b: number, v: number) => view.setUint16(254 * VMU_BLOCK + b * 2, v, true);
    for (let b = 0; b < VMU_BLOCKS; b++) fat(b, 0xfffc);
    fat(255, 0xfffa);
    fat(254, 0xfffa);
    for (let b = 253; b > 241; b--) fat(b, b - 1);
    fat(241, 0xfffa);
    return card;
}

function vmiFor(name: string, blocks: number, mode = 0): Uint8Array {
    const vmi = new Uint8Array(VMI_BYTES);
    const view = new DataView(vmi.buffer);
    view.setUint16(0x44, 2003, true);
    vmi.set([5, 31, 2, 0, 12, 6], 0x46);
    vmi.set(
        [...name].map(c => c.charCodeAt(0)),
        0x58,
    );
    view.setUint16(0x64, mode, true);
    view.setUint32(0x68, blocks * VMU_BLOCK, true);
    return vmi;
}

const vmsOf = (blocks: number, seed: number) =>
    Uint8Array.from({ length: blocks * VMU_BLOCK }, (_, i) => (i + seed) & 0xff);

const fatOf = (card: Uint8Array, b: number) =>
    new DataView(card.buffer, card.byteOffset).getUint16(254 * VMU_BLOCK + b * 2, true);
const dirEntry = (card: Uint8Array, i: number) =>
    card.subarray(253 * VMU_BLOCK + i * 32, 253 * VMU_BLOCK + (i + 1) * 32);

/** A file's bytes read back through the card's own directory and FAT, as the BIOS reads them. */
function readBack(card: Uint8Array, name: string): Uint8Array {
    for (let i = 0; i < 16; i++) {
        const e = dirEntry(card, i);
        if (String.fromCharCode(...e.subarray(4, 16)).replace(/\0+$/, '') !== name) continue;
        const out: number[] = [];
        for (let b = e[2]! | (e[3]! << 8); ; b = fatOf(card, b)) {
            out.push(...card.subarray(b * VMU_BLOCK, (b + 1) * VMU_BLOCK));
            if (fatOf(card, b) === 0xfffa) return Uint8Array.from(out);
        }
    }
    throw new Error(`${name} not on the card`);
}

describe('putVmsOnCard: a shared .VMS onto a VMU image', () => {
    it('writes the file where the BIOS would, readable back through the directory and FAT', () => {
        const vms = vmsOf(3, 1);
        const { card, replaced, name } = putVmsOnCard(formatVmu(), vmiFor('SONICADV_INT', 3), vms);
        expect({ replaced, name }).toEqual({ replaced: false, name: 'SONICADV_INT' });
        expect(readBack(card, 'SONICADV_INT')).toEqual(vms);
        /* the highest user blocks, chained downward */
        expect([fatOf(card, 199), fatOf(card, 198), fatOf(card, 197)]).toEqual([198, 197, 0xfffa]);
        const e = dirEntry(card, 0);
        expect([e[0], e[1], e[2]! | (e[3]! << 8), e[0x18]]).toEqual([0x33, 0, 199, 3]);
        /* 2003-05-31 02:00:12, a Saturday (the VMI's 6 from Sunday, the entry's 5 from Monday), in BCD */
        expect([...e.subarray(0x10, 0x18)]).toEqual([
            0x20, 0x03, 0x05, 0x31, 0x02, 0x00, 0x12, 0x05,
        ]);
        expect(listVmuFiles(card)).toEqual([{ name: 'SONICADV_INT', blocks: 3 }]);
    });

    it('leaves the input card as it was', () => {
        const before = formatVmu();
        const copy = Uint8Array.from(before);
        putVmsOnCard(before, vmiFor('SONICADV_INT', 1), vmsOf(1, 0));
        expect(before).toEqual(copy);
    });

    it('replaces a file of the same name, freeing its blocks, and keeps the others', () => {
        let card = putVmsOnCard(formatVmu(), vmiFor('OTHER_GAME', 2), vmsOf(2, 9)).card;
        card = putVmsOnCard(card, vmiFor('SONICADV_INT', 4), vmsOf(4, 1)).card;
        const next = putVmsOnCard(card, vmiFor('SONICADV_INT', 2), vmsOf(2, 5));
        expect(next.replaced).toBe(true);
        expect(readBack(next.card, 'SONICADV_INT')).toEqual(vmsOf(2, 5));
        expect(readBack(next.card, 'OTHER_GAME')).toEqual(vmsOf(2, 9));
        expect(listVmuFiles(next.card)).toEqual([
            { name: 'OTHER_GAME', blocks: 2 },
            { name: 'SONICADV_INT', blocks: 2 },
        ]);
        /* 2 + 2 blocks in use: the old file's other two are free again */
        const used = Array.from({ length: 200 }, (_, b) => fatOf(next.card, b)).filter(
            v => v !== 0xfffc,
        );
        expect(used).toHaveLength(4);
    });

    it('refuses a card holding two files of the name, choosing neither', () => {
        const once = putVmsOnCard(formatVmu(), vmiFor('SONICADV_INT', 1), vmsOf(1, 0)).card;
        const twice = Uint8Array.from(once);
        /* a second entry of the same name, as some tools write one */
        twice.set(dirEntry(once, 0), 253 * VMU_BLOCK + 32);
        expect(() => putVmsOnCard(twice, vmiFor('SONICADV_INT', 1), vmsOf(1, 1))).toThrow(
            /holds 2 files named SONICADV_INT/,
        );
    });

    it('marks a copy-protected save as the VMI says', () => {
        const { card } = putVmsOnCard(formatVmu(), vmiFor('SONICADV_INT', 1, 1), vmsOf(1, 0));
        expect(dirEntry(card, 0)[1]).toBe(0xff);
    });

    it('refuses a card with no room, a game file and a .VMS its .VMI disagrees with', () => {
        expect(() => putVmsOnCard(formatVmu(), vmiFor('BIG', 201), vmsOf(201, 0))).toThrow(
            /200 free blocks, BIG needs 201/,
        );
        expect(() => putVmsOnCard(formatVmu(), vmiFor('A_GAME', 1, 2), vmsOf(1, 0))).toThrow(
            /a VMU game/,
        );
        expect(() => putVmsOnCard(formatVmu(), vmiFor('SONICADV_INT', 2), vmsOf(1, 0))).toThrow(
            /holds 512 bytes, its .VMI says 1024/,
        );
        expect(() => parseVmi(new Uint8Array(100))).toThrow(/not a .VMI: 100 bytes/);
        expect(() => parseVmi(new Uint8Array(VMI_BYTES))).toThrow(/names no file/);
    });

    it("refuses an image that isn't a formatted VMU", () => {
        const vmi = vmiFor('SONICADV_INT', 1);
        expect(() => putVmsOnCard(new Uint8Array(1000), vmi, vmsOf(1, 0))).toThrow(
            /not a VMU image/,
        );
        expect(() =>
            putVmsOnCard(new Uint8Array(VMU_BLOCKS * VMU_BLOCK), vmi, vmsOf(1, 0)),
        ).toThrow(/isn't formatted/);
        const shortDir = formatVmu();
        new DataView(shortDir.buffer).setUint16(254 * VMU_BLOCK + 245 * 2, 0xfffa, true);
        expect(() => putVmsOnCard(shortDir, vmi, vmsOf(1, 0))).toThrow(
            /directory chains 9 blocks, its root says 13/,
        );
    });

    it('refuses to replace a file whose chain loops or disagrees with its entry', () => {
        const card = putVmsOnCard(formatVmu(), vmiFor('SONICADV_INT', 3), vmsOf(3, 0)).card;
        const looped = Uint8Array.from(card);
        new DataView(looped.buffer).setUint16(254 * VMU_BLOCK + 197 * 2, 199, true);
        expect(() => putVmsOnCard(looped, vmiFor('SONICADV_INT', 1), vmsOf(1, 0))).toThrow(
            /chain runs to block 199/,
        );
        const short = Uint8Array.from(card);
        new DataView(short.buffer).setUint16(254 * VMU_BLOCK + 198 * 2, 0xfffa, true);
        expect(() => putVmsOnCard(short, vmiFor('SONICADV_INT', 1), vmsOf(1, 0))).toThrow(
            /chain holds 2 blocks, its entry says 3/,
        );
    });
});
