import type { LoadedModule } from '../../memory.js';
import type { MonoLayout } from '../mono-layouts.js';
import type { MonoProcess } from '../mono-memory.js';

/*
 * A made-up game on Mono, for tests: memory laid out by a `MonoLayout`, with classes in every state
 * Mono leaves them in. Holds nothing of any real game.
 */

const PAGE = 4096;
const LIBRARY = 0x7f00_0000_0000;
const STATIC = 0x10;
const CONSTANT = 0x40;
/* so that a place counted from it isn't the place without it */
const METHODS = 5;
/* Mono's kinds of class that aren't a generic instance */
const ORDINARY = 1;
const GENERIC = 2;

export interface FakeField {
    name: string;
    offset: number;
    static?: boolean;
    constant?: boolean;
    /** a static Mono marks as per-thread when it sets the class up */
    perThread?: boolean;
}

export interface FakeClass {
    name: string;
    namespace?: string;
    fields?: readonly FakeField[];
    parent?: number;
    nestedIn?: number;
    /** the generic class this one is an instance of: Mono lists none of those */
    madeFrom?: number;
    /** false for one Mono lists but hasn't laid out: a field count and no fields yet */
    finished?: boolean;
    /** false for one whose statics the game hasn't set up */
    setUp?: boolean;
    /** true for one Mono has made but not listed yet: `list` lists it later */
    unlisted?: boolean;
}

export class FakeMono implements MonoProcess {
    /** the program's */
    buildId: string | null = 'ee'.repeat(20);
    private readonly pages = new Map<number, Uint8Array>();
    private next = 0x1000_0000;
    /** every read so far, in order */
    readonly reads: number[] = [];
    refreshes = 0;
    /** runs before read number `n` (from 0); true makes that read fail */
    beforeRead: (n: number, at: number) => boolean = () => false;
    modules = new Map<string, LoadedModule>();
    /** libraries whose build can't be read at the next look */
    readonly unreadBuilds = new Set<string>();
    private readonly perThread = new Map<number, number[]>();
    /** each class's statics, by the class's address */
    readonly staticsAt = new Map<number, number>();

    constructor(readonly layout: MonoLayout) {
        this.modules.set(layout.library, {
            base: BigInt(LIBRARY),
            build:
                layout.identity.file === layout.library
                    ? { kind: 'id', id: layout.identity.buildId }
                    : { kind: 'none' },
        });
        this.write(LIBRARY + layout.assemblyList, 0, 8);
    }

    findModule(name: string): LoadedModule | null {
        const module = this.modules.get(name);
        if (!module) return null;
        const isUnread = this.unreadBuilds.delete(name);
        return isUnread ? { ...module, build: { kind: 'unreadable' } } : module;
    }

    refreshMappings(): void {
        this.refreshes++;
    }

    read(address: bigint, byteLength: number): Uint8Array | null {
        const at = Number(address);
        const failed = this.beforeRead(this.reads.length, at);
        this.reads.push(at);
        if (failed) return null;
        const out = new Uint8Array(byteLength);
        for (let i = 0; i < byteLength; i++) {
            const page = this.pages.get(Math.floor((at + i) / PAGE));
            if (!page) return null;
            out[i] = page[(at + i) % PAGE] ?? 0;
        }
        return out;
    }

    alloc(bytes: number): number {
        const at = this.next;
        this.next += Math.ceil(bytes / 16) * 16;
        for (let p = Math.floor(at / PAGE); p <= Math.floor((this.next - 1) / PAGE); p++)
            if (!this.pages.has(p)) this.pages.set(p, new Uint8Array(PAGE));
        return at;
    }

    /** Writes `value` as `bytes` little-endian bytes, negative ones too. */
    write(at: number, value: number, bytes: number): void {
        let left = BigInt.asUintN(bytes * 8, BigInt(value));
        for (let i = 0; i < bytes; i++) {
            const p = Math.floor((at + i) / PAGE);
            const page = this.pages.get(p) ?? new Uint8Array(PAGE);
            this.pages.set(p, page);
            page[(at + i) % PAGE] = Number(left & 0xffn);
            left >>= 8n;
        }
    }

    pointer(at: number): number {
        let value = 0n;
        for (let i = 7; i >= 0; i--)
            value =
                (value << 8n) |
                BigInt(this.pages.get(Math.floor((at + i) / PAGE))?.[(at + i) % PAGE] ?? 0);
        return Number(value);
    }

    text(text: string): number {
        const at = this.alloc(text.length + 1);
        [...text].forEach((c, i) => this.write(at + i, c.charCodeAt(0), 1));
        return at;
    }

    /** Loads an assembly, with room for `rows` rows of classes; its image. */
    assembly(name: string, rows = 7): number {
        const { assembly, assemblyList } = this.layout;
        const image = this.alloc(0x500);
        this.table(image, rows);
        const at = this.alloc(0x100);
        this.write(at + assembly.name, this.text(name), 8);
        this.write(at + assembly.image, image, 8);
        const link = this.alloc(16);
        this.write(link, at, 8);
        this.write(link + 8, this.pointer(LIBRARY + assemblyList), 8);
        this.write(LIBRARY + assemblyList, link, 8);
        return image;
    }

    private table(image: number, rows: number): void {
        const { size, rows: at } = this.layout.classTable;
        this.write(image + size, rows, 4);
        this.write(image + at, this.alloc(rows * 8), 8);
    }

