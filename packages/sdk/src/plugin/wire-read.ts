import { guard } from '../guard.js';

/*
 * The small readers the sandbox guest checks the core's answers with, where zod would weigh 129 KB
 * in every plugin's live.js (TEMPLATE-31). Each refuses what the schema it stands for refuses and
 * returns what that schema returns: keys it doesn't know are dropped, and `__proto__` is never a
 * record's key. `guest-reads.test.ts` runs the schemas' own rows over both, so they can't drift.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readRecord(value: unknown, at: string): Record<string, unknown> {
    guard(isRecord(value), () => `${at} is not an object`);
    return value;
}

export function readText(value: unknown, at: string): string {
    guard(typeof value === 'string', () => `${at} is not text`);
    return value;
}

/** A whole number from 0 up. */
export function readOffset(value: unknown, at: string): number {
    guard(typeof value === 'number' && Number.isInteger(value) && value >= 0, () => {
        return `${at} is not a whole number from 0`;
    });
    return value;
}

export function readDigits(value: unknown, at: string): string {
    const text = readText(value, at);
    guard(/^\d+$/.test(text), () => `${at} is not decimal digits`);
    return text;
}

export function readList<T>(
    value: unknown,
    at: string,
    readItem: (item: unknown, at: string) => T,
): T[] {
    guard(Array.isArray(value), () => `${at} is not a list`);
    return value.map((item: unknown, i) => readItem(item, `${at}[${i}]`));
}

/** Each key's value read by `readValue`; a `__proto__` key is left out, as zod leaves it. */
export function readMap<T>(
    value: unknown,
    at: string,
    readValue: (item: unknown, at: string) => T,
): Record<string, T> {
    const found = readRecord(value, at);
    return Object.fromEntries(
        Object.keys(found)
            .filter(key => key !== '__proto__')
            .map(key => [key, readValue(found[key], `${at}.${key}`)]),
    );
}
