import { RAM_BASE, type Width } from './find.js';
import { newCheat, type Cheat, type CodeTarget, type Use } from './cheats.js';

/*
 * GameShark-style code lines, as the N64's and the PlayStation's devices both write them:
 * `TTAAAAAA VVVV`, a type byte, the low 24 bits of a guest address (0x80AAAAAA) and a value, with
 * `5000nnss vvvv` repeating the write on the next line. What each type byte means is the
 * console's (its `CodeDevice`: n64/gameshark.ts, psx/psx-gameshark.ts). Only the types that name
 * a RAM value are leads; the rest are listed as skipped, and an unknown type throws: guessing what
 * it names would make a wrong lead. docs/emulator-driving.md, "Leads from cheat codes".
 */

/** What one line type does with its address, and how wide a value it touches. */
export type LineType = Use & { width: Width };

/** A console's cheat device: what each type byte means. */
export interface CodeDevice {
    /** the types that name a RAM value */
    ramTypes: ReadonlyMap<number, LineType>;
    /** the types that name none, with why */
    skippedTypes: ReadonlyMap<number, string>;
    /** skipped types whose next line belongs to them (skipped with them) */
    skipsNext?: ReadonlySet<number>;
    /** what the write lines a repeater may repeat are called, for its error ("80/81") */
    writeTypes: string;
}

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
function expandRepeater(
    device: CodeDevice,
    head: RawLine,
    base: RawLine | undefined,
): CodeTarget[] {
    const type = base ? device.ramTypes.get(base.type) : undefined;
    if (!base || type?.kind !== 'write')
        throw new Error(
            `"${head.text}" (a repeater) isn't followed by an ${device.writeTypes} write`,
        );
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
function readCode(
    device: CodeDevice,
    line: RawLine,
    next: string | undefined,
): CodeTarget[] | { skip: string } {
    if (line.type === REPEATER) return expandRepeater(device, line, rawLine(next ?? ''));
    const type = device.ramTypes.get(line.type);
    if (type) return [targetOf(line, type)];
    const why = device.skippedTypes.get(line.type);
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
export function addDeviceLine(
    device: CodeDevice,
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
    const read = readCode(device, line, next);
    if (!('skip' in read)) {
        cheat.targets.push(...read);
        return { took: line.type === REPEATER ? 2 : 1 };
    }
    cheat.skipped.push({ line: text, why: read.skip });
    if (!device.skipsNext?.has(line.type)) return { took: 1 };
    if (next === undefined || !rawLine(next))
        throw new Error(`"${text}" isn't followed by the code line it needs`);
    cheat.skipped.push({ line: next, why: `part of ${text}` });
    return { took: 2 };
}

/**
 * A cheat list as code databases print it: a name line, then its code lines. Blank lines and
 * lines starting with `#` are ignored; a code line before any name is filed under "(unnamed)".
 */
export function parseDeviceList(device: CodeDevice, text: string): Cheat[] {
    const cheats: Cheat[] = [];
    const lines = text.split(/\r?\n/).map(l => l.trim());
    for (let i = 0; i < lines.length;) {
        const text = lines[i] ?? '';
        if (text === '' || text.startsWith('#')) {
            i++;
            continue;
        }
        const current = cheats.at(-1) ?? newCheat('(unnamed)');
        const filed = addDeviceLine(device, current, text, lines[i + 1]);
        if (filed && cheats.length === 0) cheats.push(current);
        if (!filed) cheats.push(newCheat(text));
        i += filed?.took ?? 1;
    }
    return cheats;
}
