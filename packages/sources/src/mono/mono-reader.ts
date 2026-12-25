import {
    guard,
    MONO_LIMITS,
    type MonoAnswer,
    type MonoFound,
    type MonoQuery,
} from '@gameslate/sdk';
import { monotonicMs } from '../clock.js';
import type { LoadedBuild } from '../elf.js';
import { fullName, nameOf, Nesting, pathOf, type ClassQuery } from './mono-class-path.js';
import { readFieldCount } from './mono-field-count.js';
import { MONO_LAYOUTS, MONO_LIBRARIES, UNITY_PLAYER, type MonoLayout } from './mono-layouts.js';
import { MonoMemory, NotYet, type MonoProcess } from './mono-memory.js';
import { oncePerKey } from './mono-once.js';
import { unityNativeOf, type UnityLayout } from './unity-layouts.js';

/*
 * Finds a Unity game's classes and fields by name in its running Mono (docs/specs/unity-mono.md).
 * The game changes its memory while it is read, mostly while it loads, so nothing is taken from a
 * class until Mono's own flag says it is finished, and whatever looks impossible is looked at
 * again on a later call, never kept and never final. Final are only what a second look can't change:
 * a library with no layout, and a finished class without the field asked for.
 */

/* what one call may do before it says `waiting` (the spec's Bounds say why) */
export const READS_A_CALL = 2000;
export const MS_A_CALL = 50;

/* past these a list or a table is misread, not the game's */
const MOST_ASSEMBLIES = 500;
const MOST_ROWS = 65_536;
const MOST_CLASSES = 65_536;
const MOST_PARENTS = 32;
const MOST_FIELDS = 4096;
const MOST_DOMAINS = 64;

const POINTER_BYTES = 8;
/* a field's attributes (ECMA-335, II.23.1.5) */
const IS_STATIC = 0x10;
const IS_CONSTANT = 0x40;

/** What a second look can't change: the query is never answered. */
class Refused extends Error {}

type FoundClass = MonoFound['classes'][string];

/** The classes of one assembly found so far. */
interface ClassIndex {
    /** by `Namespace.Name`: more than one for a nested class of the same name */
    readonly byName: Map<string, Set<number>>;
    /** each class listed so far, and its `Namespace.Name` */
    readonly names: Map<number, string>;
    /** the table the rows below are of: Mono builds a bigger one as classes come */
    table: { readonly size: number; readonly rows: number } | null;
    /** each row's first class once the row is read: a new class goes in front of it */
    firsts: number[];
}

interface Field {
    /** where the field itself is described */
    readonly at: number;
    /** an instance field's, from the object's start; a static's isn't final yet (`staticField`) */
    readonly offset: number;
    readonly type: number;
}

/** A finished class: what is read of it can no longer change. */
interface FinishedClass {
    readonly at: number;
    readonly row: DataView;
    readonly fields: ReadonlyMap<string, Field>;
    readonly parent: FinishedClass | null;
}

export class MonoReader {
    private readonly answers = new Map<string, MonoAnswer>();
    private readonly images = new Map<string, number>();
    private readonly indexes = new Map<number, ClassIndex>();
    private readonly finished = new Map<number, FinishedClass>();
    /* by the type they are of: on a slow PC one call hasn't the time for a big class's */
    private readonly attributes = new Map<number, number>();
    private readonly nesting = new Nesting();
    /* a query's classes already answered in full, by what was asked of each */
    private readonly found = new Map<string, FoundClass>();
    private memory: MonoMemory | null = null;
    private library: { readonly layout: MonoLayout; readonly base: number } | null = null;
    private refusedLibrary: string | null = null;

    constructor(
        private readonly process: MonoProcess,
        private readonly opts: {
            layouts?: readonly MonoLayout[];
            engines?: readonly UnityLayout[];
            now?: () => number;
        } = {},
    ) {}

