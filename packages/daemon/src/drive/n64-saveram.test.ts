import { describe, expect, it } from 'vitest';
import { SAVERAM_BYTES, saveOrder, saveToSaveRam } from './n64-saveram.js';

/* where BizHawk 2.9.1's pif.c save_saveram puts each part */
const PAKS_AT = 0x800;
const FLASH_AT = 0x20800;
const SRAM_AT = 0x40800;

/* hand-made bytes: 0, 1, 2 … so a word swap shows */
const counting = (length: number) => Buffer.from(Array.from({ length }, (_, i) => i & 0xff));
const convert = (name: string, bytes: Buffer, order?: 'cart' | 'swapped') =>
    saveToSaveRam({ name, bytes }, order).saveRam;

describe('N64 saves as BizHawk save RAM', () => {
    it('is the size BizHawk 2.9.1 gives its N64 core (kSaveramSize)', () => {
        expect(SAVERAM_BYTES).toBe(0x800 + 4 * 0x8000 + 0x20000 + 0x8000);
    });

    it.each([0x200, 0x800])('puts a %i-byte .eep at the start, as it is', size => {
        const ram = convert('game.eep', counting(size));
        expect(ram.length).toBe(SAVERAM_BYTES);
        expect(ram.subarray(0, size).equals(counting(size))).toBe(true);
        expect(ram.subarray(size, PAKS_AT).every(b => b === 0)).toBe(true);
    });

    it("puts a 32 KiB .mpk in player 1's pak, as it is", () => {
        const { saveRam, kind } = saveToSaveRam(
            { name: 'g.mpk', bytes: counting(0x8000) },
            undefined,
        );
        expect(kind).toBe('pak');
        expect(saveRam.subarray(PAKS_AT, PAKS_AT + 0x8000).equals(counting(0x8000))).toBe(true);
        expect(saveRam.subarray(PAKS_AT + 0x8000, FLASH_AT).every(b => b === 0)).toBe(true);
    });

    it("puts Mupen64Plus's 128 KiB .mpk in the four paks", () => {
        const { saveRam, kind } = saveToSaveRam(
            { name: 'g.MPK', bytes: counting(0x20000) },
            undefined,
        );
        expect(kind).toBe('paks');
        expect(saveRam.subarray(PAKS_AT, FLASH_AT).equals(counting(0x20000))).toBe(true);
    });

    it('reverses each word of a cart-order .sra, and copies a swapped one, into SRAM', () => {
        const cart = convert(
            'g.sra',
            Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, ...Buffer.alloc(0x8000 - 8)]),
            'cart',
        );
        expect([...cart.subarray(SRAM_AT, SRAM_AT + 8)]).toEqual([4, 3, 2, 1, 8, 7, 6, 5]);
        const swapped = convert('g.sra', counting(0x8000), 'swapped');
        expect(swapped.subarray(SRAM_AT).equals(counting(0x8000))).toBe(true);
    });

    it('reverses each word of a cart-order .fla into FlashRAM, and leaves SRAM blank', () => {
        const ram = convert('g.fla', counting(0x20000), 'cart');
        expect([...ram.subarray(FLASH_AT, FLASH_AT + 4)]).toEqual([3, 2, 1, 0]);
        expect(ram.subarray(FLASH_AT, SRAM_AT).equals(counting(0x20000).swap32())).toBe(true);
        expect(ram.subarray(SRAM_AT).every(b => b === 0)).toBe(true);
    });

    it('leaves the FlashRAM erased (0xff) when the save is another kind, as a power-on does', () => {
        const ram = convert('g.eep', counting(0x200));
        expect(ram.subarray(FLASH_AT, SRAM_AT).every(b => b === 0xff)).toBe(true);
        expect(ram.subarray(SRAM_AT).every(b => b === 0)).toBe(true);
    });

    it("takes BizHawk's own .SaveRAM as it is", () => {
        const ram = counting(SAVERAM_BYTES);
        const { saveRam, kind } = saveToSaveRam(
            { name: 'Game.attract.SaveRAM', bytes: ram },
            undefined,
        );
        expect(kind).toBe('saveram');
        expect(saveRam.equals(ram)).toBe(true);
    });

    it('does not change the file it was given', () => {
        const bytes = counting(0x8000);
        convert('g.sra', bytes, 'cart');
        expect(bytes.equals(counting(0x8000))).toBe(true);
    });

    it.each<[string, number, RegExp]>([
        ['g.sav', 0x8000, /a save is \.eep, \.mpk, \.sra, \.fla, \.saveram/],
        ['g', 0x8000, /a save is/],
        ['g.eep', 0x400, /is 1024 bytes; a \.eep is 512 or 2048/],
        ['g.mpk', 0x8001, /a \.mpk is 32768 or 131072/],
        ['g.sra', 0x20000, /a \.sra is 32768/],
        ['g.fla', 0x8000, /a \.fla is 131072/],
        ['g.SaveRAM', 0x8000, /a \.saveram is 296960/],
    ])('refuses %s of %i bytes', (name, size, error) => {
        expect(() => saveToSaveRam({ name, bytes: Buffer.alloc(size) }, 'swapped')).toThrow(error);
    });

    it.each(['g.sra', 'g.fla'])("refuses %s without a byte order: the file can't tell", name => {
        const bytes = Buffer.alloc(name.endsWith('.sra') ? 0x8000 : 0x20000);
        expect(() => saveToSaveRam({ name, bytes }, undefined)).toThrow(/--save-order cart/);
    });

    it.each<[string, number]>([
        ['g.eep', 0x200],
        ['g.mpk', 0x8000],
        ['g.SaveRAM', SAVERAM_BYTES],
    ])('refuses a byte order for %s, which has one', (name, size) => {
        expect(() => saveToSaveRam({ name, bytes: Buffer.alloc(size) }, 'cart')).toThrow(
            /--save-order is for a \.sra or \.fla/,
        );
    });

    it.each([
        [undefined, undefined],
        ['cart', 'cart'],
        ['swapped', 'swapped'],
    ])('reads --save-order %j', (flag, order) => {
        expect(saveOrder(flag)).toBe(order);
    });

    it.each(['big', 'Cart', ''])('refuses --save-order %j', flag => {
        expect(() => saveOrder(flag)).toThrow(/cart or swapped/);
    });
});
