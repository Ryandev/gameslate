export interface ReleaseNotes {
    title: string;
    doFirst?: string;
    nothing?: string;
    lessons?: string;
    sections: { name: string; bullets: string[] }[];
    leftOut: { names: string[]; why: string }[];
}
/** What a release changed, as the notes are held to it. */
export interface ReleaseFacts {
    /* what a heading is: a plugin's 'game', the core's 'area' */
    noun: string;
    /* whether "All games" may be a heading */
    every: boolean;
    previous?: string | undefined;
    games: { id: string; title: string }[];
    changed: string[];
    shared: string[];
    mapsMoved: string[];
    /* the longest its tag's message may be (the core's, which its updater shows) */
    maxTagChars?: number;
    idPrefixes: string[];
    secretPatterns: RegExp[];
}
export const MAX_BULLETS: number;
export const MAX_LOG_CHARS: number;
export const EVERY_GAME: string;
export const HOME_FOLDER: string;
export function parseNotes(text: string): ReleaseNotes;
export function privateIn(text: string, secretPatterns: readonly RegExp[]): string | undefined;
export function notesProblems(notes: ReleaseNotes, facts: ReleaseFacts): string[];
export function plainText(notes: ReleaseNotes): string;
export function pageTitle(notes: ReleaseNotes, release: { name: string; version: string }): string;
export function pageBody(
    notes: ReleaseNotes,
    release: {
        version: string;
        previous?: string | undefined;
        subjects: string[];
        compareUrl?: string | undefined;
        secretPatterns: RegExp[];
    },
): string;
