import fs from 'node:fs';
import { SourceMap } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
    SourcePositionSchema,
    guard,
    type CodePosition,
    type SourcePosition,
} from '@gameslate/sdk';

/*
 * Positions in the core's own code, for problem records (docs/specs/reports.md, REPORTS-17, 18):
 * a frame of its bundle, named through the source map shipped beside it. Only numbers are read
 * from a stack, and only after the error's own header line, so a message can't forge a frame;
 * only a repo-relative source file and line from the core's own map are kept.
 */

/* a map is the core's own, but read on a crash path: bounded all the same */
const MAX_MAP_BYTES = 64 * 1024 * 1024;
const MAX_FRAMES = 3;

const SourceMapFileSchema = z.object({
    version: z.literal(3),
    sources: z.array(z.string()),
    names: z.array(z.string()),
    mappings: z.string(),
});

/* `    at fn (file:///…/gameslate.mjs:12:34)` or `    at file:///…/gameslate.mjs:12:34` */
const V8_FRAME = /^\s+at (?:.*\()?(.+?):(\d+):(\d+)\)?$/;

const fileOf = (location: string): string => {
    if (!location.startsWith('file://')) return location;
    try {
        return fileURLToPath(location);
    } catch {
        /* Recovered: a location that is not a valid file URL has no path (''), so its frame is
         * not in the bundle and is skipped */
        return '';
    }
};

/**
 * The frames of `bundleFile` in a daemon error's stack, after the header V8 writes first (the
 * exact `name: message`); none for a thrown non-Error or a stack that doesn't start with it.
 */
export function bundleFrames(err: unknown, bundleFile: string): CodePosition[] {
    if (!(err instanceof Error) || typeof err.stack !== 'string') return [];
    const header = Error.prototype.toString.call(err);
    if (!err.stack.startsWith(header)) return [];
    const frames: CodePosition[] = [];
    for (const line of err.stack.slice(header.length).split('\n')) {
        const m = V8_FRAME.exec(line);
        if (!m || fileOf(m[1] ?? '') !== bundleFile) continue;
        frames.push({ line: Number(m[2]), column: Number(m[3]) });
        if (frames.length === MAX_FRAMES) break;
    }
    return frames;
}

/** A bundle's source map, and the repo folder its `sources` are relative to. */
export interface ShippedMap {
    file: string;
    /** where the map was written in the repo (`dist`, `packages/web/dist/assets`) */
    home: string;
}

const cache = new Map<string, { mtimeMs: number; map: SourceMap }>();
const MAX_CACHED = 4;

/* a shipped map (REPORTS-22): one that is missing, too big or not a map throws, a broken build
 * the caller says so in the journal */
function readMap(file: string): SourceMap {
    const stat = fs.statSync(file);
    const cached = cache.get(file);
    if (cached?.mtimeMs === stat.mtimeMs) return cached.map;
    guard(
        stat.isFile() && stat.size <= MAX_MAP_BYTES,
        `${file} isn't a source map of at most ${MAX_MAP_BYTES} bytes`,
    );
    const payload = SourceMapFileSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    const map = new SourceMap({
        file: '',
        sourceRoot: '',
        sourcesContent: [],
        ...payload,
    });
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(file, { mtimeMs: stat.mtimeMs, map });
    return map;
}

/** The positions a map names, in order, dropping those it doesn't; none when the map can't be
 * read, which is said (the record is still worth keeping without them). */
export function namedPositions(
    shipped: ShippedMap,
    positions: readonly CodePosition[],
    say: (line: string) => void,
): SourcePosition[] {
    try {
        return positions.flatMap(at => resolvePosition(shipped, at) ?? []);
    } catch (e) {
        /* Recovered: a failure resolving positions is said in the problem log and the caller
         * gets no positions instead of a crash */
        say(`[problems] ${shipped.file}: ${e instanceof Error ? e.message : String(e)}`);
        return [];
    }
}

/* a map's source as a repo-relative path; null when it is absolute or leaves the repo */
function repoRelative(home: string, source: string): string | null {
    if (path.posix.isAbsolute(source) || /^[a-z]+:/i.test(source)) return null;
    const joined = path.posix.normalize(path.posix.join(home, source));
    return joined.startsWith('../') || joined === '..' ? null : joined;
}

/** The source file and line a position in the bundle maps to, or null when it doesn't; throws
 * when the map itself can't be read. */
export function resolvePosition(shipped: ShippedMap, at: CodePosition): SourcePosition | null {
    const map = readMap(shipped.file);
    /* the mapping at or before the position, on the same generated line: a position past every
     * mapping isn't extrapolated (findOrigin would) */
    const entry = map.findEntry(at.line - 1, at.column - 1);
    if (!('originalSource' in entry) || entry.generatedLine !== at.line - 1) return null;
    const file = repoRelative(shipped.home, entry.originalSource);
    if (file === null) return null;
    const parsed = SourcePositionSchema.safeParse({ file, line: entry.originalLine + 1 });
    return parsed.success ? parsed.data : null;
}
