import { describe, expect, it } from 'vitest';
import {
    CARD_BLOCK,
    cardChecksums,
    cardFileFor,
    gciName,
    listCardFiles,
    putGciOnCard,
} from './gci-card.js';

/* a freshly formatted card of `mbits` megabits, as CARDFormat lays one out (blocks 0-4 system) */
function formatCard(mbits = 4): Uint8Array {
    const blocks = mbits * 16;
    const card = new Uint8Array(blocks * CARD_BLOCK);
    const view = new DataView(card.buffer);
    view.setUint16(0x22, mbits);
    const [idSum, idInv] = cardChecksums(card.subarray(0, 0x1fc));
    view.setUint16(0x1fc, idSum);
    view.setUint16(0x1fe, idInv);
    for (const copy of [1, 2]) {
        const at = copy * CARD_BLOCK;
        card.fill(0xff, at, at + CARD_BLOCK - 0x40);
        view.setUint16(at + 127 * 0x40 + 0x3a, copy - 1);
        const [s, i] = cardChecksums(card.subarray(at, at + CARD_BLOCK - 4));
        view.setUint16(at + CARD_BLOCK - 4, s);
        view.setUint16(at + CARD_BLOCK - 2, i);
    }
    for (const copy of [3, 4]) {
        const at = copy * CARD_BLOCK;
        view.setUint16(at + 4, copy - 3);
        view.setUint16(at + 6, blocks - 5);
        view.setUint16(at + 8, 4);
        const [s, i] = cardChecksums(card.subarray(at + 4, at + CARD_BLOCK));
        view.setUint16(at, s);
        view.setUint16(at + 2, i);
    }
    return card;
}

/* a .gci of `blocks` blocks, each block filled with `fill + its index` */
function makeGci(name: string, blocks: number, fill: number, game = 'GZLE01'): Uint8Array {
    const gci = new Uint8Array(0x40 + blocks * CARD_BLOCK);
    gci.set(
        [...game].map(c => c.charCodeAt(0)),
        0,
    );
    gci.set(
        [...name].map(c => c.charCodeAt(0)),
        8,
    );
    new DataView(gci.buffer).setUint16(0x36, 0x1234); /* the sharer's card's start block */
    new DataView(gci.buffer).setUint16(0x38, blocks);
    for (let b = 0; b < blocks; b++)
        gci.fill(fill + b, 0x40 + b * CARD_BLOCK, 0x40 + (b + 1) * CARD_BLOCK);
    return gci;
}

/* the file's bytes, following the current block map from its directory entry */
function readFile(card: Uint8Array, name: string): Uint8Array {
    const view = new DataView(card.buffer, card.byteOffset);
    const newer = (a: number, b: number) =>
        ((view.getUint16(a) - view.getUint16(b)) << 16) >> 16 < 0 ? 1 : 0;
    const dir =
        CARD_BLOCK *
        (1 + newer(CARD_BLOCK + 127 * 0x40 + 0x3a, 2 * CARD_BLOCK + 127 * 0x40 + 0x3a));
    const fat = CARD_BLOCK * (3 + newer(3 * CARD_BLOCK + 4, 4 * CARD_BLOCK + 4));
    for (let i = 0; i < 127; i++) {
        const e = card.subarray(dir + i * 0x40, dir + (i + 1) * 0x40);
        if (e[0] === 0xff || gciName(e) !== name) continue;
        const out: number[] = [];
        let block = view.getUint16(dir + i * 0x40 + 0x36);
        for (let n = view.getUint16(dir + i * 0x40 + 0x38); n > 0; n--) {
            out.push(...card.subarray(block * CARD_BLOCK, (block + 1) * CARD_BLOCK));
            block = view.getUint16(fat + block * 2);
        }
        expect(block, 'the chain ends on 0xffff').toBe(0xffff);
        return Uint8Array.from(out);
    }
    throw new Error(`${name} isn't on the card`);
}

