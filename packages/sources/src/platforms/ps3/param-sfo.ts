/*
 * PARAM.SFO, the PlayStation 3's game metadata file (beside a game's USRDIR): a little-endian
 * table of keys and values. A disc game keeps it in PS3_GAME/, an installed one in its own
 * folder under dev_hdd0/game/. Layout: psdevwiki.com/ps3/PARAM.SFO.
 */

const MAGIC = 0x46535000; /* "\0PSF", read as a little-endian u32 */
const HEADER_BYTES = 20;
const ENTRY_BYTES = 16;
/* the real files are a few hundred bytes to a few KB; anything this big isn't one */
export const MAX_SFO_BYTES = 64 * 1024;

const FORMAT_UTF8_SPECIAL = 0x0004; /* not NUL-terminated */
const FORMAT_UTF8 = 0x0204; /* NUL-terminated, the length counting the NUL */
const FORMAT_INT32 = 0x0404;

/** A PARAM.SFO's values by key: strings without their trailing NULs, and unsigned integers. */
export type ParamSfo = ReadonlyMap<string, string | number>;

function fail(why: string): never {
    throw new Error(`not a valid PARAM.SFO: ${why}`);
}

function u16(bytes: Uint8Array, at: number): number {
    return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, at: number): number {
    return (u16(bytes, at) | (u16(bytes, at + 2) << 16)) >>> 0;
}

function keyAt(bytes: Uint8Array, at: number, end: number): string {
    const nul = bytes.indexOf(0, at);
    if (at >= end || nul < 0 || nul >= end) fail(`a key at ${at} runs past the key table`);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(at, nul));
}

function valueOf(format: number, data: Uint8Array, key: string): string | number {
    switch (format) {
        case FORMAT_UTF8:
        case FORMAT_UTF8_SPECIAL: {
            const nul = data.indexOf(0);
            const text = nul < 0 ? data : data.subarray(0, nul);
            try {
                return new TextDecoder('utf-8', { fatal: true }).decode(text);
            } catch {
                /* Recovered: not UTF-8 is reported by fail(), the file's problem to name. */
                return fail(`${key} isn't UTF-8`);
            }
        }
        case FORMAT_INT32:
            if (data.length !== 4) fail(`${key} is an integer of ${data.length} bytes`);
            return u32(data, 0);
        default:
            return fail(`${key} has an unknown format 0x${format.toString(16)}`);
    }
}

/** The values of a PARAM.SFO file; throws, saying what's wrong, when it isn't a well-formed one. */
export function parseParamSfo(bytes: Uint8Array): ParamSfo {
    if (bytes.length < HEADER_BYTES || u32(bytes, 0) !== MAGIC) fail('no \\0PSF header');
    if (bytes.length > MAX_SFO_BYTES) fail(`${bytes.length} bytes, more than ${MAX_SFO_BYTES}`);
    const keyTable = u32(bytes, 8);
    const dataTable = u32(bytes, 12);
    const entries = u32(bytes, 16);
    const indexEnd = HEADER_BYTES + entries * ENTRY_BYTES;
    if (indexEnd > keyTable || keyTable > dataTable || dataTable > bytes.length) {
        fail(`its tables overlap or run past the file (${entries} entries)`);
    }
    const values = new Map<string, string | number>();
    for (let at = HEADER_BYTES; at < indexEnd; at += ENTRY_BYTES) {
        const key = keyAt(bytes, keyTable + u16(bytes, at), dataTable);
        const format = u16(bytes, at + 2);
        const length = u32(bytes, at + 4);
        const maxLength = u32(bytes, at + 8);
        const start = dataTable + u32(bytes, at + 12);
        if (length > maxLength || start + maxLength > bytes.length) {
            fail(`${key}'s value runs past the file`);
        }
        if (values.has(key)) fail(`${key} is listed twice`);
        values.set(key, valueOf(format, bytes.subarray(start, start + length), key));
    }
    return values;
}

const TITLE_ID = /^[A-Z]{4}\d{5}$/;
const APP_VER = /^\d{2}\.\d{2}$/;

/** What identifies a PlayStation 3 game: its title id and the version of the game it is. */
export interface Ps3Title {
    /** "BLES00932": the product code, the same for every version of the game */
    titleId: string;
    /** "01.00": the game's version (APP_VER), which an update raises */
    appVersion: string;
    /** the game's name, for logs ("Demon's Souls") */
    title: string;
}

function stringOf(sfo: ParamSfo, key: string, form: RegExp | null): string {
    const value = sfo.get(key);
    if (typeof value !== 'string') fail(`no ${key}`);
    /* the value isn't quoted: whoever wrote the file chose it, and the error reaches screens */
    if (form && !form.test(value)) fail(`${key} isn't of the form ${form.source}`);
    return value;
}

/** The title a PARAM.SFO names; throws when it lacks one of the values, or one is malformed. */
export function ps3TitleOf(sfo: ParamSfo): Ps3Title {
    return {
        titleId: stringOf(sfo, 'TITLE_ID', TITLE_ID),
        appVersion: stringOf(sfo, 'APP_VER', APP_VER),
        title: stringOf(sfo, 'TITLE', null),
    };
}

/** The build id a plugin verifies: the title id and the game's version (`BLES00932.01.00`). */
export function ps3BuildId(title: Ps3Title): string {
    return `${title.titleId}.${title.appVersion}`;
}

/** ps3BuildId's form. */
export const PS3_BUILD_ID = /^[A-Z]{4}\d{5}\.\d{2}\.\d{2}$/;
