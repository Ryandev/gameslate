import { z } from 'zod';

/*
 * `gameslate-plugin addresses <spec.json>`: a game's address table from its decompilation, so a
 * plugin's addresses have a source instead of being typed in. Globals come from the build's
 * symbol map (a GNU ld map, or splat's `symbol_addrs` files), less a constant when the decomp
 * builds another revision than the player's ROM. Struct offsets, sizes and constants come from a
 * probe compiled with clang against the decomp's own headers (and typedefs lifted from its `.c`
 * files) for the console's ABI: no code runs, the compiler folds each value into the assembly.
 * The effects (files, clang) are parameters.
 */

const Hex = z.union([
    z.number().int(),
    z
        .string()
        .regex(/^-?0x[0-9a-fA-F]+$/, 'a hex number such as 0xA190')
        .transform(h => Number.parseInt(h, 16)),
]);

export const AddressSpecSchema = z.object({
    /** the decomp checkout: maps, headers and clang run from here */
    decomp: z.string(),
    /** symbol files, relative to the decomp: an ld `.map`, or splat `symbol_addrs*.txt` */
    symbolFiles: z.array(z.string()).min(1),
    /** the decomp builds another revision: subtract this from every symbol (check it against
     * verified leads first: build-gameslate-plugin § 4) */
    subtract: Hex.default(0),
    /** headers the probe includes, in order */
    includes: z.array(z.string()).default([]),
    /** types a `.c` file declares for itself, lifted into the probe after the includes (in
     * order) at probe time: the decomp's text never enters the spec or the repo */
    sourceTypes: z
        .array(
            z.object({
                /** relative to the decomp */
                file: z
                    .string()
                    .regex(/^[A-Za-z0-9_][A-Za-z0-9_./-]*\.c$/, 'a .c file relative to the decomp')
                    .refine(f => !f.split('/').includes('..'), 'a path inside the decomp'),
                /** a typedef's `Name`, or `struct|union|enum Tag` */
                types: z
                    .array(
                        z
                            .string()
                            .regex(
                                /^(?:(?:struct|union|enum) )?[A-Za-z_][A-Za-z0-9_]*$/,
                                'a typedef name or struct|union|enum Tag',
                            ),
                    )
                    .min(1),
            }),
        )
        .default([]),
    /** headers the decomp generates at build time, given as empty files so an unbuilt checkout
     * compiles; a layout that really needs one still fails to compile, loudly */
    stubHeaders: z.array(z.string().regex(/^[A-Za-z0-9_./-]+\.h$/)).default([]),
    /** clang's arguments besides the probe itself (target, ABI, defines, include paths) */
    clang: z.object({ binary: z.string().default('clang-18'), args: z.array(z.string()) }),
    symbols: z.array(z.string()).default([]),
    /** file-static variables, which IDO leaves out of the ld map and the object's symbol table:
     * each is its object's section base (from the ld map) plus the offset the code that reads it
     * shows (`objdump -dr` on an accessor: `lui/addiu` against `.bss` + offset). Say which
     * accessor in `evidence`. */
    statics: z
        .record(
            z.string(),
            z.object({
                /** the object as the ld map names it, e.g. `build/us.v10/src/core2/playerposition.c.o` */
                object: z.string(),
                section: z.enum(['.bss', '.data', '.rodata', '.sbss', '.sdata']).default('.bss'),
                offset: Hex.pipe(z.number().int().nonnegative()),
                evidence: z.string().min(1),
            }),
        )
        .default({}),
    /** `Type.field.path` (a type may be `struct Name`) */
    offsets: z.array(z.string()).default([]),
    sizes: z.array(z.string()).default([]),
    /** any integer constant expression: enum values, macros */
    constants: z.record(z.string(), z.string()).default({}),
    /** sizes the decomp states (a `// size = 0x3C4` comment, a symbol's `size:` over its count):
     * the probe must agree, or the run fails. A probe compiled in the wrong language standard
     * (C17's 1-byte bool against the game's C89 4-byte enum) shifts every later offset while
     * looking fine; this catches it. */
    expectSizes: z.record(z.string(), Hex).default({}),
});
export type AddressSpec = z.infer<typeof AddressSpecSchema>;

const LD_MAP_LINE = /^\s+0x([0-9a-fA-F]{8,16})\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/;
const SPLAT_LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*0x([0-9a-fA-F]+)\s*;/;