    /** The query's classes, fields and statics, once they are all there. */
    find(query: MonoQuery): MonoAnswer {
        const key = JSON.stringify(query);
        const known = this.answers.get(key);
        if (known && known.kind !== 'waiting') return known;
        if (!known && this.answers.size >= MONO_LIMITS.queries)
            return {
                kind: 'refused',
                reason: `more than ${MONO_LIMITS.queries} different queries in a session`,
            };
        const answer = this.lookUp(query);
        this.answers.set(key, answer);
        return answer;
    }

    private lookUp(query: MonoQuery): MonoAnswer {
        /* the library and the game's heap may have been mapped since the last look */
        this.process.refreshMappings();
        try {
            const { layout, base } = this.monoLibrary();
            const memory = (this.memory ??= new MonoMemory(this.process));
            const now = this.opts.now ?? monotonicMs;
            const until = now() + MS_A_CALL;
            memory.allow(READS_A_CALL, () => now() > until);
            const answer = new Lookup(memory, layout, base, this).answer(query);
            if (answer.kind !== 'found') return answer;
            return { ...answer, native: unityNativeOf(this.process, this.opts.engines) };
        } catch (e) {
            /* Recovered: the two outcomes a lookup ends early with, each an answer that says why. */
            if (e instanceof NotYet) return { kind: 'waiting', for: [e.message] };
            if (e instanceof Refused) return { kind: 'refused', reason: e.message };
            throw e;
        }
    }

    private monoLibrary(): { readonly layout: MonoLayout; readonly base: number } {
        if (this.refusedLibrary !== null) throw new Refused(this.refusedLibrary);
        if (this.library) return this.library;
        for (const name of MONO_LIBRARIES) {
            const module = this.process.findModule(name);
            if (!module) continue;
            const builds: Array<[string, LoadedBuild]> = [
                [name, module.build],
                [UNITY_PLAYER, this.process.findModule(UNITY_PLAYER)?.build ?? { kind: 'none' }],
            ];
            const layout = (this.opts.layouts ?? MONO_LAYOUTS).find(
                l =>
                    l.library === name &&
                    builds.some(
                        ([file, build]) =>
                            file === l.identity.file &&
                            build.kind === 'id' &&
                            build.id === l.identity.buildId,
                    ),
            );
            if (layout) return (this.library = { layout, base: Number(module.base) });
            if (builds.some(([, build]) => build.kind === 'unreadable'))
                throw new NotYet(`${name} to be readable`);
            const said = builds
                .flatMap(([file, build]) =>
                    build.kind === 'id' ? `${file} build ${build.id}` : [],
                )
                .join(', ');
            this.refusedLibrary = `GameSlate can't read this version of Unity's Mono (${name}: ${said || 'no build id'})`;
            throw new Refused(this.refusedLibrary);
        }
        throw new NotYet("the game to load Unity's Mono");
    }

    /* what stays true for the session, kept between calls */
    readonly kept = {
        image: (name: string) => this.images.get(name),
        keepImage: (name: string, at: number): void => {
            this.images.set(name, at);
        },
        index: (image: number): ClassIndex => {
            const held = this.indexes.get(image);
            if (held) return held;
            const made: ClassIndex = {
                byName: new Map(),
                names: new Map(),
                table: null,
                firsts: [],
            };
            this.indexes.set(image, made);
            return made;
        },
        finished: this.finished,
        attributes: this.attributes,
        nesting: this.nesting,
        found: this.found,
    };
}

/** One call's look, in one Mono. */
class Lookup {
    /* a Lookup lasts one call, so a class that finishes between calls is seen by the next (MONO-08) */
    private readonly lookedAt = oncePerKey((at: number) => this.finishedClass(at));

    constructor(
        private readonly memory: MonoMemory,
        private readonly layout: MonoLayout,
        private readonly base: number,
        private readonly reader: Pick<MonoReader, 'kept'>,
    ) {}

