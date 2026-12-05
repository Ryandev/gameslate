import { describe, expect, it } from 'vitest';
import { codeRefsOf, dataSymbolsOf, indexRefs, refsTouching, symbolFor } from './code-refs.js';

/* hand-written `objdump -d --no-show-raw-insn` lines in IDO's patterns, not any game's code */
const DISASSEMBLY = [
    '80001000 <func_80001000>:',
    '80001000:\tlui\tat,0x8010',
    '80001004:\tlw\tt6,-30256(at)', // 0x800F89D0
    '80001008:\taddiu\tt6,t6,1',
    '8000100c:\tsw\tt6,-30256(at)',
    '80001010:\tlui\tv0,0x800f',
    '80001014:\taddiu\tv0,v0,32416', // 0x800F7EA0, a struct's base
    '80001018:\tlbu\tt7,3932(v0)', // +0xF5C
    '8000101c:\tjal\t80002000 <func_80002000>',
    '80001020:\tlbu\tt8,3933(v0)', // v0 is a return value now: unknown
    '80001024:\tlui\ts0,0x8010',
    '80001028:\taddu\ts1,s0,t9',
    '8000102c:\tlw\ta0,-30252(s1)', // an array at 0x800F89D4, indexed by t9
    '80001030:\tjal\t80002000 <func_80002000>',
    '80001034:\tlh\ta1,-30256(s0)', // s0 survives the call
    '80001038:\tlui\tt0,0x8010',
    '8000103c:\tlw\tt0,0(t0)', // a load overwrites t0
    '80001040:\tsw\tzero,4(t0)',
    '',
    '80001044 <.L80001044>:',
    '80001044:\tlw\tt1,-30256(at)', // a branch target: at isn't known here
    '80001048:\tjr\tra',
].join('\n');

describe('codeRefsOf', () => {
    const refs = codeRefsOf(DISASSEMBLY);
    const summary = refs.map(r => [r.op, r.address.toString(16), r.function, r.indexed]);

    it('follows lui/addiu halves into loads, stores and struct fields', () => {
        expect(summary).toEqual([
            ['lw', '800f89d0', 'func_80001000', false],
            ['sw', '800f89d0', 'func_80001000', false],
            ['addiu', '800f7ea0', 'func_80001000', false],
            ['lbu', '800f8dfc', 'func_80001000', false],
            ['lw', '800f89d4', 'func_80001000', true],
            ['lh', '800f89d0', 'func_80001000', false],
            ['lw', '80100000', 'func_80001000', false],
        ]);
    });

    it('records where each access is and how wide', () => {
        expect(refs[0]).toEqual({
            function: 'func_80001000',
            at: 0x80001004,
            op: 'lw',
            address: 0x800f89d0,
            width: 4,
            indexed: false,
        });
        expect(refs.find(r => r.op === 'lbu')?.width).toBe(1);
    });

    it('finds the references touching a value, by any overlapping access', () => {
        const index = indexRefs(refs);
        expect(refsTouching(index, 0x800f89d0, 4).map(r => r.op)).toEqual(['lw', 'sw', 'lh']);
        /* the low byte of the word: the lw and sw cover it, the lh (bytes 0-1) doesn't */
        expect(refsTouching(index, 0x800f89d3, 1).map(r => r.op)).toEqual(['lw', 'sw']);
        expect(refsTouching(index, 0x800f7ea0, 1).map(r => r.op)).toEqual(['addiu']);
        expect(refsTouching(index, 0x800f7ea1, 1)).toEqual([]);
    });
});

describe('data symbols', () => {
    const table = [
        '800f7ea0 g     O .bss\t00001000 D_800F7EA0',
        '800f89d0 l       .bss\t00000000 D_800F89D0',
        '80001000 g     F .text\t00000048 func_80001000',
        '00000000 l    d  .bss\t00000000 .bss',
    ].join('\n');
    const symbols = dataSymbolsOf(table);

    it('reads objects and sizeless labels, not functions or sections', () => {
        expect(symbols.map(s => s.name)).toEqual(['D_800F7EA0', 'D_800F89D0']);
    });

    it('names an address by the symbol holding it', () => {
        /* inside D_800F7EA0's 0x1000 bytes, though the sizeless D_800F89D0 is nearer */
        expect(symbolFor(symbols, 0x800f8dfc)).toBe('D_800F7EA0+0xF5C');
        expect(symbolFor(symbols, 0x800f7ea0)).toBe('D_800F7EA0');
        expect(symbolFor(symbols, 0x800f89d4)).toBe('D_800F7EA0+0xB34');
        expect(symbolFor(symbols, 0x800f8ea0)).toBe('D_800F89D0+0x4D0');
        expect(symbolFor(symbols, 0x80000000)).toBeUndefined();
    });
});