/** Symbols from an ld map (`  0x800dc50c   gGamestate`) or a splat file (`gGameState = 0x80177834;`). */
export function parseSymbolFile(text: string): Map<string, number> {
    const out = new Map<string, number>();
    for (const line of text.split('\n')) {
        const ld = LD_MAP_LINE.exec(line);
        if (ld?.[1] && ld[2]) {
            out.set(ld[2], Number.parseInt(ld[1].slice(-8), 16));
            continue;
        }
        const splat = SPLAT_LINE.exec(line);
        if (splat?.[1] && splat[2]) out.set(splat[1], Number.parseInt(splat[2], 16));
    }
    return out;
}

const LD_SECTION_LINE = /^\s*(\.[a-z]+)\s+0x([0-9a-fA-F]{8,16})\s+0x([0-9a-fA-F]+)\s+(\S+)\s*$/;

export interface SectionPlacement {
    base: number;
    size: number;
}

/** Where an ld map put each object's sections: `build/x.c.o(.bss)` to every placement listed
 * (a section can appear more than once; a static may use it only when it appears once). */
export function parseSectionBases(text: string): Map<string, SectionPlacement[]> {
    const out = new Map<string, SectionPlacement[]>();
    for (const line of text.split('\n')) {
        const m = LD_SECTION_LINE.exec(line);
        if (!m?.[1] || !m[2] || !m[3] || !m[4]) continue;
        const key = `${m[4]}(${m[1]})`;
        const placement = {
            base: Number.parseInt(m[2].slice(-8), 16),
            size: Number.parseInt(m[3], 16),
        };
        /* ld also lists empty input sections (often at 0): they hold nothing, so no static is there */
        if (placement.size === 0) continue;
        out.set(key, [...(out.get(key) ?? []), placement]);
    }
    return out;
}

/* splat's and m2c's placeholders for unnamed code and data */
const PLACEHOLDER = /^(func|D|B|jtbl|L|lbl|sub|unk|RO|dlabel|jlabel)_[0-9A-Fa-f]+/;
/* libultra, the audio library and the compiler runtime: named, but not the game */
const LIBRARY = /^(_|os|gu|gsp|gdsp|al|n_al|rsp|sp|__|bcopy|bzero|memcpy|strlen|sprintf|ld|ll)/;

/** How much of a decomp's symbol map names the game itself: the triage before writing a reader
 * (a byte-identical decomp can still name nothing past boot code, like Yoshi's Story's). */
export function triageNames(symbols: ReadonlyMap<string, number>): {
    placeholders: number;
    library: number;
    game: string[];
} {
    let placeholders = 0;
    let library = 0;
    const game: string[] = [];
    for (const name of symbols.keys()) {
        if (PLACEHOLDER.test(name)) placeholders++;
        else if (LIBRARY.test(name)) library++;
        else game.push(name);
    }
    return { placeholders, library, game: game.sort() };
}

/** `struct CourseTable.vertexStart` → the type and the member path. */
export function splitMember(spec: string): { type: string; member: string } {
    const m = /^((?:struct |union )?[A-Za-z_][A-Za-z0-9_]*)\.(.+)$/.exec(spec);
    if (!m?.[1] || !m[2]) throw new Error(`"${spec}" isn't Type.member`);
    return { type: m[1], member: m[2] };
}

/** One probe entry per value: `const long probe_N = (expr);`. */
export function probeEntries(
    spec: Pick<AddressSpec, 'offsets' | 'sizes' | 'constants'> &
        Partial<Pick<AddressSpec, 'expectSizes'>>,
) {
    return [
        ...spec.offsets.map(o => {
            const { type, member } = splitMember(o);
            return {
                kind: 'offsets' as const,
                name: o,
                expr: `__builtin_offsetof(${type}, ${member})`,
            };
        }),
        ...[...new Set([...spec.sizes, ...Object.keys(spec.expectSizes ?? {})])].map(t => ({
            kind: 'sizes' as const,
            name: t,
            expr: `sizeof(${t})`,
        })),
        ...Object.entries(spec.constants).map(([name, expr]) => ({
            kind: 'constants' as const,
            name,
            expr,
        })),
    ];
}

export function probeSource(
    includes: readonly string[],
    entries: ReadonlyArray<{ expr: string }>,
    declarations: readonly string[] = [],
): string {
    return [
        '/* generated by gameslate-plugin addresses: each value folds into the assembly */',
        ...includes.map(h => `#include ${h.startsWith('<') ? h : `"${h}"`}`),
        ...declarations,
        ...entries.map((e, i) => `const long probe_${i} = (long)(${e.expr});`),
        '',
    ].join('\n');
}