    answer(query: MonoQuery): MonoAnswer {
        const wanted = Object.entries(query);
        const images = this.findImages(new Set(wanted.map(([, q]) => q.assembly)));
        const unloaded = [...images].filter(([, at]) => at === null).map(([name]) => name);
        if (unloaded.length > 0)
            return { kind: 'waiting', for: unloaded.map(name => `${name} to load`) };
        for (const image of images.values()) if (image !== null) this.searchClasses(image);
        const missing: string[] = [];
        const classes = wanted.map(([key, q]): [string, FoundClass | null] => {
            const image = images.get(q.assembly);
            guard(typeof image === 'number', `${q.assembly} was looked for`);
            const asked = JSON.stringify(q);
            const found = this.reader.kept.found.get(asked) ?? this.classOf(image, q);
            if (typeof found !== 'string') this.reader.kept.found.set(asked, found);
            if (typeof found === 'string') missing.push(found);
            return [key, typeof found === 'string' ? null : found];
        });
        if (missing.length > 0) return { kind: 'waiting', for: missing };
        return {
            kind: 'found',
            classes: Object.fromEntries(
                classes.flatMap(([key, c]): Array<[string, FoundClass]> => (c ? [[key, c]] : [])),
            ),
            objects: this.layout.objects,
        };
    }

    /* each assembly's image; null for one not loaded yet */
    private findImages(names: ReadonlySet<string>): Map<string, number | null> {
        const { kept } = this.reader;
        const found = new Map([...names].map(name => [name, kept.image(name) ?? null] as const));
        if (![...found.values()].includes(null)) return found;
        const { assembly } = this.layout;
        let row = this.memory.pointer(this.base + this.layout.assemblyList);
        for (let n = 0; row !== 0; n++) {
            if (n >= MOST_ASSEMBLIES) throw new NotYet('the list of assemblies to settle');
            const link = this.memory.read(row, 2 * POINTER_BYTES);
            const at = this.memory.pointerIn(link, 0);
            const name = this.memory.name(this.memory.pointer(at + assembly.name));
            if (found.get(name) === null) {
                const image = this.memory.pointer(at + assembly.image);
                if (image === 0) throw new NotYet(`${name} to load`);
                /* kept for the session: only an address that is there */
                void this.memory.read(image, 1);
                kept.keepImage(name, image);
                found.set(name, image);
            }
            row = this.memory.pointerIn(link, POINTER_BYTES);
        }
        return found;
    }

    private tableOf(image: number): { size: number; rows: number } {
        const { size, rows } = this.layout.classTable;
        const from = Math.min(size, rows);
        const view = this.memory.read(image + from, Math.max(size, rows) + POINTER_BYTES - from);
        return {
            size: view.getInt32(size - from, true),
            rows: this.memory.pointerIn(view, rows - from),
        };
    }

    /* Brings the assembly's index up to what Mono lists now. A row is done once its chain is read
     * to the end, so a call that runs out goes on at the rows left. */
    private searchClasses(image: number): void {
        const index = this.reader.kept.index(image);
        const table = this.tableOf(image);
        if (table.size <= 0 || table.size > MOST_ROWS || table.rows === 0)
            throw new NotYet('the class table to settle');
        const rows = this.memory.read(table.rows, table.size * POINTER_BYTES);
        const after = this.tableOf(image);
        /* rebuilt meanwhile: the rows read may be freed memory */
        if (after.size !== table.size || after.rows !== table.rows)
            throw new NotYet('the class table to settle');
        if (index.table?.size !== table.size || index.table.rows !== table.rows) {
            index.table = table;
            index.firsts = [];
        }
        for (let i = 0; i < table.size; i++) {
            const first = this.memory.pointerIn(rows, i * POINTER_BYTES);
            const done = index.firsts[i];
            if (first === (done ?? 0)) continue;
            this.readRow(image, index, first, done ?? 0);
            index.firsts[i] = first;
        }
    }

