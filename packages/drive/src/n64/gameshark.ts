/*
 * N64 GameShark / Action Replay codes as address leads for `gameslate drive codes`. A code line is
 * `TTAAAAAA VVVV`: a type byte, the low 24 bits of a guest address (0x80AAAAAA), and a value. Only
 * the types that name a RAM value are leads; enablers and boot patches are listed as skipped.
 * docs/emulator-driving.md, "Leads from cheat codes", has the method.
 */

import { RAM_BASE, type Width } from '../common/find.js';

type Compare = '==' | '!=';

/** How a code type uses its address. */
type Use = { kind: 'write' | 'button-write' } | { kind: 'condition'; compare: Compare } | Lead;

/**
 * A named address with no code behind it (a ScriptHawk module's Memory table or flag list,
 * scripthawk.ts), read as the module states: an integer of its sign (u32 when `untyped`, the
 * module stating no type), a float, or one bit of a flag byte.
 */
export type Lead =
    | { kind: 'lead'; read: 'int'; signed: boolean; untyped: boolean }
    | { kind: 'lead'; read: 'float' }
    | { kind: 'lead'; read: 'flag'; bit: number };

/** One RAM value a code names. */
export type CodeTarget = Use & {
    /** the code's line as written (the base line, for an expanded repeater) */
    line: string;
    address: number;
    width: Width;
    /** what the code writes, or compares with; `null` for a placeholder (`00??`, `00XX`) the player fills in */
    value: number | null;
    /**
     * The value as the list wrote it, when an 8-bit code carries more than a byte (Doom 64 1.1's
     * `8006338F FFFF`): the device writes the low byte, and the field may be wider.
     */
    listed?: number;
};

/** One cheat from a list: its name and the RAM values its lines name. */
export interface Cheat {
    label: string;
    targets: CodeTarget[];
    /** lines that name no RAM value, with why */
    skipped: Array<{ line: string; why: string }>;
    /** what a placeholder's values mean, where the list names them (Project64's `00 Off`) */
    options: Array<{ value: number; label: string }>;
}

export function newCheat(label: string): Cheat {
    return { label, targets: [], skipped: [], options: [] };
}

type LineType = Use & { width: Width };

/* 0xA0/0xA1 write through KSEG1 (uncached); the same RAM as 0x80 */
const RAM_TYPES: ReadonlyMap<number, LineType> = new Map<number, LineType>([
    [0x80, { kind: 'write', width: 1 }],
    [0x81, { kind: 'write', width: 2 }],
    [0xa0, { kind: 'write', width: 1 }],
    [0xa1, { kind: 'write', width: 2 }],
    [0x88, { kind: 'button-write', width: 1 }],
    [0x89, { kind: 'button-write', width: 2 }],
    [0xd0, { kind: 'condition', width: 1, compare: '==' }],
    [0xd1, { kind: 'condition', width: 2, compare: '==' }],
    [0xd2, { kind: 'condition', width: 1, compare: '!=' }],
    [0xd3, { kind: 'condition', width: 2, compare: '!=' }],
]);

const SKIPPED_TYPES: ReadonlyMap<number, string> = new Map([
    [0xde, "an enabler (the game's entry point), not data"],
    [0xf0, 'a write before boot (usually a code patch)'],
    [0xf1, 'a write before boot (usually a code patch)'],
    [0xee, 'an enabler (Expansion Pak off), not data'],
    [0xff, "an enabler (the GameShark's own store), not data"],
    [0xcc, 'an enabler (exception handler), not data'],
]);

const REPEATER = 0x50;
const CODE_LINE = /^([0-9A-Fa-f]{2})([0-9A-Fa-f]{6})[\s:]+([0-9A-Fa-f?Xx]{4})$/;
const PLACEHOLDER = /[?Xx]/;
/*
 * Seven hex characters, one a digit, open the line: meant as a code (a typo such as
 * `8012345 0001` or `81123456-0001`), not a name. Names made of hex letters ("Add", "Dead Face")
 * or short numbers ("99") stay names.
 */
const CODE_LIKE = /^(?=[A-Fa-f]*[0-9])[0-9A-Fa-f]{7}/;

interface RawLine {
    text: string;
    type: number;
    address: number;
    value: number | null;
}

