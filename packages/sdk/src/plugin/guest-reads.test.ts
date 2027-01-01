import { describe, expect, it } from 'vitest';
import { MonoAnswerSchema } from '../mono-schema.js';
import { SandboxInputFilesSchema, SandboxMemoryInfoSchema } from '../sandbox-protocol-schema.js';
import { readMonoAnswer } from './mono-answer-read.js';
import { readSandboxInputFiles, readSandboxMemoryInfo } from './sandbox-answers-read.js';

/* TEMPLATE-31: the guest reads the core's three answers without zod. Every row goes through the
 * schema and through the guest's reader, which must agree: refused by one is refused by the other,
 * and what both accept comes out the same. */
function agree(
    schema: { safeParse(value: unknown): { success: boolean; data?: unknown } },
    read: (value: unknown) => unknown,
    row: unknown,
) {
    const parsed = schema.safeParse(row);
    if (!parsed.success) {
        expect(() => read(row)).toThrow();
        return;
    }
    expect(read(row)).toEqual(parsed.data);
}

const offsets = {
    cachedPointer: 0,
    gameObject: 8,
    components: 16,
    firstComponent: 24,
    tree: 32,
    index: 40,
    places: 48,
    parents: 56,
    transforms: 64,
    place: { bytes: 48, rotation: 12, scale: 28 },
};
const objects = { stringLength: 16, stringChars: 20, arrayLength: 24, arrayItems: 32 };
const found = {
    kind: 'found',
    classes: { player: { fields: { hp: 24, mp: 28 }, statics: { instance: '140737488355328' } } },
    objects,
};

const monoRows: Array<[string, unknown]> = [
    ['a found answer', found],
    ['a found answer with no classes', { ...found, classes: {} }],
    ['a found answer with an unknown key, which is dropped', { ...found, extra: 1 }],
    ['a found answer with a known native', { ...found, native: { kind: 'known', offsets } }],
    [
        'a native that says what can be seen',
        {
            ...found,
            native: {
                kind: 'known',
                offsets: {
                    ...offsets,
                    seen: {
                        active: 1,
                        enabled: 2,
                        renderers: [3, 4],
                        sprite: { kind: 5, alpha: 6 },
                    },
                },
            },
        },
    ],
    ['a refused native', { ...found, native: { kind: 'refused', reason: 'not this Unity' } }],
    ['a native of an unknown kind', { ...found, native: { kind: 'guessed' } }],
    [
        'a native with an offset gone',
        { ...found, native: { kind: 'known', offsets: { ...offsets, tree: undefined } } },
    ],
    [
        'a native with a negative offset',
        { ...found, native: { kind: 'known', offsets: { ...offsets, tree: -1 } } },
    ],
    ['a null native', { ...found, native: null }],
    [
        'a seen with no sprite',
        {
            ...found,
            native: {
                kind: 'known',
                offsets: { ...offsets, seen: { active: 1, enabled: 2, renderers: [] } },
            },
        },
    ],
    [
        'a seen with a renderer that is no offset',
        {
            ...found,
            native: {
                kind: 'known',
                offsets: {
                    ...offsets,
                    seen: {
                        active: 1,
                        enabled: 2,
                        renderers: [1.5],
                        sprite: { kind: 5, alpha: 6 },
                    },
                },
            },
        },
    ],
    ['a waiting answer', { kind: 'waiting', for: ['player'] }],
    ['a waiting answer naming none', { kind: 'waiting', for: [] }],
    ['a waiting answer naming a number', { kind: 'waiting', for: [1] }],
    ['a waiting answer with no list', { kind: 'waiting' }],
    ['a refused answer', { kind: 'refused', reason: 'no such class' }],
    ['a refused answer with no reason', { kind: 'refused' }],
    ['an answer of an unknown kind', { kind: 'maybe' }],
    ['an answer with no kind', {}],
    ['null', null],
    ['text', 'found'],
    ['a list', []],
    [
        'a static that is no decimal',
        { ...found, classes: { p: { fields: {}, statics: { a: '0x10' } } } },
    ],
    ['a static that is a number', { ...found, classes: { p: { fields: {}, statics: { a: 16 } } } }],
    ['a static that is empty', { ...found, classes: { p: { fields: {}, statics: { a: '' } } } }],
    ['a field at a fraction', { ...found, classes: { p: { fields: { a: 1.5 }, statics: {} } } }],
    [
        'a field at a negative offset',
        { ...found, classes: { p: { fields: { a: -4 }, statics: {} } } },
    ],
    ['a field at a string', { ...found, classes: { p: { fields: { a: '4' }, statics: {} } } }],
    ['a class with no statics', { ...found, classes: { p: { fields: {} } } }],
    ['a class that is a list', { ...found, classes: { p: [] } }],
    ['classes that are a list', { ...found, classes: [] }],
    ['objects with one offset gone', { ...found, objects: { ...objects, arrayItems: undefined } }],
    ['a found answer with no objects', { kind: 'found', classes: {} }],
];