    private readRow(image: number, index: ClassIndex, first: number, done: number): void {
        const { cls } = this.layout;
        let steps = 0;
        for (let at = first; at !== 0 && at !== done; steps++) {
            if (steps > MOST_CLASSES || index.names.size > MOST_CLASSES)
                throw new NotYet('the class table to settle');
            const row = this.memory.read(at, cls.bytes);
            /* not a class of this assembly: a row changed under the walk */
            if (this.memory.pointerIn(row, cls.image) !== image)
                throw new NotYet('the class table to settle');
            if (!index.names.has(at)) {
                const name = fullName(
                    this.memory.name(this.memory.pointerIn(row, cls.namespace)),
                    this.memory.name(this.memory.pointerIn(row, cls.name)),
                );
                const same = index.byName.get(name) ?? new Set<number>();
                index.byName.set(name, same.add(at));
                index.names.set(at, name);
            }
            at = this.memory.pointerIn(row, cls.nextInRow);
        }
    }

    /* the class as the query wants it, or what it still waits for */
    private classOf(image: number, q: ClassQuery): FoundClass | string {
        const name = nameOf(q);
        const { byName, names } = this.reader.kept.index(image);
        const path = pathOf(q);
        /* once a call each: names like `<>c` are in many classes, and many queries ask for them */
        const finished = [...(byName.get(path.at(-1) ?? '') ?? [])].map(at => this.lookedAt(at));
        const { nestedIn } = this.layout.cls;
        const readOuter = (at: number) => this.memory.pointer(at + nestedIn);
        const wanted = finished.find(c => {
            const outer = c && this.memory.pointerIn(c.row, nestedIn);
            return outer !== null && this.reader.kept.nesting.isAt(path, outer, names, readOuter);
        });
        /* none of the name so far, or only others nested elsewhere: this one isn't used yet */
        if (!wanted) return `${name} to be ${finished.includes(null) ? 'finished' : 'used'}`;
        if (this.isStruct(wanted)) throw new Refused(`${name} is a struct`);
        const fields = (q.fields ?? []).map((field): [string, number] => [
            field,
            this.instanceField(wanted, name, field),
        ]);
        if ((q.statics ?? []).length === 0)
            return { fields: Object.fromEntries(fields), statics: {} };
        const statics = (q.statics ?? []).map(field => ({
            name: field,
            at: this.staticField(wanted, name, field),
        }));
        const base = this.staticsOf(wanted);
        if (base === null) return `${name} to be set up`;
        return {
            fields: Object.fromEntries(fields),
            statics: Object.fromEntries(
                statics.map((field): [string, bigint] => [
                    field.name,
                    BigInt(base + this.staticOffset(field.at, `${name}'s ${field.name}`)),
                ]),
            ),
        };
    }

    /* The class with its parents', once Mono has finished them all; else null. The flag is read
     * first and the class again after it: what is read then was there when the flag was set. */
    private finishedClass(at: number, depth = 0): FinishedClass | null {
        const held = this.reader.kept.finished.get(at);
        if (held) return held;
        if (depth > MOST_PARENTS) throw new NotYet("a class's parents to settle");
        const { cls } = this.layout;
        const flag = this.memory.read(at + cls.finished.at, 1).getUint8(0);
        if ((flag & cls.finished.bit) === 0) return null;
        const row = this.memory.read(at, cls.bytes);
        const parentAt = this.memory.pointerIn(row, cls.parent);
        const parent = parentAt === 0 ? null : this.finishedClass(parentAt, depth + 1);
        if (parentAt !== 0 && !parent) return null;
        const made = { at, row, fields: this.ownFields(row), parent };
        this.reader.kept.finished.set(at, made);
        return made;
    }

    private ownFields(row: DataView): Map<string, Field> {
        const { cls, field } = this.layout;
        const count = readFieldCount(this.memory, cls, row);
        const table = this.memory.pointerIn(row, cls.fields);
        if (count < 0 || count > MOST_FIELDS || (count > 0 && table === 0))
            throw new NotYet("a class's fields to settle");
        const fields = new Map<string, Field>();
        if (count === 0) return fields;
        const rows = this.memory.read(table, count * field.bytes);
        for (let from = 0; from < rows.byteLength; from += field.bytes) {
            const name = this.memory.name(this.memory.pointerIn(rows, from + field.name));
            fields.set(name, {
                at: table + from,
                offset: rows.getInt32(from + field.offset, true),
                type: this.memory.pointerIn(rows, from + field.type),
            });
        }
        return fields;
    }

