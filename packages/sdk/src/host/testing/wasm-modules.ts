/*
 * WebAssembly modules for the core's tests, assembled from bytes here so the core needs no
 * toolchain (no wat2wasm, no compiler). Each fixture says in WAT what it is. Not published.
 */

export const I32 = 0x7f;
export const I64 = 0x7e;
const FUNCREF = 0x70;

const uleb = (value: number): number[] => {
    const out: number[] = [];
    let n = value;
    do {
        let byte = n & 0x7f;
        n = Math.floor(n / 128);
        if (n) byte |= 0x80;
        out.push(byte);
    } while (n);
    return out;
};

const sleb = (value: number): number[] => {
    const out: number[] = [];
    let n = value;
    for (;;) {
        /* arithmetic, not bit operators: those are 32-bit and i64 constants need more */
        const byte = ((n % 128) + 128) % 128;
        n = Math.floor(n / 128);
        const done = (n === 0 && (byte & 0x40) === 0) || (n === -1 && (byte & 0x40) !== 0);
        out.push(done ? byte : byte | 0x80);
        if (done) return out;
    }
};

const name = (s: string) => [...uleb(s.length), ...new TextEncoder().encode(s)];
const vec = (items: number[][]) => [...uleb(items.length), ...items.flat()];
const section = (id: number, body: number[]) => [id, ...uleb(body.length), ...body];
const funcType = (params: number[], results: number[]) => [
    0x60,
    ...vec(params.map(p => [p])),
    ...vec(results.map(r => [r])),
];
const limits = (min: number, max?: number) =>
    max === undefined ? [0x00, ...uleb(min)] : [0x01, ...uleb(min), ...uleb(max)];

/** The opcodes the fixtures use. */
export const op = {
    block: [0x02, 0x40],
    loop: [0x03, 0x40],
    end: [0x0b],
    br: (depth: number) => [0x0c, depth],
    brIf: (depth: number) => [0x0d, depth],
    call: (fn: number) => [0x10, ...uleb(fn)],
    drop: [0x1a],
    get: (local: number) => [0x20, ...uleb(local)],
    set: (local: number) => [0x21, ...uleb(local)],
    i32Load: [0x28, 2, 0],
    i32Load8u: [0x2d, 0, 0],
    i32Store: [0x36, 2, 0],
    memorySize: [0x3f, 0],
    memoryGrow: [0x40, 0],
    i32: (value: number) => [0x41, ...sleb(value)],
    i64: (value: number) => [0x42, ...sleb(value)],
    i32GeU: [0x4f],
    i32Add: [0x6a],
    i32Shl: [0x74],
    refFunc: (fn: number) => [0xd2, ...uleb(fn)],
};

export interface FixtureFunction {
    params: number[];
    results: number[];
    /** extra locals, one entry per local */
    locals?: number[];
    body: number[];
    export?: string;
}

export type FixtureImport =
    | { module: string; name: string; kind: 'func'; params: number[]; results: number[] }
    | { module: string; name: string; kind: 'memory'; min: number; max?: number; flags?: number }
    | { module: string; name: string; kind: 'global' };

export interface FixtureModule {
    imports?: FixtureImport[];
    functions?: FixtureFunction[];
    /** a memory the module defines itself (min, max pages) */
    memory?: { min: number; max?: number };
    /** index of a function run at instantiation */
    start?: number;
    /** functions referenced by ref.func (declared in an element segment, as the spec requires) */
    declare?: number[];
}

function importEntry(imp: FixtureImport, typeIndex: number): number[] {
    const head = [...name(imp.module), ...name(imp.name)];
    if (imp.kind === 'func') return [...head, 0x00, ...uleb(typeIndex)];
    if (imp.kind === 'global') return [...head, 0x03, I32, 0x00];
    const flags = imp.flags ?? (imp.max === undefined ? 0 : 1);
    const max = imp.max === undefined ? [] : uleb(imp.max);
    return [...head, 0x02, flags, ...uleb(imp.min), ...max];
}