const memoryRows: Array<[string, unknown]> = [
    ['a build', { buildId: 'abc', commandLine: ['game', '-w'], moduleBase: '4194304' }],
    ['no build yet', { buildId: null, commandLine: [], moduleBase: '0' }],
    ['a build that is a number', { buildId: 3, commandLine: [], moduleBase: '0' }],
    ['no build key', { commandLine: [], moduleBase: '0' }],
    ['an argument that is a number', { buildId: null, commandLine: [1], moduleBase: '0' }],
    ['no command line', { buildId: null, moduleBase: '0' }],
    ['a base in hex', { buildId: null, commandLine: [], moduleBase: '0x400000' }],
    ['a base that is a number', { buildId: null, commandLine: [], moduleBase: 4194304 }],
    ['an empty base', { buildId: null, commandLine: [], moduleBase: '' }],
    [
        'a base with a newline after its digits',
        { buildId: null, commandLine: [], moduleBase: '12\n' },
    ],
    [
        'an unknown key, which is dropped',
        { buildId: null, commandLine: [], moduleBase: '1', pid: 7 },
    ],
    ['null', null],
    ['a list', []],
];

const filesRows: Array<[string, unknown]> = [
    ['no files', []],
    [
        'two files',
        [
            { handle: 1, name: 'a.z64', size: 16 },
            { handle: 2, name: 'b', size: 0 },
        ],
    ],
    [
        'a file with an unknown key, which is dropped',
        [{ handle: 1, name: 'a', size: 1, path: 'x' }],
    ],
    ['a handle of 0', [{ handle: 0, name: 'a', size: 1 }]],
    ['a negative handle', [{ handle: -1, name: 'a', size: 1 }]],
    ['a fractional handle', [{ handle: 1.5, name: 'a', size: 1 }]],
    ['a handle that is text', [{ handle: '1', name: 'a', size: 1 }]],
    ['a negative size', [{ handle: 1, name: 'a', size: -1 }]],
    ['a fractional size', [{ handle: 1, name: 'a', size: 0.5 }]],
    ['a name that is a number', [{ handle: 1, name: 5, size: 1 }]],
    ['a file with no size', [{ handle: 1, name: 'a' }]],
    ['a file that is null', [null]],
    ['a file that is a list', [[]]],
    [
        'one file among good ones that is bad',
        [
            { handle: 1, name: 'a', size: 1 },
            { handle: 2, name: 'b' },
        ],
    ],
    ['an object, not a list', { handle: 1, name: 'a', size: 1 }],
    ['null', null],
];

describe('the guest reads what the core answers as the schemas do (TEMPLATE-31)', () => {
    it.each(monoRows)('a Mono answer: %s', (_name, row) => {
        expect(() => agree(MonoAnswerSchema, readMonoAnswer, row)).not.toThrow();
    });

    it.each(memoryRows)('the memory info: %s', (_name, row) => {
        expect(() => agree(SandboxMemoryInfoSchema, readSandboxMemoryInfo, row)).not.toThrow();
    });

    it.each(filesRows)('the input files: %s', (_name, row) => {
        expect(() => agree(SandboxInputFilesSchema, readSandboxInputFiles, row)).not.toThrow();
    });

    it('sees a static field as a bigint, as the schema does', () => {
        const read = readMonoAnswer(found);
        expect(read.kind === 'found' && read.classes.player?.statics.instance).toBe(
            140737488355328n,
        );
    });

    it('drops a __proto__ key of a record, as the schema does', () => {
        const row: unknown = JSON.parse(
            '{"kind":"found","classes":{"__proto__":{"fields":{},"statics":{}},"p":{"fields":{},"statics":{}}},"objects":{"stringLength":1,"stringChars":1,"arrayLength":1,"arrayItems":1}}',
        );
        expect(() => agree(MonoAnswerSchema, readMonoAnswer, row)).not.toThrow();
        const read = readMonoAnswer(row);
        expect(read.kind === 'found' && Object.keys(read.classes)).toEqual(['p']);
    });
});