    private rowCount(image: number): number {
        return this.pointer(image + this.layout.classTable.size) % 2 ** 32;
    }

    private rowAt(image: number, cls: number): number {
        /* any spread will do: Mono's is by the class's token */
        const row = Math.floor(cls / 16) % this.rowCount(image);
        return this.pointer(image + this.layout.classTable.rows) + row * 8;
    }

    /** Lists a class, as Mono does at its first use; its address. */
    cls(image: number, c: FakeClass): number {
        const { cls } = this.layout;
        const at = this.alloc(cls.bytes);
        this.write(at + cls.image, image, 8);
        this.write(at + cls.parent, c.parent ?? 0, 8);
        this.write(at + cls.nestedIn, c.nestedIn ?? 0, 8);
        this.write(at + cls.name, this.text(c.name), 8);
        this.write(at + cls.namespace, this.text(c.namespace ?? ''), 8);
        this.write(at + cls.fieldCount, c.fields?.length ?? 0, 4);
        if (cls.genericInstance !== null)
            this.write(
                at + cls.genericInstance.kindAt,
                c.name.includes('`') ? GENERIC : ORDINARY,
                1,
            );
        if (c.madeFrom !== undefined) this.makeInstance(at, c.madeFrom);
        if (c.finished !== false) this.finish(at, c.fields ?? []);
        if (c.setUp !== false && c.finished !== false) this.setUp(at);
        if (c.madeFrom === undefined && !c.unlisted) this.list(image, at);
        return at;
    }

    /* what a generic instance has where another class keeps its field count is some other object's */
    private makeInstance(cls: number, definition: number): void {
        const { fieldCount, genericInstance } = this.layout.cls;
        if (genericInstance === null) return;
        const description = this.alloc(16);
        this.write(description + genericInstance.definition, definition, 8);
        this.write(cls + genericInstance.madeFrom, description, 8);
        this.write(cls + genericInstance.kindAt, genericInstance.kind, 1);
        this.write(cls + fieldCount, 1, 4);
    }

    /** Lists a class made `unlisted`. */
    list(image: number, cls: number): void {
        const row = this.rowAt(image, cls);
        this.write(cls + this.layout.cls.nextInRow, this.pointer(row), 8);
        this.write(row, cls, 8);
    }

    /** Lays a listed class out and says so. */
    finish(cls: number, fields: readonly FakeField[]): void {
        const { field, typeAttributes, cls: at } = this.layout;
        if (fields.length > 0) {
            const table = this.alloc(fields.length * field.bytes);
            fields.forEach((f, i) => {
                const type = this.alloc(16);
                const attributes = (f.static ? STATIC : 0) | (f.constant ? CONSTANT : 0);
                this.write(type + typeAttributes, attributes, 2);
                this.write(table + i * field.bytes + field.type, type, 8);
                this.write(table + i * field.bytes + field.name, this.text(f.name), 8);
                this.write(table + i * field.bytes + field.offset, f.offset, 4);
            });
            this.write(cls + at.fields, table, 8);
            this.perThread.set(
                cls,
                fields.flatMap((f, i) =>
                    f.perThread ? [table + i * field.bytes + field.offset] : [],
                ),
            );
        }
        this.write(cls + at.finished.at, at.finished.bit, 1);
    }

    /* a method table's methods, counted in the class only now; how far the table's statics are */
    private makeMethods(cls: number, table: number): number {
        const { statics } = this.layout;
        if (statics.kind === 'slot') return statics.at;
        this.write(cls + statics.methodCount, METHODS, 4);
        for (let i = 0; i < METHODS; i++)
            this.write(table + statics.methods + i * 8, this.alloc(16), 8);
        return statics.methods + METHODS * 8;
    }

    /** Gives a class its statics, in the first of `domains` domains (or in each of `inEach`). */
    setUp(cls: number, { domains = 2, inEach = false } = {}): void {
        const { runtimeInfo, cls: at } = this.layout;
        const info = this.alloc(runtimeInfo.tables + domains * 8);
        this.write(info + runtimeInfo.lastDomain, domains - 1, 2);
        const data = this.alloc(0x100);
        this.staticsAt.set(cls, data);
        for (const offset of this.perThread.get(cls) ?? []) this.write(offset, -1, 4);
        for (let d = 0; d < (inEach ? domains : 1); d++) {
            const table = this.alloc(0x200);
            this.write(table + this.makeMethods(cls, table), data, 8);
            this.write(info + runtimeInfo.tables + d * 8, table, 8);
        }
        this.write(cls + at.runtimeInfo, info, 8);
    }

    /** Moves an image's classes to a new table of `rows` rows, wrecking the old one, or (as freed
     * memory can) leaving it as it was. */
    rebuild(image: number, rows: number, isWrecked = true): void {
        const { cls, classTable } = this.layout;
        const old = this.pointer(image + classTable.rows);
        const listed: number[] = [];
        for (let i = 0; i < this.rowCount(image); i++) {
            for (
                let at = this.pointer(old + i * 8);
                at !== 0;
                at = this.pointer(at + cls.nextInRow)
            )
                listed.push(at);
            if (isWrecked) this.write(old + i * 8, 0xdead_0000, 8);
        }
        this.table(image, rows);
        for (const at of listed) this.list(image, at);
    }
}