/** The module's bytes. Imported functions come first in the function index space. */
export function assemble(m: FixtureModule): Uint8Array<ArrayBuffer> {
    const imports = m.imports ?? [];
    const functions = m.functions ?? [];
    const types: number[][] = [];
    const importBodies = imports.map(imp => {
        if (imp.kind !== 'func') return importEntry(imp, 0);
        types.push(funcType(imp.params, imp.results));
        return importEntry(imp, types.length - 1);
    });
    const fnTypes = functions.map(f => {
        types.push(funcType(f.params, f.results));
        return uleb(types.length - 1);
    });
    const importedFns = imports.filter(i => i.kind === 'func').length;
    const exports = functions.flatMap((f, i) =>
        f.export ? [[...name(f.export), 0x00, ...uleb(importedFns + i)]] : [],
    );
    const bodies = functions.map(f => {
        const locals = vec((f.locals ?? []).map(t => [1, t]));
        const body = [...locals, ...f.body, ...op.end];
        return [...uleb(body.length), ...body];
    });
    return new Uint8Array([
        ...[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00],
        ...section(1, vec(types)),
        ...(imports.length ? section(2, vec(importBodies)) : []),
        ...section(3, vec(fnTypes)),
        ...(m.memory ? section(5, vec([limits(m.memory.min, m.memory.max)])) : []),
        ...(exports.length ? section(7, vec(exports)) : []),
        ...(m.start === undefined ? [] : section(8, uleb(m.start))),
        /* a declarative element segment of function indices (flags 3, elemkind funcref) */
        ...(m.declare ? section(9, vec([[0x03, 0x00, ...vec(m.declare.map(uleb))]])) : []),
        ...section(10, vec(bodies)),
    ]);
}

const MEMORY = { module: 'env', name: 'memory', kind: 'memory' } as const;
const INPUT_READ: FixtureImport = {
    module: 'gameslate',
    name: 'input_read',
    kind: 'func',
    params: [I32, I64, I32, I32],
    results: [],
};

/**
 * The demonstration hot path: 8-bit palette indices to RGBA, the loop behind every indexed
 * texture (Doom's patches and flats, N64 CI textures).
 *   (func (export "expand") (param $src i32) (param $n i32) (param $pal i32) (param $dst i32)
 *     (local $i i32)
 *     (block (loop
 *       (br_if 1 (i32.ge_u (local.get $i) (local.get $n)))
 *       (i32.store (i32.add (local.get $dst) (i32.shl (local.get $i) (i32.const 2)))
 *         (i32.load (i32.add (local.get $pal)
 *           (i32.shl (i32.load8_u (i32.add (local.get $src) (local.get $i))) (i32.const 2)))))
 *       (local.set $i (i32.add (local.get $i) (i32.const 1)))
 *       (br 0))))
 * With `input_read`, `load` also reads `n` bytes of input `handle` from `offset` to `src`:
 *   (func (export "load") (param $handle i32) (param $offset i32) (param $n i32) (param $src i32)
 *     (call $input_read (local.get $handle) (i64.extend_i32_u (local.get $offset)) (local.get $n)
 *       (local.get $src)))
 */
export function paletteModule(
    memoryPages: { min: number; max?: number },
    /** the names it imports `input_read` from, once each; `load` calls the first */
    hosts: readonly string[] = [INPUT_READ.module],
): Uint8Array<ArrayBuffer> {
    const [src, n, pal, dst, i] = [0, 1, 2, 3, 4];
    return assemble({
        imports: [
            { ...MEMORY, ...memoryPages },
            ...hosts.map(module => ({ ...INPUT_READ, module })),
        ],
        functions: [
            {
                export: 'expand',
                params: [I32, I32, I32, I32],
                results: [],
                locals: [I32],
                body: [
                    ...op.block,
                    ...op.loop,
                    ...op.get(i),
                    ...op.get(n),
                    ...op.i32GeU,
                    ...op.brIf(1),
                    ...op.get(dst),
                    ...op.get(i),
                    ...op.i32(2),
                    ...op.i32Shl,
                    ...op.i32Add,
                    ...op.get(pal),
                    ...op.get(src),
                    ...op.get(i),
                    ...op.i32Add,
                    ...op.i32Load8u,
                    ...op.i32(2),
                    ...op.i32Shl,
                    ...op.i32Add,
                    ...op.i32Load,
                    ...op.i32Store,
                    ...op.get(i),
                    ...op.i32(1),
                    ...op.i32Add,
                    ...op.set(i),
                    ...op.br(0),
                    ...op.end,
                    ...op.end,
                ],
            },
            {
                export: 'load',
                params: [I32, I32, I32, I32],
                results: [],
                body: [
                    ...op.get(0),
                    ...op.get(1),
                    0xad /* i64.extend_i32_u */,
                    ...op.get(2),
                    ...op.get(3),
                    ...op.call(0),
                ],
            },
        ],
    });
}

