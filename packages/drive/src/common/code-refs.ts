/*
 * Which functions of a decomp's build load or store a RAM address, from `objdump -d` of its
 * linked ELF. MIPS forms a global's address in two halves (`lui at, 0x8010` then
 * `lw t6, -30256(at)` reads 0x800F89D0), so this follows each register's known value through a
 * function, in order. It ignores branches, so treat a hit as a lead to read in the asm, not proof.
 */

/** A load, store or address formed (`addiu`) at a known address. */
export interface CodeRef {
    function: string;
    /** the instruction's own address */
    at: number;
    op: string;
    address: number;
    /** bytes the op touches; 0 for an address formed but not dereferenced */
    width: number;
    /** the base register also had an unknown index added (an array's element 0 is `address`) */
    indexed: boolean;
}

/* prettier-ignore */
const ACCESS_WIDTH: Readonly<Record<string, number>> = {
    lb: 1, lbu: 1, sb: 1,
    lh: 2, lhu: 2, sh: 2,
    lw: 4, sw: 4, lwc1: 4, swc1: 4, lwl: 4, lwr: 4, swl: 4, swr: 4,
    ld: 8, sd: 8, ldc1: 8, sdc1: 8,
};

const STORES = new Set(['sb', 'sh', 'sw', 'swc1', 'swl', 'swr', 'sd', 'sdc1']);
/* a call leaves only the callee-saved registers as they were */
const CALLEE_SAVED = new Set([
    's0',
    's1',
    's2',
    's3',
    's4',
    's5',
    's6',
    's7',
    's8',
    'fp',
    'sp',
    'gp',
]);
/* ops whose first operand is read, not written */
const NO_DEST = /^(b|j[^a]|jal|jr|s[bhwd]|sw[lrc]|sdc|mt|ctc|teq|tne|syscall|break|nop|sync|cache)/;

interface Known {
    value: number;
    indexed: boolean;
}

const u32 = (n: number) => n >>> 0;

function parseImmediate(text: string): number {
    return text.startsWith('0x') || text.startsWith('-0x')
        ? Number.parseInt(text, 16)
        : Number(text);
}

type Ref = Omit<CodeRef, 'function' | 'at'>;

/** A load or store: the address it touches when its base register is known. */
function accessRef(
    regs: Map<string, Known>,
    op: string,
    width: number,
    args: string[],
): Ref | null {
    const [dest = '', operand = ''] = args;
    const m = /^(-?(?:0x)?[0-9a-f]+)\((\w+)\)$/.exec(operand);
    const base = m?.[2] ? regs.get(m[2]) : undefined;
    if (!STORES.has(op)) regs.delete(dest);
    if (!m?.[1] || !base) return null;
    return { op, address: u32(base.value + parseImmediate(m[1])), width, indexed: base.indexed };
}

/** The value an op leaves in its destination register, when it's known. */
/* the one of two registers whose value is known; none when both or neither are */
function theOneKnown(first: Known | undefined, second: Known | undefined): Known | undefined {
    if (first && !second) return first;
    if (!first && second) return second;
    return undefined;
}

function knownResult(regs: Map<string, Known>, op: string, args: string[]): Known | undefined {
    const [, a = '', b = ''] = args;
    const from = regs.get(a);
    switch (op) {
        case 'lui':
            return { value: u32(parseImmediate(a) << 16), indexed: false };
        case 'addiu':
            return from && { value: u32(from.value + parseImmediate(b)), indexed: from.indexed };
        case 'ori':
            return from && { value: u32(from.value | parseImmediate(b)), indexed: from.indexed };
        case 'move':
            return from;
        case 'addu': {
            /* a known base plus an unknown index: an array */
            const other = regs.get(b);
            const known = theOneKnown(from, other);
            return known && { value: known.value, indexed: true };
        }
    }
    return undefined;
}

/** Follows one instruction's effect on the known registers; the reference it makes, if any. */
function step(regs: Map<string, Known>, op: string, args: string[]): Ref | null {
    const width = ACCESS_WIDTH[op];
    if (width !== undefined) return accessRef(regs, op, width, args);
    if (op === 'jal' || op === 'jalr' || op === 'bal') {
        for (const reg of [...regs.keys()]) if (!CALLEE_SAVED.has(reg)) regs.delete(reg);
        return null;
    }
    const dest = args[0] ?? '';
    const result = knownResult(regs, op, args);
    if (!result) {
        if (!NO_DEST.test(op)) regs.delete(dest);
        return null;
    }
    regs.set(dest, result);
    /* an address formed whole, such as a struct's base passed to a function */
    const formed = (op === 'addiu' || op === 'ori') && !result.indexed;
    return formed ? { op, address: result.value, width: 0, indexed: false } : null;
}

