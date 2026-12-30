import type { ReleaseFacts, ReleaseNotes } from './release-notes.mjs';

export interface Release extends ReleaseFacts {
    name: string;
    version: string;
    /* no player has built these games' maps yet */
    newGames: string[];
    commits: { subject: string; body: string; files: string[] }[];
    subjects: string[];
}
export const AREAS_FILE: string;
export const NEVER_RELEASED: string;
export function notesFile(version: string): string;
export function previousTag(repo: string, version: string, at: string): string | undefined;
export function isShipped(file: string): boolean;
export function secretPatterns(): RegExp[];
export function readRelease(options: {
    repo: string;
    version: string;
    at?: string;
    mapsChanged?: string[];
}): Release;
export function releasePage(
    notes: ReleaseNotes,
    release: Release,
    slug: string,
): { title: string; body: string };
export function checkedRelease(options: {
    repo: string;
    version: string;
    at?: string;
    notes?: string;
    mapsChanged?: string[];
}): { notes: ReleaseNotes; release: Release };
