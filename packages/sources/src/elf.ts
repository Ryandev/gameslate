import { withBinaryFile, type BinaryReader } from './binary-file.js';

export interface ElfSymbol {
    value: bigint;
    size: number;
}

export interface ElfBinaryInfo {
    isPie: boolean;
    buildId: string | null;
    symbols: Map<string, ElfSymbol>;
}

const SHT_SYMTAB = 2;
const SHT_STRTAB = 3;
const SHT_NOTE = 7;
const SHT_DYNSYM = 11;
const ET_DYN = 3;
const NT_GNU_BUILD_ID = 3;
const APPIMAGE_HEAD_BYTES = 11;
const ELF_HEADER_BYTES = 64;
const SECTION_HEADER_MIN_BYTES = 64;
const SYMBOL_MIN_BYTES = 24;

interface SectionHeader {
    name: number;
    type: number;
    offset: number;
    size: number;
    link: number;
    entsize: number;
}

const isElf64Le = (h: Buffer) =>
    h[0] === 0x7f && h[1] === 0x45 && h[2] === 0x4c && h[3] === 0x46 && h[4] === 2 && h[5] === 1;

function cString(buf: Buffer, offset: number): string {
    if (offset < 0 || offset >= buf.length) return '';
    const end = buf.indexOf(0, offset);
    return buf.toString('utf8', offset, end === -1 ? buf.length : end);
}

/* A note's sizes round up to 4. Not by bits: those are signed, so a size near 2^32 in a running
 * game's memory came out negative and the walk went round for ever. */
const padded = (bytes: number): number => Math.ceil(bytes / 4) * 4;

/** The GNU build id in an SHT_NOTE section, if it holds one. */
export function buildIdFromNotes(notes: Buffer): string | null {
    let pos = 0;
    while (pos + 12 <= notes.length) {
        const namesz = notes.readUInt32LE(pos);
        const descsz = notes.readUInt32LE(pos + 4);
        const type = notes.readUInt32LE(pos + 8);
        const namePos = pos + 12;
        const descPos = namePos + padded(namesz);
        if (descPos + descsz > notes.length) return null;
        const owner = notes.toString('utf8', namePos, namePos + Math.max(0, namesz - 1));
        if (owner === 'GNU' && type === NT_GNU_BUILD_ID && descsz > 0) {
            return notes.subarray(descPos, descPos + descsz).toString('hex');
        }
        pos = descPos + padded(descsz);
    }
    return null;
}

const PT_NOTE = 4;
const PROGRAM_HEADER_BYTES = 56;
const MOST_PROGRAM_HEADERS = 64;
const MOST_NOTE_BYTES = 4096;

/** What a loaded library says of its build: `unreadable` may be read on another look, `none` won't. */
export type LoadedBuild =
    | { readonly kind: 'id'; readonly id: string }
    | { readonly kind: 'none' }
    | { readonly kind: 'unreadable' };

/** The build id of a library as it is loaded, read through `read` (offsets from its base): from its
 * program headers, since its section table isn't loaded. */
export function mappedElfBuildId(
    read: (at: number, byteLength: number) => Buffer | null,
): LoadedBuild {
    const h = read(0, ELF_HEADER_BYTES);
    if (!h) return { kind: 'unreadable' };
    if (!isElf64Le(h)) return { kind: 'none' };
    const count = h.readUInt16LE(56);
    if (h.readUInt16LE(54) !== PROGRAM_HEADER_BYTES || count === 0 || count > MOST_PROGRAM_HEADERS)
        return { kind: 'none' };
    const headers = read(Number(h.readBigUInt64LE(32)), count * PROGRAM_HEADER_BYTES);
    if (!headers) return { kind: 'unreadable' };
    let isUnread = false;
    for (let from = 0; from < headers.length; from += PROGRAM_HEADER_BYTES) {
        if (headers.readUInt32LE(from) !== PT_NOTE) continue;
        const bytes = Number(headers.readBigUInt64LE(from + 40));
        if (bytes === 0 || bytes > MOST_NOTE_BYTES) continue;
        const notes = read(Number(headers.readBigUInt64LE(from + 16)), bytes);
        if (!notes) isUnread = true;
        const id = notes && buildIdFromNotes(notes);
        if (id) return { kind: 'id', id };
    }
    return { kind: isUnread ? 'unreadable' : 'none' };
}

/** Named, non-zero symbols from a .symtab/.dynsym section and its string table. */
export function symbolsFromTable(
    table: Buffer,
    strings: Buffer,
    entsize: number,
    into: Map<string, ElfSymbol>,
): void {
    const count = Math.floor(table.length / entsize);
    for (let s = 0; s < count; s++) {
        const off = s * entsize;
        const nameOffset = table.readUInt32LE(off);
        const value = table.readBigUInt64LE(off + 8);
        if (nameOffset === 0 || value === 0n) continue;
        const name = cString(strings, nameOffset);
        if (name) into.set(name, { value, size: Number(table.readBigUInt64LE(off + 16)) });
    }
}

class SectionTable {
    private readonly table: Buffer;

    constructor(
        private readonly r: BinaryReader,
        offset: number,
        private readonly entsize: number,
        readonly count: number,
    ) {
        this.table = r.read(offset, entsize * count);
    }