    private isStruct(cls: FinishedClass): boolean {
        const { name, namespace } = this.layout.cls;
        for (let c = cls.parent; c !== null; c = c.parent) {
            if (
                this.memory.name(this.memory.pointerIn(c.row, name)) === 'ValueType' &&
                this.memory.name(this.memory.pointerIn(c.row, namespace)) === 'System'
            )
                return true;
        }
        return false;
    }

    private attributesOf(field: Field): number {
        const { attributes } = this.reader.kept;
        const at = field.type + this.layout.typeAttributes;
        const kind = attributes.get(field.type) ?? this.memory.read(at, 2).getUint16(0, true);
        attributes.set(field.type, kind);
        return kind;
    }

    private instanceField(cls: FinishedClass, className: string, name: string): number {
        for (let c: FinishedClass | null = cls; c !== null; c = c.parent) {
            const field = c.fields.get(name);
            if (!field) continue;
            if (this.attributesOf(field) & IS_STATIC)
                throw new Refused(`${className}'s ${name} is a static`);
            /* before an object's own fields there is only its header */
            if (field.offset < this.layout.objectHeader) {
                /* misread: neither the field's kind nor the class and its parents are kept */
                this.reader.kept.attributes.delete(field.type);
                for (let p: FinishedClass | null = cls; p !== null; p = p.parent)
                    this.reader.kept.finished.delete(p.at);
                throw new NotYet(`${className} to be finished`);
            }
            return field.offset;
        }
        throw new Refused(`${className} has no field ${name}`);
    }

    /* where the static is described, once it is known to be one with an address */
    private staticField(cls: FinishedClass, className: string, name: string): number {
        const field = cls.fields.get(name);
        if (!field) throw new Refused(`${className} has no static ${name} of its own`);
        const attributes = this.attributesOf(field);
        if ((attributes & IS_STATIC) === 0)
            throw new Refused(`${className}'s ${name} isn't a static`);
        if (attributes & IS_CONSTANT)
            throw new Refused(`${className}'s ${name} is a constant, kept nowhere`);
        return field.at;
    }

    /* Read only once the class is set up: that is when Mono marks a per-thread static, with a
     * negative offset where there was a 0. */
    private staticOffset(at: number, name: string): number {
        const offset = this.memory.int32(at + this.layout.field.offset);
        if (offset < 0) throw new Refused(`${name} is kept once per thread`);
        return offset;
    }

    /* Where a class's statics are; null before the game has set the class up. A class has a method
     * table per domain, and Unity's player runs one. */
    private staticsOf({ at }: FinishedClass): number | null {
        const { cls, runtimeInfo, statics } = this.layout;
        const info = this.memory.pointer(at + cls.runtimeInfo);
        if (info === 0) return null;
        const last = this.memory.read(info + runtimeInfo.lastDomain, 2).getUint16(0, true);
        if (last >= MOST_DOMAINS) throw new NotYet("a class's method tables to settle");
        const view = this.memory.read(info + runtimeInfo.tables, (last + 1) * POINTER_BYTES);
        const tables = Array.from({ length: last + 1 }, (_, i) =>
            this.memory.pointerIn(view, i * POINTER_BYTES),
        ).filter(table => table !== 0);
        if (tables.length > 1) throw new NotYet('one domain: the game runs in several');
        const [table] = tables;
        if (table === undefined) return null;
        /* read now, not from `row`: Mono may count the methods only as it makes the table */
        const slot =
            statics.kind === 'slot'
                ? statics.at
                : statics.methods + this.memory.int32(at + statics.methodCount) * POINTER_BYTES;
        const found = this.memory.pointer(table + slot);
        if (found === 0) return null;
        /* the answer is final: only for statics that are there */
        void this.memory.read(found, 1);
        return found;
    }
}
