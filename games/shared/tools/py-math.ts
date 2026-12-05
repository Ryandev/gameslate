/*
 * Python numeric helpers the geometry needs to match the original builder bit for bit.
 * CPython's math.hypot is not V8's Math.hypot: CPython 3.10+ scales to a power of two and
 * sums the squares in double-length arithmetic (Modules/mathmodule.c vector_norm), so the two
 * can differ in the last ulp, and the loop simplifier compares hypot sums against tolerances.
 */

interface DoubleLength {
    hi: number;
    lo: number;
}

/* Veltkamp split constant 2^27 + 1: hi/lo halves whose products are exact. */
const SPLIT = 134217729;

function split(x: number): DoubleLength {
    const t = x * SPLIT;
    const hi = t - (t - x);
    return { hi, lo: x - hi };
}

/* x * y as an unevaluated sum, exact like CPython's fma-based dl_mul. */
function dlMul(x: number, y: number): DoubleLength {
    const xx = split(x);
    const yy = split(y);
    const hi = x * y;
    const lo = xx.hi * yy.hi - hi + xx.hi * yy.lo + xx.lo * yy.hi + xx.lo * yy.lo;
    return { hi, lo };
}

function dlFastSum(a: number, b: number): DoubleLength {
    const hi = a + b;
    return { hi, lo: a - hi + b };
}

/* frexp(x)[1] for a positive normal double. */
function frexpExponent(x: number): number {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, x);
    return ((view.getUint16(0) >> 4) & 0x7ff) - 1022;
}

const MIN_NORMAL_EXP = -1021;

/** math.hypot(x, y) as CPython 3.12 computes it. */
export function pyHypot(x: number, y: number): number {
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    if (Number.isNaN(ax) || Number.isNaN(ay)) {
        return ax === Infinity || ay === Infinity ? Infinity : NaN;
    }
    const max = ay > ax ? ay : ax;
    if (max === Infinity || max === 0) return max;
    if (frexpExponent(max) < MIN_NORMAL_EXP) {
        throw new Error(`pyHypot: subnormal input (${x}, ${y}) is not supported`);
    }
    const scale = 2 ** -frexpExponent(max);
    let csum = 1.0;
    let frac1 = 0.0;
    let frac2 = 0.0;
    for (const v of [ax, ay]) {
        const pr = dlMul(v * scale, v * scale);
        const sm = dlFastSum(csum, pr.hi);
        csum = sm.hi;
        frac1 += pr.lo;
        frac2 += sm.lo;
    }
    let h = Math.sqrt(csum - 1.0 + (frac1 + frac2));
    const pr = dlMul(-h, h);
    const sm = dlFastSum(csum, pr.hi);
    csum = sm.hi;
    frac1 += pr.lo;
    frac2 += sm.lo;
    h += (csum - 1.0 + (frac1 + frac2)) / (2.0 * h);
    return h / scale;
}

/** min(items, key=…): the first item with the smallest key, like Python on ties. */
export function minBy<T>(items: readonly T[], key: (item: T) => number): T {
    let best: T | undefined;
    let bestKey = 0;
    for (const item of items) {
        const k = key(item);
        if (best === undefined || k < bestKey) {
            best = item;
            bestKey = k;
        }
    }
    if (best === undefined) throw new Error('minBy: empty sequence');
    return best;
}

/** max(items, key=…): the first item with the largest key. */
export function maxBy<T>(items: readonly T[], key: (item: T) => number): T {
    return minBy(items, item => -key(item));
}

/** min(a) of floats: keeps the first of equal values (so -0.0 vs 0.0 matches Python). */
export const pyMin = (values: readonly number[]): number => minBy(values, v => v);
export const pyMax = (values: readonly number[]): number => maxBy(values, v => v);
