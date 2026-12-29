import createDebug from 'debug';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

/*
 * Sends a file the daemon serves (web app, registry, local assets), gzipped on the way when the
 * device accepts it and the type isn't already compressed. Meshes, floorplans and the app bundle
 * shrink several times over (a large Doom mesh: 14 MB to 2 MB), which matters to phones on Wi-Fi.
 */

export const MIME_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    /* the licence texts Settings → About links */
    '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.bin': 'application/octet-stream',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.webmanifest': 'application/manifest+json',
};

/* Formats that are already compressed: gzipping them again costs time and saves nothing. */
const PRECOMPRESSED = new Set(['.png', '.webp', '.jpg', '.woff2']);
/* Below this, the gzip header and the CPU aren't worth it. */
const MIN_GZIP_BYTES = 1024;

/** Whether a body of this size is worth gzipping (one rule for files and the pack data). */
export const worthGzip = (size: number): boolean => size >= MIN_GZIP_BYTES;

/** A file's stats, or null when it is not there (gone since the check: re-extraction replaced it). */
export function statOrNull(file: string): fs.Stats | null {
    try {
        return fs.statSync(file);
    } catch (e) {
        if (!NOT_THERE.has(String(codeOf(e)))) throw e;
        /* Recovered: a file that is not there (NOT_THERE) is null for the caller; a folder it can't read (EACCES) throws, to be logged and answered 500 */
        return null;
    }
}

const debug = createDebug('gameslate:files');

const codeOf = (e: unknown) => (e instanceof Error && 'code' in e ? e.code : undefined);
/* a file that isn't there (gone since the check, a path through a file, a link loop, a NUL in the
 * name) is a 404, not an error. Anything else (EACCES on a folder) throws: the caller decides. */
const NOT_THERE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ERR_INVALID_ARG_VALUE']);

/**
 * `file`, as asked for, when with every symlink resolved it is a plain file inside `root`; null
 * when it isn't there or a link leads out of the root. Plugin folders and their registry data can
 * hold links (a release zip unpacked by an older build, a local plugin's copy), and a link to the
 * daemon's config would serve its token to the LAN (security audit L6). The asked-for name is
 * returned, not the target's, so its type and caching follow the name the page asked for.
 */
export function fileInside(root: string, file: string): string | null {
    try {
        const realRoot = fs.realpathSync(root);
        const real = fs.realpathSync(file);
        if (!real.startsWith(realRoot + path.sep)) {
            debug('refused %s: it leads out of %s, to %s', file, realRoot, real);
            return null;
        }
        return fs.statSync(real).isFile() ? file : null;
    } catch (e) {
        if (NOT_THERE.has(String(codeOf(e)))) return null;
        throw e;
    }
}

/** Whether If-None-Match (one tag, a list, or `*`) names this ETag. */
export function ifNoneMatchHas(header: string | undefined, etag: string): boolean {
    if (!header) return false;
    return header.split(',').some(t => {
        const tag = t.trim();
        return tag === '*' || tag === etag || tag.replace(/^W\//, '') === etag.replace(/^W\//, '');
    });
}

export function mimeTypeFor(file: string): string {
    return MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/** Whether the request's Accept-Encoding allows gzip (and doesn't refuse it with q=0). */
export function acceptsGzip(acceptEncoding: string | string[] | undefined): boolean {
    const header = Array.isArray(acceptEncoding)
        ? acceptEncoding.join(',')
        : (acceptEncoding ?? '');
    return header
        .split(',')
        .map(part => part.trim().toLowerCase().split(';'))
        .some(([coding, ...params]) => {
            if (coding !== 'gzip' && coding !== '*') return false;
            return !params.some(p => /^\s*q=0(\.0*)?\s*$/.test(p));
        });
}

const gzip = promisify(zlib.gzip);

const answerText = (res: http.ServerResponse, status: number, text: string) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(text);
};

/** Whether a compressible response varies by Accept-Encoding (for 304s that must say so too). */
export function variesByEncoding(file: string, size: number): boolean {
    return !PRECOMPRESSED.has(path.extname(file).toLowerCase()) && worthGzip(size);
}

/**
 * Sends the file whole from memory: read, closed, and only then sent. Never streamed from the disk:
 * the page decides how long a send takes (47 s, measured on a busy PC), and Windows refuses to
 * replace a file while it is open, so a map build failed on every file a slow page was still being
 * sent (#918). The cost is each file held in memory until its page has it: the largest is a map's
 * mesh, about 14 MB, or 2 MB gzipped.
 */
export function sendFile(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    file: string,
    headers: Record<string, string>,
): void {
    sendWhole(req, res, file, headers).catch((e: unknown) => {
        /* Recovered: re-extraction replaces files under the same name, so one can vanish between
         * the route's check and the read: that's a 404. Any other failed read is logged and ends
         * this response alone, never the daemon. */
        if (res.headersSent) {
            res.destroy();
        } else if (NOT_THERE.has(String(codeOf(e)))) {
            answerText(res, 404, 'Not Found');
        } else {
            console.error(`[gameslate] ${req.method} ${req.url} failed:`, e);
            answerText(res, 500, 'Internal Server Error');
        }
    });
}

async function sendWhole(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    file: string,
    headers: Record<string, string>,
): Promise<void> {
    const body = await fs.promises.readFile(file);
    const compressible = variesByEncoding(file, body.length);
    /* caches must keep the two encodings apart */
    const vary = compressible ? { Vary: 'Accept-Encoding' } : {};
    const type = { 'Content-Type': mimeTypeFor(file), ...headers, ...vary };
    if (compressible && acceptsGzip(req.headers['accept-encoding'])) {
        const packed = await gzip(body);
        res.writeHead(200, { ...type, 'Content-Encoding': 'gzip' });
        res.end(packed);
        return;
    }
    res.writeHead(200, { ...type, 'Content-Length': String(body.length) });
    res.end(body);
}
