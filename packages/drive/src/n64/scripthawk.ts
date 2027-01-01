/*
 * ScriptHawk game modules (github.com/Isotarge/ScriptHawk, MIT, `games/*.lua`) as address leads for
 * `mabel drive codes`. A module's `Game.Memory` table names a RAM address per release:
 *
 *     Memory = { -- Version order: USA N64, Europe N64
 *         map_index = {0x3F2D39, 0x3F2E29}, -- Byte
 *
 * Addresses are offsets into RDRAM, `nil` where a release lacks the value; the trailing comment,
 * when there is one, gives the type. Only the table is read: the module's Lua code (pointer
 * chains, version detection, flag lists) is not run.
 */

import { RAM_BASE, type Width } from '../common/find.js';
import { newCheat, type Cheat, type Lead } from '../common/cheats.js';
import { guard } from '@mabelguide/sdk';

/** One `Game.Memory` entry: an address per release. */
export interface HawkEntry {
    name: string;
    /** an RDRAM offset per release, in the module's version order; null where the release lacks it */
    addresses: Array<number | null>;
    /** the trailing comment, without `--` */
    note: string;
}

export interface HawkModule {
    /** the releases, in the order the table lists their addresses */
    versions: string[];
    entries: HawkEntry[];
}

const MEMORY = /\bMemory\s*=\s*\{/;
const ENTRY = /^(\w+)\s*=\s*\{([^{}]*)\},?\s*(?:--\s*(.*))?$/;
const NUMBER = /^(0x[0-9a-f]+|\d+)$/i;

export function isScriptHawk(text: string): boolean {
    return MEMORY.test(text);
}

/* the text between `Memory = {` and its closing brace */
function memoryBlock(text: string): string {
    const found = MEMORY.exec(text);
    guard(found, 'no ScriptHawk Memory table');
    const open = found.index + found[0].length - 1;
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
    }
    throw new Error('the ScriptHawk Memory table never closes');
}

/* `-- Version order: USA N64, Europe N64` or `-- 1 USA, 2 Europe, 3 Japan` */
function versionNames(header: string): string[] {
    const comment = /--\s*(.*)$/.exec(header)?.[1];
    if (!comment) return [];
    return comment
        .replace(/^version order:\s*/i, '')
        .split(',')
        .map(v => v.trim().replace(/^\d+\s+/, ''))
        .filter(v => v !== '');
}

function parseAddress(raw: string, line: string): number | null {
    const value = raw.trim();
    if (value === 'nil') return null;
    guard(NUMBER.test(value), `"${line}": ${value} isn't an address`);
    return Number(value);
}

/** A module's Memory table. Any line in it that isn't `name = {addresses}` throws. */
export function parseScriptHawk(text: string): HawkModule {
    const [first = '', ...rest] = memoryBlock(text).split(/\r?\n/);
    /* `Memory = { -- releases`, or an entry on the opening line, whose comment is its type */
    const opensWithEntry = !/^\s*(--|$)/.test(first);
    const header = opensWithEntry ? '' : first;
    const lines = opensWithEntry ? [first, ...rest] : rest;
    const entries = lines
        .map(l => l.trim())
        .filter(l => l !== '' && !l.startsWith('--'))
        .map(line => {
            const m = ENTRY.exec(line);
            guard(m?.[1] && m[2] !== undefined, `"${line}" isn't a ScriptHawk Memory entry`);
            const addresses = m[2]
                .split(',')
                .filter(a => a.trim() !== '')
                .map(a => parseAddress(a, line));
            return { name: m[1], addresses, note: m[3]?.trim() ?? '' };
        });
    guard(entries.length !== 0, 'the ScriptHawk Memory table names no address');
    const count = Math.max(...entries.map(e => e.addresses.length));
    const named = versionNames(header);
    guard(
        named.length <= 0 || named.length === count,
        `the Memory table's comment names ${named.length} releases (${named.join(', ')}) but its entries give up to ${count} addresses`,
    );
    const versions =
        named.length > 0 ? named : Array.from({ length: count }, (_, i) => String(i + 1));
    return { versions, entries };
}

type HawkType = { width: Width; read: 'float' } | { width: Width; read: 'int'; signed: boolean };

/* the type a trailing comment states: ScriptHawk writes "Byte", "u16_be", "s16", "Float", "Pointer" */
export function typeOf(note: string): HawkType | undefined {
    if (/\bfloat\b/i.test(note)) return { width: 4, read: 'float' };
    const signed = /\b(s(8|16|32)(_be)?|int)\b/i.test(note);
    if (/\b(byte|[us]8)\b/i.test(note)) return { width: 1, read: 'int', signed };
    if (/\b([us]16(_be)?|short|halfword)\b/i.test(note)) return { width: 2, read: 'int', signed };
    if (/\b([us]32(_be)?|word|pointer|int)\b/i.test(note)) return { width: 4, read: 'int', signed };
    return undefined;
}