describe('putGciOnCard', () => {
    it('puts a save on a blank card that still mounts, with its bytes in order', () => {
        const gci = makeGci('gczelda', 3, 0x10);
        const { card, replaced } = putGciOnCard(formatCard(), gci);
        expect(replaced).toBe(false);
        expect(listCardFiles(card)).toEqual([{ name: 'GZLE01 gczelda', blocks: 3 }]);
        expect(readFile(card, 'GZLE01 gczelda')).toEqual(gci.subarray(0x40));
    });

    it('replaces the file of the same name, freeing its blocks, and keeps the others', () => {
        const first = putGciOnCard(formatCard(), makeGci('gczelda', 3, 0x10)).card;
        const other = putGciOnCard(first, makeGci('other', 2, 0x40, 'GXXE01')).card;
        const again = putGciOnCard(other, makeGci('gczelda', 3, 0x80));
        expect(again.replaced).toBe(true);
        expect(listCardFiles(again.card)).toEqual([
            { name: 'GZLE01 gczelda', blocks: 3 },
            { name: 'GXXE01 other', blocks: 2 },
        ]);
        expect(readFile(again.card, 'GZLE01 gczelda')[0]).toBe(0x80);
        expect(readFile(again.card, 'GXXE01 other')[CARD_BLOCK]).toBe(0x41);
        /* a 4 Mbit card has 59 data blocks: 5 in use, so 54 free */
        const fat = 3 * CARD_BLOCK;
        expect(new DataView(again.card.buffer).getUint16(fat + 6)).toBe(64 - 5 - 5);
    });

    it('fills every block a card has, then refuses one more', () => {
        const full = putGciOnCard(formatCard(), makeGci('big', 59, 0)).card;
        expect(() => putGciOnCard(full, makeGci('more', 1, 0))).toThrow(/0 free blocks/);
    });

    it('refuses a card whose directory fails its checksum, and leaves the input as it was', () => {
        const card = formatCard();
        card[CARD_BLOCK + 5] = 0x00;
        const before = card.slice();
        expect(() => putGciOnCard(card, makeGci('gczelda', 1, 0))).toThrow(
            /directory copy 1 fails/,
        );
        expect(card).toEqual(before);
    });

    it('refuses a block map that fails its checksum', () => {
        const card = formatCard();
        card[4 * CARD_BLOCK + 100] = 1;
        expect(() => putGciOnCard(card, makeGci('gczelda', 1, 0))).toThrow(/block map copy 2/);
    });

    it('refuses a file that is not a raw card (its size disagrees with its id)', () => {
        expect(() =>
            putGciOnCard(formatCard().subarray(0, 32 * CARD_BLOCK), makeGci('a', 1, 0)),
        ).toThrow(/not a raw memory card/);
    });

    it('refuses a .gci whose length disagrees with its entry', () => {
        const gci = makeGci('gczelda', 2, 0).subarray(0, 0x40 + CARD_BLOCK);
        expect(() => putGciOnCard(formatCard(), gci)).toThrow(/entry says 2 blocks/);
    });

    it('writes the newer check code into both copies, so either mounts the same', () => {
        const { card } = putGciOnCard(formatCard(), makeGci('gczelda', 1, 0));
        expect(card.subarray(CARD_BLOCK, 2 * CARD_BLOCK)).toEqual(
            card.subarray(2 * CARD_BLOCK, 3 * CARD_BLOCK),
        );
        expect(new DataView(card.buffer).getUint16(CARD_BLOCK + 127 * 0x40 + 0x3a)).toBe(2);
    });
});

describe('cardFileFor', () => {
    it.each([
        ['GZLE01', 'MemoryCardA.USA.raw'],
        ['GZLJ01', 'MemoryCardA.JAP.raw'],
        ['GZLP01', 'MemoryCardA.EUR.raw'],
    ])('%s goes on %s', (game, file) => {
        expect(cardFileFor(makeGci('x', 1, 0, game))).toBe(file);
    });

    it('refuses a region it has no card for', () => {
        expect(() => cardFileFor(makeGci('x', 1, 0, 'GZLK01'))).toThrow(/region "K"/);
    });
});

describe('cardChecksums', () => {
    it('sums u16s big-endian, with 0xffff read as 0', () => {
        expect(cardChecksums(Uint8Array.from([0x00, 0x01, 0x00, 0x02]))).toEqual([3, 0xfffb]);
        expect(cardChecksums(Uint8Array.from([0xff, 0xff]))).toEqual([0, 0]);
    });
});
