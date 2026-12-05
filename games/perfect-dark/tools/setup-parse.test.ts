import { describe, expect, it } from 'vitest';
import { PyPairSet } from './py-set.js';
import { pySplitLines } from '../../shared/tools/py-text.js';
import {
    collectFlagTargets,
    mapTagsToPads,
    parseHexDefines,
    parseObjectiveBodies,
    parseObjectiveHeaders,
    parseStageFlags,
} from './setup-parse.js';

const SETUP = `#define OBJ_DISK 0x0a
#define CHR_BOSS 0x10
#define STAGEFLAG_DISK_TAKEN 0x00000100
#define STAGEFLAG_1 0x2
#define STAGEFLAG_DISK_TAKEN 0x00000400

tag(OBJ_DISK, 1),
weapon(0x0100, MODEL_DISK, PAD_X_0001, OBJFLAG_NONE),
chr(0x0000, CHR_BOSS, PAD_X_0002, BODY_DD_GUARD, HEAD_RANDOM),
beginobjective(0, L_EAR_045, (DIFFBIT_A | DIFFBIT_SA))
    complete_flags(STAGEFLAG_DISK_TAKEN)
endobjective
beginobjective(1, L_EAR_046, (DIFFBIT_PD))
    collect_obj(OBJ_DISK)
endobjective
ai_disk:
    if_chr_dead(CHR_BOSS, /*goto*/ 0x06)
    set_stage_flag(STAGEFLAG_DISK_TAKEN)
    goto_pad(PAD_X_0002) room(ROOM_X_0003)
endlist
`;

const pads = new Set(['PAD_X_0001', 'PAD_X_0002']);
const defs = { objs: parseHexDefines(SETUP, 'OBJ'), chrs: parseHexDefines(SETUP, 'CHR') };

describe('setup*.c parsing', () => {
    it('reads defines; a redefined stage flag keeps its first position, and numeric names keep file order', () => {
        expect(defs.objs).toEqual(new Map([['OBJ_DISK', 0x0a]]));
        expect([...parseStageFlags(SETUP)]).toEqual([
            ['disk_taken', 0x400],
            ['1', 2],
        ]);
    });

    it('maps tagged props and characters to the pad on the following lines', () => {
        const placed = mapTagsToPads(pySplitLines(SETUP), defs, pads);
        expect(placed).toEqual(
            new Map([
                ['obj:10', 'PAD_X_0001'],
                ['chr:16', 'PAD_X_0002'],
            ]),
        );
    });

    it('collects what an AI list setting a stage flag refers to (the list runs back to the previous endlist)', () => {
        const targets = collectFlagTargets(SETUP, defs, pads, new Set(['ROOM_X_0003']));
        expect(targets.get('STAGEFLAG_DISK_TAKEN')).toEqual({
            objs: ['OBJ_DISK'],
            chrs: ['CHR_BOSS'],
            pads: ['PAD_X_0001', 'PAD_X_0002'],
            rooms: ['ROOM_X_0003'],
        });
    });

    it('reads objective headers and bodies (the body starts at the first closing paren, as in Python)', () => {
        expect(parseObjectiveHeaders(SETUP)).toEqual([
            { index: '0', langId: 'L_EAR_045', bank: 'EAR', diffBits: '(DIFFBIT_A | DIFFBIT_SA)' },
            { index: '1', langId: 'L_EAR_046', bank: 'EAR', diffBits: '(DIFFBIT_PD)' },
        ]);
        expect(parseObjectiveBodies(SETUP).map(o => o.body)).toEqual([
            ')\n    complete_flags(STAGEFLAG_DISK_TAKEN)\n',
            ')\n    collect_obj(OBJ_DISK)\n',
        ]);
    });
});

describe('Python semantics', () => {
    it('splits lines like str.splitlines()', () => {
        expect(pySplitLines('a\r\nb\rc\n')).toEqual(['a', 'b', 'c']);
        expect(pySplitLines('')).toEqual([]);
    });

    it('iterates a set of int pairs in CPython 3.12 order', () => {
        /* list(s) printed by CPython 3.12 after s.add() of these pairs in this order. */
        const s = new PyPairSet();
        for (const [a, b] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [-1, -1],
            [5, 3],
            [2, 2],
            [-3, 4],
        ] as const)
            s.add(a, b);
        expect([...s]).toEqual(PYTHON_ORDER);
    });
});

const PYTHON_ORDER: Array<readonly [number, number]> = [
    [0, 1],
    [-3, 4],
    [-1, -1],
    [0, 0],
    [5, 3],
    [2, 2],
    [1, 0],
];
