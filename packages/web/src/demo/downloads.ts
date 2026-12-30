/*
 * The page's downloads and how far each has got (DEMO-34): bytes read of the file's size as the
 * build wrote it into the page's data. Not the response's Content-Length: Pages sends the
 * gzip-encoded length, and a stream yields the decoded bytes, so the two can't be compared.
 */

import { guard } from '@mabelguide/sdk';

export interface Download {
    loaded: number;
    /** the file's size, as the build measured it */
    total: number;
    done: boolean;
    /** it stopped before the end (the answer refused, or its stream broke): said on its row */
    failed: boolean;
}

/** The page's own files the build measured (`sizes` in demo-data.json), by path from the page. */
export type FileSizes = Readonly<Record<string, number>>;

/** The size the build wrote for `path`; a file it did not measure is a build fault, said. */
export function getSize(sizes: FileSizes, path: string): number {
    const size = sizes[path];
    guard(size !== undefined, `the build wrote no size for ${path}`);
    return size;
}

/**
 * Reads a response's body to the end, saying the bytes read so far after each piece. The bytes,
 * in one buffer.
 */
export async function readWithProgress(
    response: Response,
    onBytes: (loaded: number) => void,
): Promise<ArrayBuffer> {
    const reader = response.body?.getReader();
    if (!reader) {
        const whole = await response.arrayBuffer();
        onBytes(whole.byteLength);
        return whole;
    }
    const parts: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.byteLength;
        onBytes(loaded);
    }
    const bytes = new Uint8Array(loaded);
    let at = 0;
    for (const part of parts) {
        bytes.set(part, at);
        at += part.byteLength;
    }
    return bytes.buffer;
}

type Listener = () => void;
let current: Readonly<Record<string, Download>> = {};
const listeners = new Set<Listener>();
const tell = (): void => {
    for (const l of listeners) l();
};

/** Every download the page has started, by its path: what the loading list and the stage read. */
export const downloads = {
    get: (): Readonly<Record<string, Download>> => current,
    subscribe: (l: Listener): (() => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
    },
    /** reads `response` (the answer for `path`, already checked ok), its progress kept here */
    track: async (path: string, total: number, response: Response): Promise<ArrayBuffer> => {
        const set = (d: Download): void => {
            current = { ...current, [path]: d };
            tell();
        };
        let loaded = 0;
        set({ loaded, total, done: false, failed: false });
        try {
            const bytes = await readWithProgress(response, n => {
                loaded = n;
                set({ loaded, total, done: false, failed: false });
            });
            /* the size is the build's measure of this file: a file of another size is not it */
            guard(
                bytes.byteLength === total,
                `${path}: ${bytes.byteLength} bytes, the build measured ${total}`,
            );
            set({ loaded: bytes.byteLength, total, done: true, failed: false });
            return bytes;
        } catch (e) {
            set({ loaded, total, done: false, failed: true });
            throw e;
        }
    },
    /** fetches `path`, which must answer 200, its progress kept here under its path */
    fetch: async (
        fetchFn: typeof fetch,
        path: string,
        total: number,
        init?: RequestInit,
    ): Promise<ArrayBuffer> => {
        const response = await fetchFn(path, init);
        if (!response.ok) {
            current = { ...current, [path]: { loaded: 0, total, done: false, failed: true } };
            tell();
            throw new Error(`${path}: HTTP ${response.status}`);
        }
        return downloads.track(path, total, response);
    },
    /** for tests: a page that has just opened */
    reset: (): void => {
        current = {};
        tell();
    },
};

const MB = 1_000_000;
/** "12.3 of 28.8 MB": one decimal, as read (never rounded up to the total). */
export function bytesText(loaded: number, total: number): string {
    const mb = (n: number): string => (Math.floor((n / MB) * 10) / 10).toFixed(1);
    return `${mb(loaded)} of ${mb(total)} MB`;
}

/** The fraction a bar shows: read bytes of the size, 0 for an empty file not yet read. */
export const fractionOf = (d: Pick<Download, 'loaded' | 'total'>): number =>
    d.total > 0 ? Math.min(1, d.loaded / d.total) : 0;
