import fs from 'node:fs';
import path from 'node:path';
import { cueTracks, plainRelative } from './cue-sheet.js';

/** The disc image types searched: never an `.m3u`, whose entries could name any path. */
export const DISC_EXTENSIONS: readonly string[] = ['.cue', '.bin', '.iso', '.img'];

export const isDiscFile = (name: string): boolean =>
    DISC_EXTENSIONS.includes(path.extname(name).toLowerCase());

/* a .cue is a few lines; the PS1 parser reads no more (psx-process.ts) */
export const MAX_CUE_BYTES = 65536;

/* the disc file types the patterns declare, in the order of DISC_EXTENSIONS (DISC-23) */
export function readsOf(patterns: readonly string[]): string[] {
    const named = new Set(
        patterns.flatMap(p => (isDiscFile(p) ? [path.extname(p).toLowerCase()] : DISC_EXTENSIONS)),
    );
    return DISC_EXTENSIONS.filter(e => named.has(e));
}

/* two lists of file types as one, in the order of DISC_EXTENSIONS */
export const mergeReads = (a: readonly string[], b: readonly string[]): string[] =>
    DISC_EXTENSIONS.filter(e => a.includes(e) || b.includes(e));

/* each folder's file types: those of every game that looks in it (DISC-23) */
export function readsByFolder(
    searched: Iterable<{ dir: string; patterns: readonly string[] }>,
): Map<string, string[]> {
    const byDir = new Map<string, string[]>();
    for (const { dir, patterns } of searched)
        byDir.set(dir, mergeReads(byDir.get(dir) ?? [], readsOf(patterns)));
    return byDir;
}

/* a cue's first plain track beside it, so a cue and its bin are one disc (DISC-27); any other
 * file, or a cue too big or with no such track, is itself */
export function firstTrackOf(file: string): string {
    if (path.extname(file).toLowerCase() !== '.cue') return file;
    try {
        if (fs.statSync(file).size > MAX_CUE_BYTES) return file;
        const [track] = cueTracks(fs.readFileSync(file, 'utf8')).filter(plainRelative);
        return track === undefined ? file : path.join(path.dirname(file), track);
    } catch {
        /* Recovered: a cue that can't be read is named by itself; reading it failed in the
         * identification first, which said so */
        return file;
    }
}

/** Forms of a disc Mabel can't read, named for what they are when found (DISC-23). Never opened:
 * the core's own list, matched on the last extension alone. */
export const UNREAD_DISC_FORMS: readonly string[] = [
    '.chd',
    '.pbp',
    '.ecm',
    '.mdf',
    '.nrg',
    '.cso',
    '.gcz',
    '.rvz',
    '.wia',
];

export const unreadForm = (name: string): string | undefined =>
    UNREAD_DISC_FORMS.find(f => f === path.extname(name).toLowerCase());

/* where the declared discs go, with each unread form's type in place of theirs (DISC-28) */
export const formPatterns = (patterns: readonly string[]): string[] => [
    ...new Set(
        patterns.flatMap(p => {
            const folder = p.slice(0, p.lastIndexOf('/') + 1);
            return UNREAD_DISC_FORMS.map(f => `${folder}*${f}`);
        }),
    ),
];
