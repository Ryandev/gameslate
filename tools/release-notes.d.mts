export interface ReleaseNotes {
    title: string;
    doFirst?: string;
    nothing?: string;
    lessons?: string;
    sections: { name: string; bullets: string[] }[];
    leftOut: { names: string[]; why: string }[];
    notRun: { names: string[]; why: string }[];
}
/** What a release changed, as the notes are held to it. */
export interface ReleaseFacts {
    /* what a heading is: a plugin's 'game', the core's 'area' */
    noun: string;
    /* the heading for what belongs to no one game: "All games", or the core's "Everywhere in …" */
    every?: string | undefined;
    previous?: string | undefined;
    games: { id: string; title: string; mapsSince?: string | undefined }[];
    changed: string[];
    shared: string[];
    mapsMoved: string[];
    /* a plugin's: the version being released, and the games new in it (RELPAGE-27) */
    version?: string | undefined;
    newGames?: string[] | undefined;
    /* the longest its tag's message may be (the core's, which its updater shows) */
    maxTagChars?: number;
    idPrefixes: string[];
    secretPatterns: RegExp[];
}
export const MAX_BULLETS: number;
export const MAX_LOG_CHARS: number;
export const EVERY_GAME: string;
export function parseNotes(text: string): ReleaseNotes;
export function notesProblems(notes: ReleaseNotes, facts: ReleaseFacts): string[];
export function plainText(notes: ReleaseNotes): string;
export function pageTitle(notes: ReleaseNotes, release: { name: string; version: string }): string;
/** Where a release of the core is got. */
export interface InstallWays {
    setupUrl: string;
    linuxLine: string;
}
export function byName<T extends { name: string }>(sections: readonly T[]): T[];
export function installWays(release: { slug: string; version: string }): InstallWays;
export function pageBody(
    notes: ReleaseNotes,
    release: {
        version: string;
        previous?: string | undefined;
        subjects: string[];
        compareUrl?: string | undefined;
        install?: (InstallWays & { pictureUrl: string }) | undefined;
        secretPatterns: RegExp[];
    },
): string;