/** Every reference to a known address in `objdump -d` output of a linked MIPS ELF. */
export function codeRefsOf(disassembly: string): CodeRef[] {
    const refs: CodeRef[] = [];
    const regs = new Map<string, Known>();
    let fn = '';
    for (const line of disassembly.split('\n')) {
        const label = /^([0-9a-f]+) <(.+)>:$/.exec(line);
        if (label?.[2]) {
            /* a branch target's registers aren't known on entry; a local label stays in its function */
            regs.clear();
            if (!/^\.?L[0-9A-F]/.test(label[2])) fn = label[2];
            continue;
        }
        const insn = /^\s*([0-9a-f]+):\t(?:[0-9a-f]{8}\s+)?([a-z0-9.]+)\t?(.*)$/.exec(line);
        if (!insn?.[1] || !insn[2]) continue;
        const args = (insn[3] ?? '').split(',').map(s => s.trim());
        const ref = step(regs, insn[2], args);
        if (ref) refs.push({ function: fn, at: Number.parseInt(insn[1], 16), ...ref });
    }
    return refs;
}

/** References by the 4-byte words they touch, so looking up many candidates stays cheap. */
export type RefIndex = ReadonlyMap<number, readonly CodeRef[]>;

const WORD = 4;
const wordOf = (address: number) => address - (address % WORD);

export function indexRefs(refs: readonly CodeRef[]): RefIndex {
    const index = new Map<number, CodeRef[]>();
    for (const ref of refs) {
        const last = ref.address + Math.max(ref.width, 1) - 1;
        for (let word = wordOf(ref.address); word <= last; word += WORD) {
            const list = index.get(word) ?? [];
            list.push(ref);
            index.set(word, list);
        }
    }
    return index;
}

/** The references that touch any byte of [address, address + width), or form exactly `address`. */
export function refsTouching(index: RefIndex, address: number, width: number): CodeRef[] {
    const found = new Set<CodeRef>();
    for (let word = wordOf(address); word < address + width; word += WORD) {
        for (const r of index.get(word) ?? []) {
            const touches =
                r.width === 0
                    ? r.address === address
                    : r.address < address + width && address < r.address + r.width;
            if (touches) found.add(r);
        }
    }
    return [...found];
}

/** A data symbol from `objdump -t`. */
export interface DataSymbol {
    name: string;
    address: number;
    size: number;
}

/** The ELF's data symbols (functions and sections left out), by address. */
export function dataSymbolsOf(symbolTable: string): DataSymbol[] {
    const symbols: DataSymbol[] = [];
    for (const line of symbolTable.split('\n')) {
        const m = /^([0-9a-f]{8}) (.{7}) (\S+)\s+([0-9a-f]{8}) (\S+)$/.exec(line);
        if (!m?.[1] || !m[2] || !m[3] || !m[4] || !m[5]) continue;
        if (m[2].includes('F') || m[2].includes('d') || m[3] === '*ABS*' || m[3] === '*UND*')
            continue;
        symbols.push({
            name: m[5],
            address: Number.parseInt(m[1], 16),
            size: Number.parseInt(m[4], 16),
        });
    }
    return symbols.sort((x, y) => x.address - y.address);
}

/**
 * The symbol holding `address`, as `name+0xOFF`: the nearest sized symbol covering it, else the
 * nearest sizeless one below it (splat's `D_…` labels often have no size).
 */
export function symbolFor(symbols: readonly DataSymbol[], address: number): string | undefined {
    let covering: DataSymbol | undefined;
    let below: DataSymbol | undefined;
    for (const s of symbols) {
        if (s.address > address) break;
        if (s.size === 0) below = s;
        else if (address < s.address + s.size) covering = s;
    }
    const best = covering ?? below;
    if (!best) return undefined;
    const offset = address - best.address;
    return offset === 0 ? best.name : `${best.name}+0x${offset.toString(16).toUpperCase()}`;
}
