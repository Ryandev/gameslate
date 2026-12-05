/*
 * Iteration order of a CPython 3.8+ `set` of (int, int) tuples. The Python builder walked a set of
 * grid cells to collect boundary edges, and that order decides where each traced outline starts
 * and which way it turns at pinch points, so the SVG bytes depend on it. This mirrors
 * Objects/setobject.c (linear probing of 9, perturb shift 5, resize at 3/5 fill to used*4) and
 * the xxHash-based tuplehash. Int and tuple hashes are not randomised by PYTHONHASHSEED.
 */

const U64 = (1n << 64n) - 1n;
const XXPRIME_1 = 11400714785074694791n;
const XXPRIME_2 = 14029467366897019727n;
const XXPRIME_5 = 2870177450012600261n;
const LINEAR_PROBES = 9;
const PERTURB_SHIFT = 5n;
const MIN_SIZE = 8;

/** hash(n) for a small int, as Py_uhash_t. */
function intHash(n: number): bigint {
    return BigInt.asUintN(64, BigInt(n === -1 ? -2 : n));
}

/** hash((a, b)) as Py_uhash_t. */
export function pairHash(a: number, b: number): bigint {
    let acc = XXPRIME_5;
    for (const item of [a, b]) {
        acc = (acc + intHash(item) * XXPRIME_2) & U64;
        acc = ((acc << 31n) | (acc >> 33n)) & U64;
        acc = (acc * XXPRIME_1) & U64;
    }
    acc = (acc + (2n ^ (XXPRIME_5 ^ 3527539n))) & U64;
    return acc === U64 ? 1546275796n : acc;
}

interface Slot {
    key: string;
    hash: bigint;
    pair: readonly [number, number];
}

/** Insertion-only set of int pairs that iterates in CPython's order. */
export class PyPairSet {
    private table: Array<Slot | undefined> = new Array<Slot | undefined>(MIN_SIZE);
    private fill = 0;

    has(a: number, b: number): boolean {
        return this.findIndex(`${a},${b}`, pairHash(a, b)) !== undefined;
    }

    add(a: number, b: number): void {
        const key = `${a},${b}`;
        const hash = pairHash(a, b);
        if (this.findIndex(key, hash) !== undefined) return;
        insertClean(this.table, { key, hash, pair: [a, b] });
        this.fill++;
        const mask = this.table.length - 1;
        if (this.fill * 5 >= mask * 3) this.resize(this.fill * 4);
    }

    *[Symbol.iterator](): Generator<readonly [number, number]> {
        for (const slot of this.table) if (slot) yield slot.pair;
    }

    private findIndex(key: string, hash: bigint): number | undefined {
        for (const i of probeSequence(hash, this.table.length - 1)) {
            const slot = this.table[i];
            if (!slot) return undefined;
            if (slot.hash === hash && slot.key === key) return i;
        }
        return undefined;
    }

    private resize(minUsed: number): void {
        let size = MIN_SIZE;
        while (size <= minUsed) size *= 2;
        const old = this.table;
        this.table = new Array<Slot | undefined>(size);
        for (const slot of old) if (slot) insertClean(this.table, slot);
    }
}

/* Without deletions the first empty slot on the probe path is exactly where set_add_entry and
 * set_insert_clean both store a new key. */
function insertClean(table: Array<Slot | undefined>, slot: Slot): void {
    for (const i of probeSequence(slot.hash, table.length - 1)) {
        if (!table[i]) {
            table[i] = slot;
            return;
        }
    }
}

function* probeSequence(hash: bigint, mask: number): Generator<number> {
    const bigMask = BigInt(mask);
    let perturb = hash;
    let i = Number(hash & bigMask);
    for (;;) {
        yield i;
        if (i + LINEAR_PROBES <= mask) {
            for (let j = 1; j <= LINEAR_PROBES; j++) yield i + j;
        }
        perturb >>= PERTURB_SHIFT;
        i = Number((BigInt(i) * 5n + 1n + perturb) & bigMask);
    }
}
