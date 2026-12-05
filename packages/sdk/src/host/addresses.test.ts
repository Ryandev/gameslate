import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    addressModule,
    AddressSpecSchema,
    buildAddressTable,
    liftType,
    parseProbeAssembly,
    parseSectionBases,
    parseSymbolFile,
    probeEntries,
    probeSource,
    splitMember,
    triageNames,
} from './addresses.js';

/* Lines as the decomps write them (mk64's ld map, sf64's splat symbol_addrs). */
const LD_MAP = [
    ' .data          0x00000000800dc4f0     0x1a20 build/us/src/main.o',
    '                0x00000000800dc50c                gGamestate',
    '                0x800dc604                gIsMirrorMode',
    '                0x00000000002e0bd0                __romPos = ...',
].join('\n');
const SPLAT = 'gGameState = 0x80177834;\ngTeamShields = 0x801778B0; //size:0x18\n';

const ASM = [
    '\t.globl\tprobe_0',
    'probe_0:',
    '\t.4byte\t44                              # 0x2c',
    'probe_1:',
    '\t.4byte\t3544',
    'probe_2:',
    '\t.word\t-1',
].join('\n');

describe('addresses from a decomp', () => {
    it('reads symbols from ld maps and splat files, ignoring other lines', () => {
        expect([...parseSymbolFile(LD_MAP)]).toEqual([
            ['gGamestate', 0x800dc50c],
            ['gIsMirrorMode', 0x800dc604],
        ]);
        expect(parseSymbolFile(SPLAT).get('gTeamShields')).toBe(0x801778b0);
    });

    it.each([
        ['Player.rotation', 'Player', 'rotation'],
        ['struct CourseTable.vertexStart', 'struct CourseTable', 'vertexStart'],
        ['SaveData.main.saveInfo.grandPrixPoints', 'SaveData', 'main.saveInfo.grandPrixPoints'],
    ])('splits %s', (spec, type, member) => {
        expect(splitMember(spec)).toEqual({ type, member });
    });

    it('writes one probe per value and reads them back from the assembly', () => {
        const entries = probeEntries({
            offsets: ['Player.rotation'],
            sizes: ['Player'],
            constants: { NONE: '-1' },
        });
        expect(probeSource(['common_structs.h', '<ultra64.h>'], entries)).toContain(
            '#include "common_structs.h"\n#include <ultra64.h>\nconst long probe_0 = (long)(__builtin_offsetof(Player, rotation));',
        );
        expect(parseProbeAssembly(ASM, 3)).toEqual([44, 3544, -1]);
        expect(() => parseProbeAssembly(ASM, 4)).toThrow(/probe_3/);
        /* how clang writes a negative long: its 32 bits, unsigned (Paper Mario's STORY_CH0 end) */
        expect(parseProbeAssembly('probe_0:\n\t.4byte\t4294967193\n', 1)).toEqual([-103]);
    });

    const spec = AddressSpecSchema.parse({
        decomp: '/decomp',
        symbolFiles: ['sym.txt'],
        subtract: '0xA190',
        clang: { args: [] },
        symbols: ['gGameState', 'gTeamShields'],
        offsets: ['Player.rotation'],
        sizes: ['Player'],
        constants: { NONE: '-1' },
    });

    it('takes a revision delta off every symbol and fills the table', () => {
        const table = buildAddressTable(spec, { read: () => SPLAT, compile: () => ASM });
        expect(table).toEqual({
            symbols: { gGameState: 0x8016d6a4, gTeamShields: 0x8016d720 },
            offsets: { 'Player.rotation': 0x2c },
            sizes: { Player: 0xdd8 },
            constants: { NONE: -1 },
        });
        expect(addressModule(table, 'from sf64')).toContain(
            "    'Player.rotation': 0x2c,".replace(/'/g, '"'),
        );
    });

    /* Dr. Mario 64: C17's 1-byte bool against the game's C89 enum bool put every later field 6
     * bytes early, with nothing else wrong (2026-11-30) */
    it('fails when a size disagrees with what the decomp states', () => {
        const sized = { ...spec, expectSizes: { Player: 0xdd8 } };
        expect(
            buildAddressTable(sized, { read: () => SPLAT, compile: () => ASM }).sizes.Player,
        ).toBe(0xdd8);
        expect(() =>
            buildAddressTable(
                { ...spec, expectSizes: { Player: 0xddc } },
                { read: () => SPLAT, compile: () => ASM },
            ),
        ).toThrow(/sizeof\(Player\): 0xdd8, expected 0xddc/);
    });

    /* Banjo-Kazooie: IDO keeps `static f32 sPlayerPosition[3]` out of the map and the object's
     * symbols; playerPosition_get's `lui/addiu a1, .bss` shows it at the object's .bss + 0 */
    it("places a file-static at its object's section base plus the accessor's offset", () => {
        const map = [
            ' .bss           0x8037c5a0       0x30 build/us.v10/src/core2/playerposition.c.o',
            ' .bss           0x803835d0       0x20 build/us.v10/src/core2/gsworld.c.o',
            '                0x803835d0                sGsWorldData',
        ].join('\n');
        expect(
            parseSectionBases(map).get('build/us.v10/src/core2/playerposition.c.o(.bss)'),
        ).toEqual([{ base: 0x8037c5a0, size: 0x30 }]);
        /* a 64-bit ld map's 16-digit addresses keep their low 32 bits */
        expect(parseSectionBases(LD_MAP).get('build/us/src/main.o(.data)')).toEqual([
            { base: 0x800dc4f0, size: 0x1a20 },
        ]);
        const statics = AddressSpecSchema.parse({
            decomp: '.',
            symbolFiles: ['banjo.map'],
            clang: { args: [] },
            symbols: ['sGsWorldData'],
            statics: {
                sPlayerPosition: {
                    object: 'build/us.v10/src/core2/playerposition.c.o',
                    offset: '0x0',
                    evidence: 'playerPosition_get',
                },
                sPlayerPositionOffset: {
                    object: 'build/us.v10/src/core2/playerposition.c.o',
                    offset: '0x20',
                    evidence: 'playerPosition_init',
                },
            },
        });
        expect(buildAddressTable(statics, { read: () => map, compile: () => '' }).symbols).toEqual({
            sGsWorldData: 0x803835d0,
            sPlayerPosition: 0x8037c5a0,
            sPlayerPositionOffset: 0x8037c5c0,
        });
        const lost = {
            ...statics,
            statics: {
                sNope: {
                    object: 'build/nope.c.o',
                    section: '.bss' as const,
                    offset: 0,
                    evidence: 'x',
                },
            },
        };
        expect(() => buildAddressTable(lost, { read: () => map, compile: () => '' })).toThrow(
            /static sNope: no .bss for build\/nope.c.o/,
        );
        const both = {
            ...statics,
            statics: {
                sGsWorldData: {
                    object: 'build/us.v10/src/core2/gsworld.c.o',
                    section: '.bss' as const,
                    offset: 0,
                    evidence: 'x',
                },
            },
        };
        expect(() => buildAddressTable(both, { read: () => map, compile: () => '' })).toThrow(
            /sGsWorldData is also a mapped symbol/,
        );
    });

    it('takes a .data static, applies subtract, and refuses an offset past the section or a section placed twice', () => {
        const map = [
            ' .bss           0x8037c5a0       0x30 build/x/playerposition.c.o',
            ' .data          0x80370000       0x10 build/x/table.c.o',
            ' .bss           0x80390000       0x10 build/x/twice.c.o',
            ' .bss           0x80391000       0x10 build/x/twice.c.o',
            ' .bss           0x00000000        0x0 build/x/playerposition.c.o',
        ].join('\n');
        const one = (object: string, offset: number, section: '.bss' | '.data' = '.bss') =>
            AddressSpecSchema.parse({
                decomp: '.',
                symbolFiles: ['banjo.map'],
                clang: { args: [] },
                statics: {
                    sX: { object, section, offset: `0x${offset.toString(16)}`, evidence: 'x' },
                },
            });
        const fx = { read: () => map, compile: () => '' };
        expect(buildAddressTable(one('build/x/table.c.o', 8, '.data'), fx).symbols.sX).toBe(
            0x80370008,
        );
        expect(
            buildAddressTable({ ...one('build/x/playerposition.c.o', 0), subtract: 0x10 }, fx)
                .symbols.sX,
        ).toBe(0x8037c590);
        expect(() => buildAddressTable(one('build/x/playerposition.c.o', 0x30), fx)).toThrow(
            /static sX: offset 0x30 is past build\/x\/playerposition.c.o\(.bss\)'s 0x30 bytes/,
        );
        expect(buildAddressTable(one('build/x/playerposition.c.o', 0x2c), fx).symbols.sX).toBe(
            0x8037c5cc,
        );
        expect(() => buildAddressTable(one('build/x/twice.c.o', 0), fx)).toThrow(/placed 2 times/);
        expect(() => one('build/x/playerposition.c.o', -0x20)).toThrow();
    });

    it('fails loud on a symbol the maps lack', () => {
        expect(() =>
            buildAddressTable(
                { ...spec, symbols: ['gNope'] },
                { read: () => SPLAT, compile: () => ASM },
            ),
        ).toThrow(/gNope/);
    });
});

describe('triageNames', () => {
    it("separates the game's own names from placeholders and library code", () => {
        const symbols = new Map([
            ['gGameState', 1],
            ['func_80001234', 2],
            ['D_800DAB24', 3],
            ['osViSetMode', 4],
            ['__osException', 5],
            ['Player_Update', 6],
            ['jtbl_800E1000', 7],
        ]);
        expect(triageNames(symbols)).toEqual({
            placeholders: 3,
            library: 2,
            game: ['Player_Update', 'gGameState'],
        });
    });

    it('finds nothing to read in a decomp that names only its placeholders', () => {
        expect(
            triageNames(
                new Map([
                    ['func_80000400', 0],
                    ['D_80100000', 1],
                ]),
            ).game,
        ).toEqual([]);
    });
});

/* Donkey Kong 64's triangle structs are declared in the .c files that use them
 * (src/global/6AD90_collision.c), so no header the probe can include has them. */
const TRI_C = [
    '#include "types.h"',
    '/* not this one: typedef struct { u8 a; } Tri; */',
    'typedef struct Tri Tri;',
    '#if 0',
    'typedef struct { u8 a; } Dead;',
    '#endif',
    'static const char *s = "} Tri; {";',
    'typedef struct Tri {',
    '    /* 0x00 */ s16 x[3]; // }',
    '    union { u8 b; s16 h; } u;',
    '    /* 0x08 */ u8 surface;',
    '} Tri; // size = 0xA',
    "typedef enum { MODE_A = '{', MODE_B } Mode;",
    'enum SurfaceKind { SURFACE_SOLID, SURFACE_WATER };',
    'struct Cell { u8 n; } sCell;',
    'struct Cell *cellAt(int i) { return 0; }',
    'void f(void) { Tri t; }',
    'void g(void) { typedef struct { u8 a; } Local; }',
    'typedef struct { u8 a; } A, *APtr;',
    'typedef struct {',
    '    u8 a;',
    '#ifdef HAS_PAD',
    '    u8 pad;',
    '#endif',
    '} Padded;',
].join('\n');

describe('typedefs lifted from a .c file', () => {
    it('lifts the one typedef the file declares, past comments, literals and nested braces', () => {
        expect(liftType(TRI_C, 'src/tri.c', 'Tri')).toBe(
            TRI_C.slice(TRI_C.indexOf('typedef struct Tri {'), TRI_C.indexOf(' // size')),
        );
        expect(liftType(TRI_C, 'src/tri.c', 'Mode')).toBe(
            "typedef enum { MODE_A = '{', MODE_B } Mode;",
        );
        expect(liftType(TRI_C, 'src/tri.c', 'enum SurfaceKind')).toBe(
            'enum SurfaceKind { SURFACE_SOLID, SURFACE_WATER };',
        );
        expect(liftType(TRI_C, 'src/tri.c', 'struct Tri')).toBe(
            liftType(TRI_C, 'src/tri.c', 'Tri'),
        );
    });

    it('throws naming the file and the type when it is missing, doubled or unbalanced', () => {
        expect(() => liftType(TRI_C, 'src/tri.c', 'Quad')).toThrow(
            /src\/tri\.c declares no Quad to lift/,
        );
        /* a struct defined with a variable, or only named by a function, isn't a declaration */
        expect(() => liftType(TRI_C, 'src/tri.c', 'struct Cell')).toThrow(
            /declares no struct Cell/,
        );
        expect(() => liftType(`${TRI_C}\n${TRI_C}`, 'src/tri.c', 'Tri')).toThrow(
            /src\/tri\.c declares Tri 2 times/,
        );
        expect(() => liftType('typedef struct Cut { u8 a;', 'src/cut.c', 'struct Cut')).toThrow(
            /src\/cut\.c: struct Cut's braces never close/,
        );
        /* more than one declarator, or a pointer one, isn't lifted (nor is an attributed one,
         * which a packed struct needs) */
        expect(() => liftType(TRI_C, 'src/tri.c', 'A')).toThrow(/src\/tri\.c declares no A/);
    });

    /* the probe's macros aren't the file's, so a declaration the preprocessor shapes could lift
     * to another layout without a word */
    it('refuses a declaration inside an #if region or holding a directive', () => {
        expect(() => liftType(TRI_C, 'src/tri.c', 'Dead')).toThrow(
            /src\/tri\.c: Dead is declared inside an #if region/,
        );
        expect(() => liftType(TRI_C, 'src/tri.c', 'Padded')).toThrow(
            /src\/tri\.c: Padded's declaration holds a preprocessor line/,
        );
    });

    it('lifts only at file scope, and skips an open brace that is not the type', () => {
        expect(() => liftType(TRI_C, 'src/tri.c', 'Local')).toThrow(/declares no Local/);
        expect(
            liftType(`${TRI_C}\nvoid h(void) { typedef enum { M } Mode; }`, 'src/tri.c', 'Mode'),
        ).toBe("typedef enum { MODE_A = '{', MODE_B } Mode;");
        /* two #ifdef headers sharing one body leave a brace that never closes */
        const shared = [
            'typedef struct { u8 a; } Before;',
            '#ifdef A',
            'struct Cell *pick(int a) {',
            '#else',
            'struct Cell *pick(void) {',
            '#endif',
            '    return 0;',
            '}',
        ].join('\n');
        expect(liftType(shared, 'src/pick.c', 'Before')).toBe('typedef struct { u8 a; } Before;');
    });

    const base = { decomp: '.', symbolFiles: ['sym.txt'], clang: { args: [] } };

    it('refuses a source file outside the decomp, a non-.c file or a bad type name', () => {
        const parse = (file: string, types: string[]) =>
            AddressSpecSchema.safeParse({ ...base, sourceTypes: [{ file, types }] }).success;
        expect(parse('src/global/6AD90_collision.c', ['CollisionStaticTri'])).toBe(true);
        expect(parse('/home/user/dk64/src/a.c', ['T'])).toBe(false);
        expect(parse('src/../../a.c', ['T'])).toBe(false);
        expect(parse('include/a.h', ['T'])).toBe(false);
        expect(parse('src/a.c', [])).toBe(false);
        expect(parse('src/a.c', ['enum SurfaceKind'])).toBe(true);
        expect(parse('src/a.c', ['T.x'])).toBe(false);
        expect(parse('src/a.c', ['class T'])).toBe(false);
        expect(AddressSpecSchema.parse(base).sourceTypes).toEqual([]);
    });

    it('puts the lifted typedefs after the includes and before the probes', () => {
        const spec = AddressSpecSchema.parse({
            ...base,
            includes: ['types.h'],
            sourceTypes: [
                { file: 'src/mode.c', types: ['Mode'] },
                { file: 'src/tri.c', types: ['Tri', 'struct Tri'] },
            ],
            sizes: ['Tri'],
        });
        const sources: string[] = [];
        const read = (f: string) => (f.endsWith('.c') ? TRI_C : '');
        buildAddressTable(spec, {
            read,
            compile: src => {
                sources.push(src);
                return 'probe_0:\n\t.4byte\t10\n';
            },
        });
        const [src = ''] = sources;
        const at = (needle: string) => src.indexOf(needle);
        expect(at('#include "types.h"')).toBeGreaterThan(-1);
        expect(at('#include "types.h"')).toBeLessThan(at('} Mode;'));
        expect(at('} Mode;')).toBeLessThan(at('} Tri;'));
        expect(at('} Tri;')).toBeLessThan(at('probe_0'));
        /* `Tri` and `struct Tri` are one declaration */
        expect(src.split('} Tri;')).toHaveLength(2);
        expect(() =>
            buildAddressTable(
                { ...spec, sourceTypes: [{ file: 'src/tri.c', types: ['Quad'] }] },
                { read, compile: () => '' },
            ),
        ).toThrow(/src\/tri\.c declares no Quad to lift/);
    });

    /* the real thing: a tiny decomp on disk, compiled by clang for MIPS o32 as a spec would */
    const clangMissing = (() => {
        try {
            execFileSync('clang-18', ['--version'], { stdio: 'ignore' });
            return false;
        } catch (e) {
            if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return true;
            throw e;
        }
    })();
    it.skipIf(clangMissing)(
        `reports the offsets and size of a struct only a .c declares (${clangMissing ? 'skipped: no clang-18 on PATH' : 'clang-18'})`,
        () => {
            const decomp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-decomp-'));
            try {
                fs.mkdirSync(path.join(decomp, 'include'));
                fs.mkdirSync(path.join(decomp, 'src'));
                fs.writeFileSync(
                    path.join(decomp, 'include', 'types.h'),
                    'typedef signed short s16;\ntypedef unsigned char u8;\ntypedef float f32;\n',
                );
                fs.writeFileSync(
                    path.join(decomp, 'src', 'tri.c'),
                    [
                        TRI_C,
                        'typedef struct {',
                        '    /* 0x00 */ u8 kind;',
                        '    /* 0x04 */ f32 y;',
                        '    /* 0x08 */ Tri tri;',
                        '} TriIn; // size = 0x14',
                    ].join('\n'),
                );
                const spec = AddressSpecSchema.parse({
                    decomp,
                    symbolFiles: ['sym.txt'],
                    includes: ['types.h'],
                    sourceTypes: [
                        { file: 'src/tri.c', types: ['Tri', 'TriIn', 'enum SurfaceKind'] },
                    ],
                    clang: { args: ['--target=mips-unknown-linux-gnu', '-mabi=32', '-Iinclude'] },
                    offsets: ['Tri.surface', 'Tri.u.h', 'TriIn.y', 'TriIn.tri.surface'],
                    expectSizes: { Tri: '0xA', TriIn: '0x14' },
                    constants: { SURFACE_WATER: 'SURFACE_WATER' },
                });
                const table = buildAddressTable(spec, {
                    read: f =>
                        f === 'sym.txt' ? '' : fs.readFileSync(path.join(decomp, f), 'utf8'),
                    compile: source => {
                        const probe = path.join(decomp, 'probe.c');
                        fs.writeFileSync(probe, source);
                        return execFileSync(
                            'clang-18',
                            [...spec.clang.args, '-S', '-o', '-', probe],
                            { cwd: decomp, encoding: 'utf8' },
                        );
                    },
                });
                expect(table.offsets).toEqual({
                    'Tri.surface': 8,
                    'Tri.u.h': 6,
                    'TriIn.y': 4,
                    'TriIn.tri.surface': 0x10,
                });
                expect(table.sizes).toEqual({ Tri: 0xa, TriIn: 0x14 });
                expect(table.constants).toEqual({ SURFACE_WATER: 1 });
            } finally {
                fs.rmSync(decomp, { recursive: true, force: true });
            }
        },
    );
});
