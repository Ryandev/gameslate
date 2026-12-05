/*
 * Python-compatible formatting for the registry builders, so the TypeScript ports emit the same
 * bytes as the Python originals did: float repr ("5.0", "1e-05"), round() (half-even on the
 * exact binary value), f-string ".Nf", json.dumps(indent=…, ensure_ascii=…) and html.escape.
 *
 * JavaScript has one number type, so a value Python would hold as a float must be wrapped in
 * PyFloat (via pyRound / pyFloat) before it reaches pyJsonDumps or pyStr. A plain number is
 * written as a Python int; a non-integer plain number is an error, so a missed float is loud.
 */

export class PyFloat {
    constructor(readonly value: number) {}
    toJSON(): number {
        return this.value;
    }
}

export const pyFloat = (value: number): PyFloat => new PyFloat(value);

export type PyNum = number | PyFloat;

export const num = (v: PyNum): number => (v instanceof PyFloat ? v.value : v);

/** The double as sign, integer mantissa and binary exponent: |x| = m * 2^e exactly. */
function decompose(x: number): { neg: boolean; m: bigint; e: number } {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, x);
    const bits = view.getBigUint64(0);
    const neg = bits >> 63n === 1n;
    const rawExp = Number((bits >> 52n) & 0x7ffn);
    const frac = bits & 0xfffffffffffffn;
    if (rawExp === 0) return { neg, m: frac, e: -1074 };
    return { neg, m: frac | (1n << 52n), e: rawExp - 1075 };
}

/** x * 10^n rounded half-even to an integer, computed exactly. */
function scaledHalfEven(x: number, n: number): { neg: boolean; q: bigint } {
    const { neg, m, e } = decompose(x);
    const ten = 10n ** BigInt(n);
    if (e >= 0) return { neg, q: m * ten * (1n << BigInt(e)) };
    const numr = m * ten;
    const den = 1n << BigInt(-e);
    let q = numr / den;
    const twiceR = (numr % den) * 2n;
    if (twiceR > den || (twiceR === den && q % 2n === 1n)) q += 1n;
    return { neg, q };
}

function digitsWithPoint(q: bigint, n: number): string {
    if (n === 0) return q.toString();
    const s = q.toString().padStart(n + 1, '0');
    return `${s.slice(0, -n)}.${s.slice(-n)}`;
}

/** f"{x:.{n}f}" */
export function pyFormatFixed(v: PyNum, n: number): string {
    const x = num(v);
    if (!Number.isFinite(x)) return Number.isNaN(x) ? 'nan' : x > 0 ? 'inf' : '-inf';
    const { neg, q } = scaledHalfEven(x, n);
    return `${neg ? '-' : ''}${digitsWithPoint(q, n)}`;
}

/** round(x, n) → float; round(x) → int. */
export function pyRound(v: PyNum, n: number): PyFloat;
export function pyRound(v: PyNum): number;
export function pyRound(v: PyNum, n?: number): PyNum {
    const x = num(v);
    if (n === undefined) {
        const r = Number(pyFormatFixed(x, 0));
        return Object.is(r, -0) ? 0 : r;
    }
    if (!Number.isFinite(x)) return new PyFloat(x);
    return new PyFloat(Number(pyFormatFixed(x, n)));
}

/** repr(float) */
export function pyFloatRepr(x: number): string {
    if (Number.isNaN(x)) return 'nan';
    if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
    if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
    const [mant = '', expStr = '0'] = x.toExponential().split('e');
    const exp = Number(expStr);
    const neg = mant.startsWith('-');
    const digits = mant.replace('-', '').replace('.', '');
    const sign = neg ? '-' : '';
    if (exp < -4 || exp >= 16) {
        const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
        const es = Math.abs(exp).toString().padStart(2, '0');
        return `${sign}${m}e${exp < 0 ? '-' : '+'}${es}`;
    }
    if (exp < 0) return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
    const intLen = exp + 1;
    if (digits.length <= intLen) return `${sign}${digits.padEnd(intLen, '0')}.0`;
    return `${sign}${digits.slice(0, intLen)}.${digits.slice(intLen)}`;
}