/** probe_N's value from clang's assembly (`probe_3:` then `.4byte 612` or `.word 612`). */
export function parseProbeAssembly(asm: string, count: number): number[] {
    const values = new Map<number, number>();
    const lines = asm.split('\n');
    lines.forEach((line, i) => {
        const label = /^probe_(\d+):/.exec(line);
        const data = /^\s*\.(?:4byte|word|long)\s+(-?\d+)/.exec(lines[i + 1] ?? '');
        /* clang writes a word's bits unsigned (-103 as 4294967193): read them as a signed long */
        if (label?.[1] && data?.[1]) values.set(Number(label[1]), Number(data[1]) | 0);
    });
    return Array.from({ length: count }, (_, i) => {
        const v = values.get(i);
        if (v === undefined) throw new Error(`clang's output has no value for probe_${i}`);
        return v;
    });
}

/** C source with its comments and string and character literals blanked to spaces (newlines
 * kept), so a brace inside one doesn't count and every position still matches the original. */
function blankCommentsAndLiterals(text: string): string {
    const blank = (s: string) => s.replace(/[^\n]/g, ' ');
    return text.replace(
        /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/g,
        blank,
    );
}

/* `[typedef] struct|union|enum [Tag] {`; a function or an initialiser matches too, but never
 * ends in a declarator its type's name can equal */