    header(idx: number): SectionHeader {
        const base = idx * this.entsize;
        const t = this.table;
        return {
            name: t.readUInt32LE(base),
            type: t.readUInt32LE(base + 4),
            offset: Number(t.readBigUInt64LE(base + 24)),
            size: Number(t.readBigUInt64LE(base + 32)),
            link: t.readUInt32LE(base + 40),
            entsize: Number(t.readBigUInt64LE(base + 56)),
        };
    }

    contents(sh: SectionHeader): Buffer {
        return this.r.read(sh.offset, sh.size);
    }
}

/* The named build-id note wins; any other note is only a fallback while none is found. */
function noteBuildId(
    sections: SectionTable,
    sh: SectionHeader,
    name: string,
    found: string | null,
) {
    const candidate =
        sh.type === SHT_NOTE &&
        (name === '.note.gnu.build-id' || found === null) &&
        sh.size > 16 &&
        sh.size < 4096;
    return candidate ? buildIdFromNotes(sections.contents(sh)) : null;
}

function addSymbols(sections: SectionTable, sh: SectionHeader, into: Map<string, ElfSymbol>) {
    const isSymbolTable = sh.type === SHT_SYMTAB || sh.type === SHT_DYNSYM;
    if (!isSymbolTable || sh.entsize < SYMBOL_MIN_BYTES || sh.link >= sections.count) return;
    const strings = sections.header(sh.link);
    if (strings.type !== SHT_STRTAB || strings.size === 0 || sh.size === 0) return;
    symbolsFromTable(sections.contents(sh), sections.contents(strings), sh.entsize, into);
}

/** An ELF64 file's header and section table, read without any section's contents. */
interface ElfLayout {
    isPie: boolean;
    sections: SectionTable | null;
    nameTable: Buffer;
}

function readLayout(r: BinaryReader): ElfLayout | null {
    const h = r.readAtLeast(0, ELF_HEADER_BYTES, ELF_HEADER_BYTES);
    if (!h || !isElf64Le(h)) return null;
    const isPie = h.readUInt16LE(16) === ET_DYN;
    const shoff = Number(h.readBigUInt64LE(40));
    const shentsize = h.readUInt16LE(58);
    const shnum = h.readUInt16LE(60);
    if (shoff === 0 || shnum === 0 || shentsize < SECTION_HEADER_MIN_BYTES) {
        return { isPie, sections: null, nameTable: Buffer.alloc(0) };
    }
    const sections = new SectionTable(r, shoff, shentsize, shnum);
    const names = sections.header(h.readUInt16LE(62));
    const nameTable = names.size > 0 ? sections.contents(names) : Buffer.alloc(0);
    return { isPie, sections, nameTable };
}

function buildIdOf({ sections, nameTable }: ElfLayout): string | null {
    if (!sections) return null;
    let buildId: string | null = null;
    for (let i = 0; i < sections.count; i++) {
        const sh = sections.header(i);
        buildId = noteBuildId(sections, sh, cString(nameTable, sh.name), buildId) ?? buildId;
    }
    return buildId;
}

function parseElf(r: BinaryReader): ElfBinaryInfo | null {
    const layout = readLayout(r);
    if (!layout) return null;
    const symbols = new Map<string, ElfSymbol>();
    const { sections } = layout;
    for (let i = 0; sections && i < sections.count; i++) {
        addSymbols(sections, sections.header(i), symbols);
    }
    return { isPie: layout.isPie, buildId: buildIdOf(layout), symbols };
}

/**
 * The GNU build id alone: the header, the section table and the notes, never a symbol table.
 * Identifying a process needs only this, and a symbol table is megabytes (node's: 130,000
 * symbols, about 0.35 s to parse), read synchronously on the daemon's event loop. A file whose
 * symbol table is corrupt still has a build id here, where `parseElfFile` gives null: attaching
 * to it (`memory.ts`) still refuses.
 */
export function elfBuildId(r: BinaryReader): string | null {
    const layout = readLayout(r);
    return layout ? buildIdOf(layout) : null;
}

/** `elfBuildId` of a file; null for a file that isn't ELF64 or can't be read. */
export function readElfBuildId(exePath: string): string | null {
    return withBinaryFile(exePath, elfBuildId);
}

/** Whether a file is an AppImage: an ELF program with the format's mark, "AI" and its type, in the
 * header's spare bytes. */
export function isAppImage(file: string): boolean {
    const mark = withBinaryFile(file, reader =>
        reader.readAtLeast(0, APPIMAGE_HEAD_BYTES, APPIMAGE_HEAD_BYTES),
    );
    if (!mark) return false;
    const type = mark[10];
    return (
        mark.toString('latin1', 0, 4) === '\x7fELF' &&
        mark.toString('latin1', 8, 10) === 'AI' &&
        (type === 1 || type === 2)
    );
}

/**
 * Pure TypeScript 64-bit ELF header/section parser.
 * Extracts `.note.gnu.build-id` and both `.symtab` and `.dynsym` symbols
 * directly from `/proc/<pid>/exe` (including inside AppImage FUSE mounts).
 */
export function parseElfFile(exePath: string): ElfBinaryInfo | null {
    return withBinaryFile(exePath, parseElf);
}