function rawLine(text: string): RawLine | undefined {
    const m = CODE_LINE.exec(text);
    if (!m?.[1] || !m[2] || !m[3]) return undefined;
    return {
        text,
        type: parseInt(m[1], 16),
        address: RAM_BASE + parseInt(m[2], 16),
        value: PLACEHOLDER.test(m[3]) ? null : parseInt(m[3], 16),
    };
}

const BYTE_MAX = 0xff;

function targetOf(line: RawLine, type: LineType): CodeTarget {
    if (type.width === 2 && line.address % 2 !== 0)
        throw new Error(`"${line.text}" is a 16-bit code at an odd address`);
    const target = { ...type, line: line.text, address: line.address, value: line.value };
    if (type.width === 1 && line.value !== null && line.value > BYTE_MAX)
        return { ...target, value: line.value & BYTE_MAX, listed: line.value };
    return target;
}

/**
 * `5000nnss vvvv` then a write line: nn writes, the address stepping by ss bytes and the value by
 * vvvv, kept to the write's width as the device writes it ("have all items" codes fill arrays).
 */
function expandRepeater(head: RawLine, base: RawLine | undefined): CodeTarget[] {
    const type = base ? RAM_TYPES.get(base.type) : undefined;
    if (!base || type?.kind !== 'write')
        throw new Error(`"${head.text}" (a repeater) isn't followed by an 80/81 write`);
    const step = head.value;
    const baseValue = base.value;
    if (step === null || baseValue === null)
        throw new Error(`"${head.text}" repeats a placeholder value: fill it in first`);
    const count = (head.address >> 8) & 0xff;
    if (count === 0) throw new Error(`"${head.text}" (a repeater) repeats 0 times`);
    const stride = head.address & 0xff;
    const mask = type.width === 1 ? 0xff : 0xffff;
    return Array.from({ length: count }, (_, i) =>
        targetOf(
            { ...base, address: base.address + i * stride, value: (baseValue + i * step) & mask },
            type,
        ),
    );
}

/** What one code line names: RAM targets, or a reason it names none. */
function readCode(line: RawLine, next: string | undefined): CodeTarget[] | { skip: string } {
    if (line.type === REPEATER) return expandRepeater(line, rawLine(next ?? ''));
    const type = RAM_TYPES.get(line.type);
    if (type) return [targetOf(line, type)];
    const why = SKIPPED_TYPES.get(line.type);
    if (!why)
        throw new Error(
            `"${line.text}": code type ${line.type.toString(16).toUpperCase()} is not one this reads`,
        );
    return { skip: why };
}

/**
 * Files one line into `cheat` if it is a code line; `undefined` when it isn't one (a name, say).
 * A line meant as a code but malformed throws. A repeater also takes the next line, which the
 * result's `took` counts.
 */
export function addCodeLine(
    cheat: Cheat,
    text: string,
    next: string | undefined,
): { took: number } | undefined {
    const line = rawLine(text);
    if (!line) {
        if (CODE_LIKE.test(text))
            throw new Error(`"${text}" isn't a code line (8 hex digits, then 4)`);
        return undefined;
    }
    const read = readCode(line, next);
    if ('skip' in read) cheat.skipped.push({ line: text, why: read.skip });
    else cheat.targets.push(...read);
    return { took: line.type === REPEATER ? 2 : 1 };
}

/**
 * A cheat list as code databases print it: a name line, then its code lines. Blank lines and
 * lines starting with `#` are ignored; a code line before any name is filed under "(unnamed)".
 * A line of an unknown type throws: guessing what it names would make a wrong lead.
 */
export function parseCheats(text: string): Cheat[] {
    const cheats: Cheat[] = [];
    const lines = text.split(/\r?\n/).map(l => l.trim());
    for (let i = 0; i < lines.length;) {
        const text = lines[i] ?? '';
        if (text === '' || text.startsWith('#')) {
            i++;
            continue;
        }
        const current = cheats.at(-1) ?? newCheat('(unnamed)');
        const filed = addCodeLine(current, text, lines[i + 1]);
        if (filed && cheats.length === 0) cheats.push(current);
        if (!filed) cheats.push(newCheat(text));
        i += filed?.took ?? 1;
    }
    return cheats;
}