/** str(x) / f"{x}" for a number Python holds as int or float. */
export function pyStr(v: PyNum): string {
    if (v instanceof PyFloat) return pyFloatRepr(v.value);
    if (!Number.isInteger(v)) throw new Error(`pyStr: ${v} is not an int; wrap floats in PyFloat`);
    return String(v);
}

const ESCAPES: Record<string, string> = {
    '"': '\\"',
    '\\': '\\\\',
    '\n': '\\n',
    '\r': '\\r',
    '\t': '\\t',
    '\b': '\\b',
    '\f': '\\f',
};

function jsonString(s: string, ensureAscii: boolean): string {
    let out = '"';
    for (let i = 0; i < s.length; i++) {
        const ch = s.charAt(i);
        const code = s.charCodeAt(i);
        const esc = ESCAPES[ch];
        if (esc !== undefined) out += esc;
        else if (code < 0x20 || (ensureAscii && code > 0x7e))
            out += `\\u${code.toString(16).padStart(4, '0')}`;
        else out += ch;
    }
    return `${out}"`;
}

export interface PyJsonOptions {
    indent?: number;
    ensureAscii?: boolean;
}

type Entries = Array<[string, unknown]>;

function entriesOf(value: object): Entries {
    if (value instanceof Map) return [...value.entries()].map(([k, v]) => [String(k), v]);
    return Object.entries(value);
}

function jsonScalar(value: unknown, ensureAscii: boolean): string | undefined {
    if (value === null || value === undefined) return 'null';
    if (value === true) return 'true';
    if (value === false) return 'false';
    if (typeof value === 'string') return jsonString(value, ensureAscii);
    if (value instanceof PyFloat) {
        const x = value.value;
        if (Number.isNaN(x)) return 'NaN';
        if (!Number.isFinite(x)) return x > 0 ? 'Infinity' : '-Infinity';
        return pyFloatRepr(x);
    }
    if (typeof value === 'number') return pyStr(value);
    return undefined;
}

function dumpValue(value: unknown, opts: Required<PyJsonOptions>, depth: number): string {
    const scalar = jsonScalar(value, opts.ensureAscii);
    if (scalar !== undefined) return scalar;
    if (typeof value !== 'object' || value === null) {
        throw new Error(`pyJsonDumps: unsupported ${typeof value}`);
    }
    const isList = Array.isArray(value);
    const parts: string[] = Array.isArray(value)
        ? value.map((v: unknown) => dumpValue(v, opts, depth + 1))
        : entriesOf(value).map(
              ([k, v]) => `${jsonString(k, opts.ensureAscii)}: ${dumpValue(v, opts, depth + 1)}`,
          );
    const [open, close] = isList ? ['[', ']'] : ['{', '}'];
    if (parts.length === 0) return `${open}${close}`;
    const pad = '\n' + ' '.repeat(opts.indent * (depth + 1));
    const end = '\n' + ' '.repeat(opts.indent * depth);
    return `${open}${pad}${parts.join(`,${pad}`)}${end}${close}`;
}

/**
 * json.dumps(value, indent=n, ensure_ascii=…). Objects keep insertion order, except that
 * JavaScript moves integer-like keys first: use a Map where Python's dict order matters.
 */
export function pyJsonDumps(value: unknown, options: PyJsonOptions = {}): string {
    return dumpValue(
        value,
        { indent: options.indent ?? 2, ensureAscii: options.ensureAscii ?? true },
        0,
    );
}

/** html.escape(s, quote=True) */
export function pyHtmlEscape(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;');
}

/** sorted() on strings: by code point (JS sort compares UTF-16 units, which differs above U+FFFF). */
export function pyCompareStrings(a: string, b: string): number {
    const ca = [...a];
    const cb = [...b];
    for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
        const d = (ca[i]?.codePointAt(0) ?? 0) - (cb[i]?.codePointAt(0) ?? 0);
        if (d !== 0) return d;
    }
    return ca.length - cb.length;
}