/* how a lead reads its value: as the note's type says, or as an untyped unsigned int */
function leadFor(type: HawkType | undefined): Lead {
    if (type === undefined) return { kind: 'lead', read: 'int', signed: false, untyped: true };
    if (type.read === 'float') return { kind: 'lead', read: 'float' };
    return { kind: 'lead', read: 'int', signed: type.signed, untyped: false };
}

/** The release `version` names: its name, or else its position in the version order (from 1). */
export function versionIndex(module: HawkModule, version: string): number {
    /* by name first: a release named "1.0" is not the first release */
    const byName = module.versions.findIndex(v => v.toLowerCase() === version.toLowerCase());
    if (byName >= 0) return byName;
    const byNumber = Number(version);
    if (Number.isInteger(byNumber) && byNumber >= 1 && byNumber <= module.versions.length)
        return byNumber - 1;
    throw new Error(
        `this module's releases are ${module.versions.map((v, i) => `${i + 1} ${v}`).join(', ')}: --version ${version} is none of them`,
    );
}

/** One lead per entry the release has; an entry without the release, or without a stated type, says why. */
export function hawkCheats(module: HawkModule, version: string): Cheat[] {
    const index = versionIndex(module, version);
    return module.entries.map(entry => {
        const cheat = newCheat(entry.name);
        const offset = entry.addresses[index];
        const line = `${entry.name}${entry.note ? ` (${entry.note})` : ''}`;
        if (offset === undefined || offset === null) {
            cheat.skipped.push({ line, why: `no address for ${module.versions[index]}` });
            return cheat;
        }
        const type = typeOf(entry.note);
        const read = leadFor(type);
        const address = offset >= RAM_BASE ? offset : RAM_BASE + offset;
        cheat.targets.push({ ...read, line, address, width: type?.width ?? 4, value: null });
        return cheat;
    });
}

/*
 * A ScriptHawk flag list (`dk64_flags.lua`): `{byte=0x00, bit=6, name="Kong Unlocked: Diddy",
 * type="Kong", map=7},` per flag, each a bit at an offset into a flag block whose address the
 * module works out at run time (DK64: the save's EEPROM copy for the file in play). The block's
 * address is given by hand (`--flag-base`).
 */

export interface HawkFlag {
    byte: number;
    bit: number;
    name: string;
    type: string;
}

const FLAG_ENTRY = /^\{([^{}]*)\},?\s*(?:--.*)?$/;
const FLAG_FIELD = (field: string) =>
    new RegExp(`\\b${field}\\s*=\\s*(0x[0-9a-f]+|\\d+|"(?:[^"\\\\]|\\\\.)*")`, 'i');
const BITS_PER_BYTE = 8;

export function isHawkFlags(text: string): boolean {
    return !isScriptHawk(text) && /\{\s*byte\s*=/.test(text);
}

function flagField(body: string, field: string, line: string): string {
    const value = FLAG_FIELD(field).exec(body)?.[1];
    guard(value !== undefined, `"${line}" has no ${field}`);
    return value.startsWith('"') ? value.slice(1, -1).replace(/\\(.)/g, '$1') : value;
}

/** A flag list's entries, one `{byte=…, bit=…, name=…}` per line: any other line naming a flag throws. */
export function parseHawkFlags(text: string): HawkFlag[] {
    const flags = text
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => !l.startsWith('--') && (l.startsWith('{') || /\bbyte\s*=/.test(l)))
        .map(line => {
            const body = FLAG_ENTRY.exec(line)?.[1];
            guard(body !== undefined, `"${line}" isn't a ScriptHawk flag`);
            const bit = Number(flagField(body, 'bit', line));
            guard(
                Number.isInteger(bit) && !(bit < 0) && !(bit >= BITS_PER_BYTE),
                `"${line}": bit ${bit} isn't 0 to 7`,
            );
            const byte = Number(flagField(body, 'byte', line));
            guard(Number.isInteger(byte) && !(byte < 0), `"${line}": byte ${byte} isn't an offset`);
            return {
                byte,
                bit,
                name: flagField(body, 'name', line),
                type: FLAG_FIELD('type').test(body) ? flagField(body, 'type', line) : '',
            };
        });
    guard(flags.length !== 0, 'the ScriptHawk flag list names no flag');
    return flags;
}

/** One lead per flag: its bit in the byte at `base` + its offset. */
export function flagCheats(flags: readonly HawkFlag[], base: number): Cheat[] {
    return flags.map(flag => {
        const cheat = newCheat(flag.type ? `${flag.type}: ${flag.name}` : flag.name);
        const offset = `+0x${flag.byte.toString(16).toUpperCase()} bit ${flag.bit}`;
        cheat.targets.push({
            kind: 'lead',
            read: 'flag',
            line: offset,
            address: base + flag.byte,
            width: 1,
            value: null,
            bit: flag.bit,
        });
        return cheat;
    });
}
