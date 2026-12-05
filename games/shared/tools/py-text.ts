/*
 * Python str semantics the ported builders rely on, where JavaScript differs: Python's whitespace set
 * (str.split/strip/isspace and re's \s include \x1c-\x1f and \x85 but not U+FEFF), re's
 * Unicode-aware \w and \d, int(s, 0) literal rules, isupper() and capitalize().
 */

/* The characters for which Python's str.isspace() is true; re's \s matches the same set. */
export const PY_S =
    '[\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
export const PY_W = '[\\p{L}\\p{N}_]';
export const PY_D = '\\p{Nd}';

const SPACE_ONE = new RegExp(`^${PY_S}$`, 'u');
const SPACE_RUN = new RegExp(`${PY_S}+`, 'u');
const LEADING_SPACE = new RegExp(`^${PY_S}+`, 'u');
const TRAILING_SPACE = new RegExp(`${PY_S}+$`, 'u');

/**
 * Builds a regex from a pattern written with Python's \s, \w and \d spelled as {s}, {w}, {d}, so
 * each pattern reads like the Python original while matching Python's character classes.
 */
export function pyRe(pattern: string, flags = ''): RegExp {
    const source = pattern.replaceAll('{s}', PY_S).replaceAll('{w}', PY_W).replaceAll('{d}', PY_D);
    return new RegExp(source, `${flags}u`);
}

/** c.isspace() for one character */
export const pyIsSpace = (c: string): boolean => SPACE_ONE.test(c);

/** s.split() */
export const pySplit = (s: string): string[] => s.split(SPACE_RUN).filter(w => w !== '');

/** s.strip() */
export const pyStrip = (s: string): string =>
    s.replace(LEADING_SPACE, '').replace(TRAILING_SPACE, '');

/** s.rstrip() */
export const pyRstrip = (s: string): string => s.replace(TRAILING_SPACE, '');

/* str.splitlines() boundaries; a trailing line break does not start an empty last line. */
const LINE_BREAK_CHARS = '\\n\\r\\v\\f\\x1c-\\x1e\\x85\\u2028\\u2029';
const LINE_BREAK = new RegExp(`\\r\\n|[${LINE_BREAK_CHARS}]`, 'u');

/** s.splitlines() */
export function pySplitLines(s: string): string[] {
    const lines = s.split(LINE_BREAK);
    if (lines.at(-1) === '') lines.pop();
    return lines;
}

/** s.strip(chars) */
export function pyStripChars(s: string, chars: string): string {
    let start = 0;
    let end = s.length;
    while (start < end && chars.includes(s.charAt(start))) start++;
    while (end > start && chars.includes(s.charAt(end - 1))) end--;
    return s.slice(start, end);
}

/** s.isupper(): at least one cased character and none lower- or title-case. */
export const pyIsUpper = (s: string): boolean =>
    /\p{Uppercase}/u.test(s) && !/[\p{Lowercase}\p{Lt}]/u.test(s);

/** s.capitalize() */
export function pyCapitalize(s: string): string {
    const [first = '', ...rest] = [...s];
    return first.toUpperCase() + rest.join('').toLowerCase();
}

export class PyValueError extends Error {}

const INT_BASE0 =
    /^([+-]?)(0[xX](?:_?[0-9a-fA-F])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+|0+(?:_?0)*|[1-9](?:_?[0-9])*)$/;

function toSafeInt(value: number, literal: string): number {
    if (!Number.isSafeInteger(value)) throw new Error(`int literal out of safe range: ${literal}`);
    return Object.is(value, -0) ? 0 : value;
}

/* Python also accepts non-ASCII decimal digits; none occur in the pinned source, so fail loud. */
function rejectUnicodeDigits(s: string): void {
    if (/[^\p{ASCII}]/u.test(s) && /\p{Nd}/u.test(s)) {
        throw new Error(`non-ASCII digits are not supported: ${s}`);
    }
}

/** int(s, 0): throws PyValueError where Python raises ValueError. */
export function pyIntBase0(s: string): number {
    const literal = pyStrip(s);
    rejectUnicodeDigits(literal);
    const m = INT_BASE0.exec(literal);
    if (!m) throw new PyValueError(`invalid literal for int() with base 0: '${s}'`);
    const [, sign = '', body = ''] = m;
    const digits = body.replaceAll('_', '');
    const magnitude = /^0[xXoObB]/.test(digits) ? Number(digits.toLowerCase()) : Number(digits);
    return toSafeInt(sign === '-' ? -magnitude : magnitude, literal);
}

/** int(s) for a string a regex already matched as \d+ */
export function pyIntDecimal(s: string): number {
    rejectUnicodeDigits(s);
    if (!/^[0-9]+$/.test(s)) throw new PyValueError(`invalid literal for int(): '${s}'`);
    return toSafeInt(Number(s), s);
}
