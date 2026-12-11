import { z } from 'zod';

/*
 * `gameslate drive find`: which RAM addresses move in step with an event, across a series of
 * snapshots (each the console's RAM from guest address 0x80000000, in its own byte order:
 * snapshot-series.ts). Two questions:
 * "this value read 10, 19, 30 at these snapshots" (values), and "it changed between A and B but
 * not between B and C" (changes). A candidate is an aligned 1, 2 or 4-byte value, as MIPS loads
 * them. docs/emulator-driving.md has the method.
 */

export const RAM_BASE = 0x80000000;

export type Width = 1 | 2 | 4;

/** How a snapshot's RAM reads: the platform id that made it (docs/platforms.md) and its byte
 * order; filed beside the RAM as ram.json (snapshot-series.ts). */
export const RamLayoutSchema = z
    .object({ platform: z.string().regex(/^[a-z0-9]+$/), byteOrder: z.enum(['big', 'little']) })
    .strict();
export type RamLayout = z.infer<typeof RamLayoutSchema>;

/** The console's RAM at one frame. */
export interface Snapshot {
    frame: number;
    ram: Buffer;
    layout: RamLayout;
}

export type Step = 'changed' | 'same';

/** One value per snapshot (`null`: any), or one step per pair of consecutive snapshots. */
export type FindQuery =
    | { kind: 'values'; values: ReadonlyArray<number | null> }
    | { kind: 'changes'; steps: ReadonlyArray<Step | null> };

/** How a candidate's bytes read: both readings agree when every value is small and positive. */
export type Signedness = 'unsigned' | 'signed' | 'either';

export interface Candidate {
    address: number;
    width: Width;
    sign: Signedness;
    /** The value at each queried snapshot, read with `sign` (unsigned for `either`). */
    values: number[];
    /** How many consecutive pairs of the whole series it differs between: timers and noise score high. */
    changes: number;
    /** Narrower values inside this one that match too (a small count's low bytes). */
    also: Array<{ address: number; width: Width }>;
}

/** A value's place in RAM: its offset from RAM_BASE and its width. */
interface Cell {
    offset: number;
    width: Width;
}

function readValue({ ram, layout }: Snapshot, { offset, width }: Cell, signed: boolean): number {
    if (width === 1) return signed ? ram.readInt8(offset) : ram.readUInt8(offset);
    if (layout.byteOrder === 'little') {
        if (width === 2) return signed ? ram.readInt16LE(offset) : ram.readUInt16LE(offset);
        return signed ? ram.readInt32LE(offset) : ram.readUInt32LE(offset);
    }
    if (width === 2) return signed ? ram.readInt16BE(offset) : ram.readUInt16BE(offset);
    return signed ? ram.readInt32BE(offset) : ram.readUInt32BE(offset);
}

function sameBytes(a: Buffer, b: Buffer, { offset, width }: Cell): boolean {
    for (let i = 0; i < width; i++) if (a[offset + i] !== b[offset + i]) return false;
    return true;
}

function matchesAll(
    at: readonly Snapshot[],
    values: ReadonlyArray<number | null>,
    cell: Cell,
    signed: boolean,
): boolean {
    for (let i = 0; i < at.length; i++) {
        const want = values[i];
        const snap = at[i];
        if (want === null || want === undefined || !snap) continue;
        if (readValue(snap, cell, signed) !== want) return false;
    }
    return true;
}

function signOfMatch(
    at: readonly Snapshot[],
    values: ReadonlyArray<number | null>,
    cell: Cell,
): Signedness | null {
    const unsigned = matchesAll(at, values, cell, false);
    const signed = matchesAll(at, values, cell, true);
    if (unsigned && signed) return 'either';
    if (unsigned) return 'unsigned';
    return signed ? 'signed' : null;
}

function stepsMatch(
    at: readonly Snapshot[],
    steps: ReadonlyArray<Step | null>,
    cell: Cell,
): boolean {
    for (let i = 0; i < steps.length; i++) {
        const want = steps[i];
        const a = at[i];
        const b = at[i + 1];
        if (!want || !a || !b) continue;
        if (sameBytes(a.ram, b.ram, cell) !== (want === 'same')) return false;
    }
    return true;
}

function changesAcross(series: readonly Snapshot[], cell: Cell): number {
    let changes = 0;
    for (let i = 1; i < series.length; i++) {
        const a = series[i - 1];
        const b = series[i];
        if (a && b && !sameBytes(a.ram, b.ram, cell)) changes++;
    }
    return changes;
}

/** The value at a guest `address` in one snapshot, in its console's byte order. */
export function valueAt(snap: Snapshot, address: number, width: Width, signed: boolean): number {
    return readValue(snap, { offset: address - RAM_BASE, width }, signed);
}

/** How many consecutive pairs of `series` the value at `address` differs between. */
export function changesAt(series: readonly Snapshot[], address: number, width: Width): number {
    return changesAcross(series, { offset: address - RAM_BASE, width });
}

/** Checks the query fits the snapshots, so a miscounted list fails here and not as "no match". */
function checkQuery(at: readonly Snapshot[], query: FindQuery): void {
    if (at.length === 0) throw new Error('no snapshots to search');
    const size = at[0]?.ram.length;
    if (at.some(s => s.ram.length !== size)) throw new Error('the snapshots differ in RAM size');
    const order = at[0]?.layout.byteOrder;
    if (at.some(s => s.layout.byteOrder !== order))
        throw new Error('the snapshots differ in byte order (two consoles in one search)');
    if (query.kind === 'values') {
        if (query.values.length !== at.length)
            throw new Error(`${query.values.length} values for ${at.length} snapshots`);
        if (query.values.every(v => v === null)) throw new Error('every value is "?"');
        return;
    }
    if (query.steps.length !== at.length - 1)
        throw new Error(`${query.steps.length} steps for ${at.length} snapshots (one per pair)`);
    /* without a change to look for, every quiet byte of RAM would match */
    if (!query.steps.includes('changed')) throw new Error('the steps need at least one "changed"');
}

