import { describe, expect, it } from 'vitest';
import {
    Bytes,
    getMonoField,
    getMonoStatic,
    MONO_LIMITS,
    monoAnswerJson,
    MonoAnswerSchema,
    MonoQuerySchema,
    readMonoString,
    type MonoFound,
} from './index.js';

const objects = { stringLength: 16, stringChars: 20, arrayLength: 24, arrayItems: 32 };
const found: MonoFound = {
    kind: 'found',
    classes: { hero: { fields: { health: 40 }, statics: { current: 0x7fff_1234_5678_9abcn } } },
    objects,
};

describe('MonoQuerySchema', () => {
    const hero = { assembly: 'Game', name: 'Hero' };
    it("takes C#'s names and the compiler's", () => {
        const query = {
            a: {
                assembly: 'Assembly-CSharp',
                namespace: 'System.Collections.Generic',
                name: 'List`1',
                fields: ['_items', '<Logic>k__BackingField'],
                statics: ['<>f__am$cache0'],
            },
        };
        expect(MonoQuerySchema.parse(query)).toEqual(query);
    });

    it('MONO-17: takes a nested class by its path', () => {
        const query = { a: { ...hero, name: 'Hero/<Walk>c__Iterator0/Step' } };
        expect(MonoQuerySchema.parse(query)).toEqual(query);
    });

    it.each<[string, unknown]>([
        ['no class', {}],
        ['a name with a line break', { a: { ...hero, name: 'Hero\nfake log line' } }],
        ['a name with a space', { a: { ...hero, fields: ['a sentence'] } }],
        ['a path as an assembly', { a: { ...hero, assembly: '../Game' } }],
        ['a path with nothing before it', { a: { ...hero, name: '/Hero' } }],
        ['a path with nothing after it', { a: { ...hero, name: 'Hero/' } }],
        ['a path with a gap', { a: { ...hero, name: 'Hero//Step' } }],
        ['a path as a namespace', { a: { ...hero, namespace: 'Play/Hero' } }],
        ['a path as a field', { a: { ...hero, fields: ['Hero/health'] } }],
        ['a path too long', { a: { ...hero, name: 'a/'.repeat(64) + 'a' } }],
        ['an empty name', { a: { ...hero, name: '' } }],
        ['a name too long', { a: { ...hero, name: 'a'.repeat(MONO_LIMITS.nameChars + 1) } }],
        ['too many fields', { a: { ...hero, fields: Array(MONO_LIMITS.fields + 1).fill('x') } }],
        ['a key it has not', { a: { ...hero, file: 'x' } }],
        [
            'too many classes',
            Object.fromEntries(
                Array.from({ length: MONO_LIMITS.classes + 1 }, (_, i) => [`k${i}`, hero]),
            ),
        ],
    ])('refuses %s', (_, query) => {
        expect(MonoQuerySchema.safeParse(query).success).toBe(false);
    });
});

describe('a Mono answer', () => {
    it('crosses the boundary whole, addresses past 2^53 too', () => {
        expect(MonoAnswerSchema.parse(JSON.parse(monoAnswerJson(found)))).toEqual(found);
    });

    it('gives a field and a static, and throws for one the query left out', () => {
        expect(getMonoField(found, 'hero', 'health')).toBe(40);
        expect(getMonoStatic(found, 'hero', 'current')).toBe(0x7fff_1234_5678_9abcn);
        expect(() => getMonoField(found, 'hero', 'toString')).toThrow(/no field toString of hero/);
        expect(() => getMonoStatic(found, 'hero', 'health')).toThrow(/no static health of hero/);
        expect(() => getMonoField(found, 'foe', 'health')).toThrow(/no class foe/);
    });
});

describe('readMonoString', () => {
    const text = 'Añ\u{1f5fa}';
    const bytes = new Uint8Array(0x40);
    const view = new DataView(bytes.buffer);
    view.setInt32(16, text.length, true);
    for (let i = 0; i < text.length; i++) view.setUint16(20 + i * 2, text.charCodeAt(i), true);
    const memory = {
        read: (at: bigint, n: number) =>
            Number(at) + n <= bytes.length
                ? new Bytes(bytes.subarray(Number(at), Number(at) + n))
                : null,
    };

    it('reads UTF-16, and none past the length allowed', () => {
        expect(readMonoString(memory, 0n, objects, 4)).toBe(text);
        expect(readMonoString(memory, 0n, objects, 3)).toBeNull();
    });

    it('is null for an address or characters that cannot be read, and for a negative length', () => {
        expect(readMonoString(memory, 0x100n, objects, 4)).toBeNull();
        view.setInt32(16, 30, true);
        expect(readMonoString(memory, 0n, objects, 40)).toBeNull();
        view.setInt32(16, -1, true);
        expect(readMonoString(memory, 0n, objects, 40)).toBeNull();
        view.setInt32(16, 0, true);
        expect(readMonoString(memory, 0n, objects, 40)).toBe('');
    });
});
