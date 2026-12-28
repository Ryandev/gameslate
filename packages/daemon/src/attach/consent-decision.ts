import type { ConsentEntry } from './reading-consents.js';

/*
 * Whether a plugin may read a program now (docs/specs/settings.md, SETTINGS-107, 108, 112, 113,
 * 117): one pure answer from what is known, so every reader asks the same question. `ask` is the
 * first-time prompt; `paused` is a plugin update that added programs the earlier Allow never
 * covered; `refused` says why nothing is read.
 */

export type Refusal =
    /** the player blocked the game, and has not answered for the plugin (SETTINGS-75) */
    | 'blocked'
    /** blocked, and the plugin's Allow is remembered: both are kept (SETTINGS-117) */
    | 'blocked-though-allowed'
    | 'never'
    /** "Not now" was answered: nothing is read until the daemon restarts or the game starts again */
    | 'not-now'
    /** an answer can't widen the manifest: a build it doesn't list is never read (SETTINGS-47, 111) */
    | 'not-listed'
    | 'no-plugin'
    /** a PC game's file is not known: no question and no read (WINGAME-11) */
    | 'no-file';

export type Decision =
    | { kind: 'read' }
    | { kind: 'ask' }
    | { kind: 'paused'; added: readonly string[]; notNow: boolean }
    | { kind: 'refused'; reason: Refusal };

export interface DecisionInput {
    blocked: boolean;
    /** the build the program matched, or null when the reader did not say */
    buildId: string | null;
    /** every build the plugin lists for the game now */
    builds: readonly ProgramBuild[];
    entries: readonly ConsentEntry[];
    /** Allow was answered for a program that matched no build, which nothing can key */
    answeredNoBuild: boolean;
    /** "Not now" answered for this program, this session */
    notNowFirst: boolean;
    /** "Not now" answered for the update dialog, this session */
    notNowUpdate: boolean;
}

export interface ProgramBuild {
    id: string;
    name?: string;
    kind?: string;
}

/** The ids the plugin lists now that an Allow of this game never saw (SETTINGS-112), but not a
 * Windows program: it counts only once started, when it asks for itself (SETTINGS-610). */
export function addedPrograms(
    entries: readonly ConsentEntry[],
    builds: readonly ProgramBuild[],
): string[] {
    const allows = entries.filter(e => e.answer === 'allow');
    if (allows.length === 0) return [];
    return builds
        .filter(b => !isWindowsProgram(b) && allows.some(e => !e.listed.includes(b.id)))
        .map(b => b.id);
}

/** Whether the Windows emulator reader or RetroArch's commands can ask the first-time question
 * yet (SETTINGS-120): not until they do, whatever was answered. `readerMayRead` answers from it,
 * and so does the Allowed status: an image nothing on this PC can ask about is not one an Allow
 * must cover (SETTINGS-667), and counts again the day this is true. */
export const emulatorReadersAsk = (): boolean => false;

/** The program a wrapper last said it opened (`bridge:reading`) is the one a session asks about. */
export const isOpenedProgram = (
    asked: { pid: number | null; buildId: string | null },
    opened: { pid: number; buildId: string | null },
): boolean => asked.pid === opened.pid && asked.buildId === opened.buildId;

/** A build the manifest names as a Windows program: a program build whose name ends `.exe`. The
 * core's list of PC games isn't asked: a plugin's release comes before its entry in the list
 * (WINGAME-12). */
export const isWindowsProgram = (build: { name?: string; kind?: string }): boolean =>
    (build.kind === undefined || build.kind === 'program') && /\.exe$/i.test(build.name ?? '');

/** What an update's Allow covers of the builds it was shown: not a Windows program's, which the
 * player was never asked about and so asks at its first start (WINGAME-12), unless an earlier
 * Allow already covered it; and not a build the player answered Never for (SETTINGS-665). */
export function coveredByUpdate(
    builds: ReadonlyArray<{ id: string; name?: string; kind?: string }>,
    entries: readonly ConsentEntry[],
): string[] {
    const had = new Set(entries.filter(e => e.answer === 'allow').flatMap(e => e.builds));
    const refused = new Set(entries.filter(e => e.answer === 'never').flatMap(e => e.builds));
    return builds
        .filter(b => !refused.has(b.id) && (had.has(b.id) || !isWindowsProgram(b)))
        .map(b => b.id);
}

export function decide(input: DecisionInput): Decision {
    const { entries, buildId, builds } = input;
    const covering = buildId === null ? undefined : entries.find(e => e.builds.includes(buildId));
    const allowed = entries.some(e => e.answer === 'allow');
    /* block always wins, and both records stay (SETTINGS-117) */
    if (input.blocked)
        return { kind: 'refused', reason: allowed ? 'blocked-though-allowed' : 'blocked' };
    const added = addedPrograms(entries, builds);
    if (added.length > 0) return { kind: 'paused', added, notNow: input.notNowUpdate };
    if (covering?.answer === 'never') return { kind: 'refused', reason: 'never' };
    if (covering?.answer === 'allow')
        return buildId !== null && builds.some(b => b.id === buildId)
            ? { kind: 'read' }
            : { kind: 'refused', reason: 'not-listed' };
    if (input.answeredNoBuild) return { kind: 'refused', reason: 'not-listed' };
    if (input.notNowFirst) return { kind: 'refused', reason: 'not-now' };
    return { kind: 'ask' };
}