/**
 * Each wanted value as the width's raw unsigned bits (-1 → 0xFF for a byte), or `undefined` when
 * one can't fit the width at all. Comparing raw bits first reads each offset once.
 */
function rawWanted(
    values: ReadonlyArray<number | null>,
    width: Width,
): Array<number | null> | undefined {
    const span = 2 ** (width * 8);
    if (values.some(v => v !== null && (v < -span / 2 || v >= span))) return undefined;
    return values.map(v => (v === null ? null : (v + span) % span));
}

function matchAt(
    at: readonly Snapshot[],
    query: FindQuery,
    raw: ReadonlyArray<number | null>,
    cell: Cell,
): Signedness | null {
    if (query.kind === 'changes') return stepsMatch(at, query.steps, cell) ? 'either' : null;
    for (let i = 0; i < at.length; i++) {
        const want = raw[i];
        const snap = at[i];
        if (want !== null && want !== undefined && snap && readValue(snap, cell, false) !== want)
            return null;
    }
    return signOfMatch(at, query.values, cell);
}

/** Folds each narrower match into the aligned wider match that contains it. */
function foldNarrower(found: Record<Width, Map<number, Candidate>>): Candidate[] {
    /* addresses are above 2^31, so align with % rather than & (which goes negative) */
    const alignDown = (address: number, width: Width) => address - (address % width);
    const kept = [...found[4].values()];
    for (const width of [2, 1] as const) {
        for (const candidate of found[width].values()) {
            const wider =
                found[4].get(alignDown(candidate.address, 4)) ??
                (width === 1 ? found[2].get(alignDown(candidate.address, 2)) : undefined);
            if (wider) wider.also.push({ address: candidate.address, width });
            else kept.push(candidate);
        }
    }
    return kept;
}

/**
 * The addresses matching `query` at the snapshots `at`, most likely first: fewest changes
 * across the whole `series` (a value that moves only with the event beats one that churns),
 * then the widest, then the lowest address.
 */
export function findAddresses(
    at: readonly Snapshot[],
    series: readonly Snapshot[],
    query: FindQuery,
): Candidate[] {
    checkQuery(at, query);
    const size = at[0]?.ram.length ?? 0;
    const matchesOf = (width: Width) => {
        const byAddress = new Map<number, Candidate>();
        const raw = query.kind === 'values' ? rawWanted(query.values, width) : [];
        if (!raw) return byAddress;
        for (let offset = 0; offset + width <= size; offset += width) {
            const cell = { offset, width };
            const sign = matchAt(at, query, raw, cell);
            if (!sign) continue;
            byAddress.set(RAM_BASE + offset, {
                address: RAM_BASE + offset,
                width,
                sign,
                values: at.map(s => readValue(s, cell, sign === 'signed')),
                changes: changesAcross(series, cell),
                also: [],
            });
        }
        return byAddress;
    };
    const found = { 4: matchesOf(4), 2: matchesOf(2), 1: matchesOf(1) };
    return foldNarrower(found).sort(
        (a, b) => a.changes - b.changes || b.width - a.width || a.address - b.address,
    );
}

/**
 * Puts the candidates a decomp's code loads or stores ahead of others that change as often: a
 * global the game names beats a copy in a buffer (Yoshi's Story's page also sits in its EEPROM
 * cache). The sort is stable, so the rest keeps its order.
 */
export function rankNamedFirst(
    candidates: readonly Candidate[],
    isNamed: (c: Candidate) => boolean,
): Candidate[] {
    return [...candidates].sort(
        (a, b) => a.changes - b.changes || Number(isNamed(b)) - Number(isNamed(a)),
    );
}

/** `10,19,?,30` → values, `?` for any. */
export function parseValues(list: string): Array<number | null> {
    return list.split(',').map(v => {
        if (v === '?') return null;
        const n = Number(v);
        if (v === '' || !Number.isInteger(n)) throw new Error(`"${v}" isn't a whole number or ?`);
        return n;
    });
}

/** `changed,same,?` → steps. */
export function parseSteps(list: string): Array<Step | null> {
    return list.split(',').map(s => {
        if (s === 'changed' || s === 'same') return s;
        if (s === '?') return null;
        throw new Error(`"${s}" isn't changed, same or ?`);
    });
}

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(8, '0')}`;

/** `u32`, `s16`, `u8/s8` */
export function typeName(width: Width, sign: Signedness): string {
    const bits = width * 8;
    if (sign === 'either') return `u${bits}/s${bits}`;
    return `${sign === 'signed' ? 's' : 'u'}${bits}`;
}

/** One line per candidate: address, type, the values seen and how often it changes. */
export function describeCandidate(c: Candidate, rank: number, steps: number): string {
    const also = c.also.map(a => `${typeName(a.width, c.sign)} ${hex(a.address)}`).join(', ');
    return [
        `#${rank}`,
        hex(c.address),
        typeName(c.width, c.sign),
        c.values.join(' → '),
        `(changes in ${c.changes} of ${steps} steps)`,
        also ? `also ${also}` : '',
    ]
        .filter(part => part !== '')
        .join('  ');
}

export { hex as hexAddress };
