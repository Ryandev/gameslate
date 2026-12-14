import { createHash } from 'node:crypto';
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

/* the card the golden test writes, hashed once its table fields had been checked by hand */
const GOLDEN_CARD_SHA256 = 'dec4435308d4c6fa06abb0d40a62fc7d620e0c5b99fc853bbf7b65f84ce2cc55';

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
    /* VerifyDir / VerifyFAT: the s16 codes subtracted as ints, no wrap */
    const newer = (a: number, b: number) => (view.getInt16(a) - view.getInt16(b) < 0 ? 1 : 0);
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

const DIR_CODE = 127 * 0x40 + 0x3a;
const DIR_SUM = CARD_BLOCK - 4;

/* re-seals one directory copy (1 or 2) after a test edits it */
function sealDir(card: Uint8Array, copy: number): void {
    const at = copy * CARD_BLOCK;
    const [s, i] = cardChecksums(card.subarray(at, at + DIR_SUM));
    new DataView(card.buffer).setUint16(at + DIR_SUM, s);
    new DataView(card.buffer).setUint16(at + DIR_SUM + 2, i);
}

/* edits both block map copies' words, then counts their free blocks and re-seals them, so the
 * card still mounts and only the edited chain is wrong */
function editFat(card: Uint8Array, words: Record<number, number>): void {
    const view = new DataView(card.buffer);
    for (const copy of [3, 4]) {
        const at = copy * CARD_BLOCK;
        for (const [block, v] of Object.entries(words)) view.setUint16(at + Number(block) * 2, v);
        let free = 0;
        for (let b = 5; b < card.length / CARD_BLOCK; b++)
            if (view.getUint16(at + b * 2) === 0) free++;
        view.setUint16(at + 6, free);
        const [s, i] = cardChecksums(card.subarray(at + 4, at + CARD_BLOCK));
        view.setUint16(at, s);
        view.setUint16(at + 2, i);
    }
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

/* 2026-12-14, the review's left-over items for the core's .gci import */
describe('putGciOnCard, as the console reads a card', () => {
    it('follows a fragmented card: a replaced file takes the freed gap, then blocks past it', () => {
        let card = putGciOnCard(formatCard(), makeGci('a', 2, 0x10)).card; /* blocks 5, 6 */
        card = putGciOnCard(card, makeGci('b', 2, 0x20)).card; /* 7, 8 */
        card = putGciOnCard(card, makeGci('c', 2, 0x30)).card; /* 9, 10 */
        const b = makeGci('b', 3, 0x50);
        const { card: out, replaced } = putGciOnCard(card, b);
        expect(replaced).toBe(true);
        const fat = new DataView(out.buffer, 4 * CARD_BLOCK);
        expect([fat.getUint16(7 * 2), fat.getUint16(8 * 2), fat.getUint16(11 * 2)]).toEqual([
            8, 11, 0xffff,
        ]);
        expect(readFile(out, 'GZLE01 b')).toEqual(b.subarray(0x40));
        expect(readFile(out, 'GZLE01 c')).toEqual(makeGci('c', 2, 0x30).subarray(0x40));
    });

    it('writes a golden card: every table field checked by hand, every other byte by hash', () => {
        const { card } = putGciOnCard(formatCard(), makeGci('gczelda', 3, 0x10));
        const view = new DataView(card.buffer);
        for (const copy of [3, 4]) {
            const at = copy * CARD_BLOCK;
            /* check code 1 was the newer, so 2; 64 blocks less 5 system and 3 used; last given 7 */
            expect([2, 3, 4].map(w => view.getUint16(at + w * 2))).toEqual([2, 56, 7]);
            expect([5, 6, 7, 8].map(b => view.getUint16(at + b * 2))).toEqual([6, 7, 0xffff, 0]);
        }
        for (const copy of [1, 2]) {
            const at = copy * CARD_BLOCK;
            expect(view.getUint16(at + 0x36), 'start block').toBe(5);
            expect(view.getUint16(at + 0x38), 'length').toBe(3);
            expect(view.getUint16(at + DIR_CODE)).toBe(2);
            expect(card[at + 0x40], 'slot 1 stays free').toBe(0xff);
        }
        expect(createHash('sha256').update(card).digest('hex')).toBe(GOLDEN_CARD_SHA256);
    });

    it('mounts the copy with the newer code as the console does, 0x7fff newer than 0x8000', () => {
        const card = putGciOnCard(formatCard(), makeGci('gczelda', 1, 0)).card;
        const view = new DataView(card.buffer);
        /* copy 1 holds the file at 0x7fff; copy 2 is empty at 0x8000 (-32768): VerifyDir's
         * 0x7fff - (-32768) is positive, so copy 1 is the one mounted */
        view.setUint16(CARD_BLOCK + DIR_CODE, 0x7fff);
        sealDir(card, 1);
        card.fill(0xff, 2 * CARD_BLOCK, 2 * CARD_BLOCK + 127 * 0x40);
        view.setUint16(2 * CARD_BLOCK + DIR_CODE, 0x8000);
        sealDir(card, 2);
        expect(listCardFiles(card)).toEqual([{ name: 'GZLE01 gczelda', blocks: 1 }]);
    });

    it.each([
        ['a block in the chain is free', { 6: 0 }, /reaches block 6, which is free/],
        ['the chain ends early', { 5: 0xffff, 6: 0 }, /ends at block 5, short of its length/],
        ['the chain loops back', { 6: 5 }, /reaches block 5, which is free/],
        ['the chain runs on', { 7: 9 }, /runs on past its length/],
    ])('refuses to free a file whose %s', (_why, words, error) => {
        const card = putGciOnCard(formatCard(), makeGci('gczelda', 3, 0)).card; /* 5, 6, 7 */
        editFat(card, words);
        expect(() => putGciOnCard(card, makeGci('gczelda', 1, 0))).toThrow(error);
    });

    it('refuses a block map whose free count disagrees with its blocks', () => {
        const card = formatCard();
        const view = new DataView(card.buffer);
        for (const copy of [3, 4]) {
            const at = copy * CARD_BLOCK;
            view.setUint16(at + 6, 58);
            const [s, i] = cardChecksums(card.subarray(at + 4, at + CARD_BLOCK));
            view.setUint16(at, s);
            view.setUint16(at + 2, i);
        }
        expect(() => putGciOnCard(card, makeGci('a', 1, 0))).toThrow(
            /counts 58 free blocks, it has 59/,
        );
    });

    it('refuses a .gci whose directory entry is a free one', () => {
        const gci = makeGci('gczelda', 1, 0);
        gci[0] = 0xff;
        expect(() => putGciOnCard(formatCard(), gci)).toThrow(/entry is a free one/);
    });

    it('matches a file by its game code, maker and name only, as the console does', () => {
        const card = putGciOnCard(formatCard(), makeGci('gczelda', 1, 0x10)).card;
        const same = makeGci('gczelda', 1, 0x20);
        same[6] = 0x00; /* padding */
        same[7] = 0x02; /* banner format */
        same[8 + 'gczelda'.length + 1] = 0x41; /* past the name's NUL */
        const replaced = putGciOnCard(card, same);
        expect(replaced.replaced).toBe(true);
        expect(listCardFiles(replaced.card)).toEqual([{ name: 'GZLE01 gczelda', blocks: 1 }]);
        const otherMaker = putGciOnCard(card, makeGci('gczelda', 1, 0x30, 'GZLE02'));
        expect(otherMaker.replaced).toBe(false);
        const otherGame = putGciOnCard(card, makeGci('gczelda', 1, 0x30, 'GZLJ01'));
        expect(otherGame.replaced).toBe(false);
    });

    it('matches a name that fills all 32 bytes, with no NUL', () => {
        const name = 'abcdefghijklmnopqrstuvwxyz012345';
        const card = putGciOnCard(formatCard(), makeGci(name, 1, 0x10)).card;
        expect(putGciOnCard(card, makeGci(name, 1, 0x20)).replaced).toBe(true);
        const near = putGciOnCard(card, makeGci(`${name.slice(0, 31)}6`, 1, 0x20));
        expect(near.replaced).toBe(false);
    });

    it('uses the block map copy with the newer code, 0x7fff newer than 0x8000', () => {
        const card = putGciOnCard(formatCard(), makeGci('gczelda', 1, 0)).card; /* block 5 */
        const view = new DataView(card.buffer);
        const seal = (at: number) => {
            const [s, i] = cardChecksums(card.subarray(at + 4, at + CARD_BLOCK));
            view.setUint16(at, s);
            view.setUint16(at + 2, i);
        };
        /* copy 1 holds the file at 0x7fff; copy 2 is a blank map at 0x8000 (-32768): mounting
         * copy 2 would find the file's block free and refuse to replace it */
        for (const copy of [3, 4]) {
            const at = copy * CARD_BLOCK;
            if (copy === 4) {
                card.fill(0, at, at + CARD_BLOCK);
                view.setUint16(at + 6, 59);
                view.setUint16(at + 8, 4);
            }
            view.setUint16(at + 4, copy === 3 ? 0x7fff : 0x8000);
            seal(at);
        }
        expect(putGciOnCard(card, makeGci('gczelda', 1, 0x20)).replaced).toBe(true);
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