const TYPE_OPEN = /\b(typedef\s+)?(struct|union|enum)\b([^;{}]*)\{/g;
const DECLARATOR_END = /^\s*([A-Za-z_][A-Za-z0-9_]*)?\s*;/;
const CONDITIONAL = /^[ \t]*#[ \t]*(if|ifdef|ifndef|endif)\b/gm;
const DIRECTIVE_LINE = /^[ \t]*#/m;

/** Where the brace at `open` closes in `code`, if it does. */
function closingBrace(code: string, open: number): number | undefined {
    let depth = 0;
    for (let at = open; at < code.length; at++) {
        if (code[at] === '{') depth++;
        else if (code[at] === '}' && --depth === 0) return at;
    }
    return undefined;
}

/** Each `TYPE_OPEN` at file scope (outside every brace), with how many `#if` regions it is in. */
function fileScopeOpens(code: string): { open: RegExpExecArray; conditionals: number }[] {
    const directives = [...code.matchAll(CONDITIONAL)].map(d => ({
        at: d.index,
        step: d[1] === 'endif' ? -1 : 1,
    }));
    const out: { open: RegExpExecArray; conditionals: number }[] = [];
    let depth = 0;
    let at = 0;
    for (const open of code.matchAll(TYPE_OPEN)) {
        for (; at < open.index; at++) {
            if (code[at] === '{') depth++;
            else if (code[at] === '}') depth--;
        }
        if (depth !== 0) continue;
        const conditionals = directives
            .filter(d => d.at < open.index)
            .reduce((n, d) => n + d.step, 0);
        out.push({ open, conditionals });
    }
    return out;
}

/** A type's declaration as `file` writes it: `typedef struct|union|enum [Tag] { … } Name;` for
 * `Name`, or `struct|union|enum Tag { … };` (or a typedef with that tag) for `struct Tag`, at
 * file scope. Throws naming the file and the type unless the file declares it exactly once, or
 * when its text depends on the preprocessor (it sits in an `#if` region, or holds a directive):
 * the probe's macros aren't the file's, so the lifted layout could silently differ. */
export function liftType(text: string, file: string, type: string): string {
    const code = blankCommentsAndLiterals(text);
    const found: string[] = [];
    for (const { open, conditionals } of fileScopeOpens(code)) {
        const tag = open[3]?.trim();
        const tagName = tag ? `${open[2]} ${tag}` : undefined;
        const close = closingBrace(code, open.index + open[0].length - 1);
        /* an open that never closes and isn't this type's (two `#ifdef` function headers sharing
         * one body) is skipped */
        if (close === undefined) {
            if (tagName === type) throw new Error(`${file}: ${type}'s braces never close`);
            continue;
        }
        const end = DECLARATOR_END.exec(code.slice(close + 1));
        /* a plain declaration must end at its brace: `struct S { … } var;` defines a variable */
        if (!end || (!open[1] && end[1])) continue;
        if (end[1] !== type && tagName !== type) continue;
        if (conditionals > 0)
            throw new Error(`${file}: ${type} is declared inside an #if region: not lifted`);
        const declaration = text.slice(open.index, close + 1 + end[0].length);
        if (DIRECTIVE_LINE.test(declaration))
            throw new Error(`${file}: ${type}'s declaration holds a preprocessor line: not lifted`);
        found.push(declaration);
    }
    const [declaration] = found;
    if (!declaration)
        throw new Error(
            `${file} declares no ${type} to lift ("typedef struct|union|enum { … } Name;" or "struct|union|enum Tag { … };" at file scope)`,
        );
    if (found.length > 1) throw new Error(`${file} declares ${type} ${found.length} times`);
    return declaration;
}

export interface AddressTable {
    symbols: Record<string, number>;
    offsets: Record<string, number>;
    sizes: Record<string, number>;
    constants: Record<string, number>;
}

export interface AddressEffects {
    /** a file under the decomp, as text */
    read(file: string): string;
    /** clang over the probe source; its assembly */
    compile(source: string): string;
}

/** Each file-static at its object's section base plus the accessor's offset, into `known`. */
function placeStatics(
    spec: AddressSpec,
    sections: ReadonlyMap<string, SectionPlacement[]>,
    known: Map<string, number>,
): void {
    for (const [name, st] of Object.entries(spec.statics)) {
        const placements = sections.get(`${st.object}(${st.section})`) ?? [];
        const [placement] = placements;
        if (!placement)
            throw new Error(
                `static ${name}: no ${st.section} for ${st.object} in ${spec.symbolFiles.join(', ')}`,
            );
        if (placements.length > 1)
            throw new Error(
                `static ${name}: ${st.object}(${st.section}) is placed ${placements.length} times in the maps`,
            );
        if (st.offset >= placement.size)
            throw new Error(
                `static ${name}: offset ${hex(st.offset)} is past ${st.object}(${st.section})'s ${hex(placement.size)} bytes`,
            );
        if (known.has(name))
            throw new Error(`static ${name} is also a mapped symbol: list it under symbols`);
        known.set(name, placement.base + st.offset);
    }
}

/** The table a spec names; throws on any symbol the maps don't have or value clang didn't fold. */
export function buildAddressTable(spec: AddressSpec, effects: AddressEffects): AddressTable {
    const known = new Map<string, number>();
    const sections = new Map<string, SectionPlacement[]>();
    for (const f of spec.symbolFiles) {
        const text = effects.read(f);
        for (const [k, v] of parseSymbolFile(text)) known.set(k, v);
        for (const [k, v] of parseSectionBases(text))
            sections.set(k, [...(sections.get(k) ?? []), ...v]);
    }
    placeStatics(spec, sections, known);
    const missing = spec.symbols.filter(s => !known.has(s));
    if (missing.length)
        throw new Error(`not in ${spec.symbolFiles.join(', ')}: ${missing.join(', ')}`);
    const table: AddressTable = { symbols: {}, offsets: {}, sizes: {}, constants: {} };
    for (const s of [...spec.symbols, ...Object.keys(spec.statics)])
        table.symbols[s] = ((known.get(s) ?? 0) - spec.subtract) >>> 0;
    /* `Tri` and `struct Tri` lift the same text: declare it once */
    const declarations = [
        ...new Set(
            spec.sourceTypes.flatMap(({ file, types }) => {
                const text = effects.read(file);
                return types.map(t => liftType(text, file, t));
            }),
        ),
    ];
    const entries = probeEntries(spec);
    if (entries.length) {
        const values = parseProbeAssembly(
            effects.compile(probeSource(spec.includes, entries, declarations)),
            entries.length,
        );
        entries.forEach((e, i) => {
            table[e.kind][e.name] = values[i] ?? 0;
        });
    }
    const wrong = Object.entries(spec.expectSizes).filter(([t, size]) => table.sizes[t] !== size);
    if (wrong.length)
        throw new Error(
            `the probe disagrees with the decomp on ${wrong
                .map(
                    ([t, size]) =>
                        `sizeof(${t}): 0x${(table.sizes[t] ?? 0).toString(16)}, expected 0x${size.toString(16)}`,
                )
                .join('; ')} (check the language standard and defines)`,
        );
    return table;
}

const hex = (n: number) => (n < 0 ? `-0x${(-n).toString(16)}` : `0x${n.toString(16)}`);
const key = (k: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k));

/** The table as a TypeScript module, with where every number came from. */
export function addressModule(table: AddressTable, provenance: string): string {
    const block = (name: string, values: Record<string, number>, asHex: boolean) => [
        `export const ${name} = {`,
        ...Object.entries(values).map(([k, v]) => `    ${key(k)}: ${asHex ? hex(v) : String(v)},`),
        '} as const;',
        '',
    ];
    return [
        '/*',
        ...provenance.split('\n').map(l => ` * ${l}`.trimEnd()),
        ' * Generated: rerun `gameslate-plugin addresses` rather than editing.',
        ' */',
        '',
        ...block('SYMBOLS', table.symbols, true),
        ...block('OFFSETS', table.offsets, true),
        ...block('SIZES', table.sizes, true),
        ...block('CONSTANTS', table.constants, false),
    ].join('\n');
}