/** (func (export "spin") (loop (br 0))): never returns. As `start`, it never instantiates. */
export function spinModule(asStart = false): Uint8Array<ArrayBuffer> {
    return assemble({
        functions: [
            { export: 'spin', params: [], results: [], body: [...op.loop, ...op.br(0), ...op.end] },
        ],
        ...(asStart ? { start: 0 } : {}),
    });
}

/** (func (export "grow") (param $pages i32) (result i32) (memory.grow (local.get 0))) and
 * (func (export "pages") (result i32) (memory.size)), over an imported memory */
export function growModule(
    memoryPages: { min: number; max?: number },
    /** import `gameslate.input_read` before the memory, as binaryen (AssemblyScript) orders them */
    functionFirst = false,
): Uint8Array<ArrayBuffer> {
    const memory = { ...MEMORY, ...memoryPages };
    return assemble({
        imports: functionFirst ? [INPUT_READ, memory] : [memory],
        functions: [
            {
                export: 'grow',
                params: [I32],
                results: [I32],
                body: [...op.get(0), ...op.memoryGrow],
            },
            { export: 'pages', params: [], results: [I32], body: op.memorySize },
        ],
    });
}

/** A module importing `module.name` as a function (or a global), with one export `f`. */
export function importingModule(
    module: string,
    importName: string,
    kind: 'func' | 'global' = 'func',
): Uint8Array<ArrayBuffer> {
    const imp: FixtureImport =
        kind === 'func'
            ? { module, name: importName, kind, params: [], results: [] }
            : { module, name: importName, kind };
    return assemble({
        imports: [imp],
        functions: [{ export: 'f', params: [], results: [I32], body: op.i32(1) }],
    });
}

/** A module that defines its own memory (no maximum the core could set). */
export const ownMemoryModule = (): Uint8Array<ArrayBuffer> =>
    assemble({
        memory: { min: 1 },
        functions: [{ export: 'f', params: [], results: [I32], body: op.i32(1) }],
    });

/** A module importing a shared memory (flags 3). */
export const sharedMemoryModule = (): Uint8Array<ArrayBuffer> =>
    assemble({ imports: [{ ...MEMORY, min: 1, max: 1, flags: 3 }] });

/** (func $f (export "f") (result funcref) (ref.func $f)): hands back a function reference. */
export const funcrefModule = (): Uint8Array<ArrayBuffer> =>
    assemble({
        functions: [{ export: 'f', params: [], results: [FUNCREF], body: op.refFunc(0) }],
        declare: [0],
    });

/** (func (export "add") (param i32 i32) (result i32) (i32.add (local.get 0) (local.get 1))) */
export const addModule = (): Uint8Array<ArrayBuffer> =>
    assemble({
        functions: [
            {
                export: 'add',
                params: [I32, I32],
                results: [I32],
                body: [...op.get(0), ...op.get(1), ...op.i32Add],
            },
        ],
    });

/** A module importing `env.memory` twice (multi-memory). */
export const twoMemoriesModule = (): Uint8Array<ArrayBuffer> =>
    assemble({
        imports: [
            { ...MEMORY, min: 1 },
            { ...MEMORY, min: 1 },
        ],
    });

/** (func (export "small") (result i64) (i64.const 42)) and (func (export "huge") (result i64)
 * (i64.const 0x1000000000000000)): an i64 a number holds exactly, and one it doesn't */
export const i64Module = (): Uint8Array<ArrayBuffer> =>
    assemble({
        functions: [
            { export: 'small', params: [], results: [I64], body: op.i64(42) },
            { export: 'huge', params: [], results: [I64], body: op.i64(2 ** 60) },
        ],
    });
