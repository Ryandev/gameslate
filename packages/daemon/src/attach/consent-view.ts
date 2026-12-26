import type { PluginManifest } from '@gameslate/sdk';
import type { ConsentPrompt } from './consent-messages.js';
import { shownText, type Facts, type Started } from './consent-facts.js';
import type { Decision } from './consent-decision.js';
import { shownProgramName } from './reading-now.js';

/* The prompts a screen is shown (SETTINGS-107, 110, 112): ids and facts, with the plugin's and the
 * game's words only as text in their own slots, and never a sentence (SETTINGS-116). */

/** A reader's report that a program was matched for a game. */
export interface Attach {
    gameId: string;
    program: string | null;
    pid: number | null;
    buildId: string | null;
    started: Started;
    /** a PC game found running on Windows: the checked identity of that one run (WINGAME-10, 11).
     * What an Allow covers, and the file's path, which the OS is never asked for again. */
    run?: Run;
}

/** One run of a PC game: its start time (a FILETIME, as text) and the file's checked path. With
 * the attach's process id and build, it names the run. */
export interface Run {
    startTime: string;
    path: string;
}

export const sameRun = (a: Run | undefined, b: Run | undefined): boolean =>
    a?.startTime === b?.startTime && a?.path === b?.path;

/** What a reader asks the desk about: exactly one run of one program (WINGAME-10). */
export interface RunIdentity extends Run {
    gameId: string;
    pid: number;
    buildId: string;
}

/** What the desk holds of a matched program, in memory only (SETTINGS-109). */
export interface Session {
    attach: Attach;
    facts: Facts | null;
    promptId: string | null;
    notNowFirst: boolean;
    answeredNoBuild: boolean;
    journaled: boolean;
    last: Decision['kind'] | null;
}

export interface Pause {
    pauseId: string;
    added: string;
    notNow: boolean;
}

export type Found = { owner: PluginManifest; game: PluginManifest['games'][number] };
type Level = { canChange: boolean };

export function slotsOf(found: Found) {
    return {
        game: { id: found.game.id, name: shownText(found.game.title) },
        plugin: {
            id: found.owner.id,
            name: shownText(found.owner.name),
            version: shownText(found.owner.version),
        },
    };
}

export function firstPrompt(
    session: { attach: Attach; facts: Facts | null },
    found: Found,
    promptId: string,
    screen: Level,
): ConsentPrompt {
    const { attach, facts } = session;
    const build = found.game.builds?.find(b => b.id === attach.buildId);
    const slots = slotsOf(found);
    return {
        promptId,
        kind: 'first',
        game: slots.game,
        plugin: slots.plugin,
        program: {
            name: attach.program === null ? null : shownProgramName(attach.program),
            pid: attach.pid,
        },
        /* the path goes only to a screen that may change settings (SETTINGS-110) */
        file: screen.canChange ? (facts?.file ?? null) : null,
        build: build
            ? { id: build.id, name: shownText(build.name), matchedBy: facts?.matchedBy ?? null }
            : null,
        started: attach.started,
        warnings: facts?.warnings ?? [{ kind: 'build-not-listed' }],
        builds: [],
        canAnswer: screen.canChange,
    };
}

export function updatePrompt(
    found: Found | null,
    pause: { added: string[]; pauseId: string },
    screen: Level,
): ConsentPrompt {
    const slots = found ? slotsOf(found) : null;
    return {
        promptId: `update:${pause.pauseId}`,
        kind: 'update',
        game: slots?.game ?? { id: '', name: '' },
        plugin: slots?.plugin ?? { id: '', name: '', version: '' },
        program: { name: null, pid: null },
        file: null,
        build: null,
        started: 'through-gameslate',
        warnings: [],
        builds: (found?.game.builds ?? []).map(b => ({
            id: b.id,
            name: shownText(b.name),
            isNew: pause.added.includes(b.id),
        })),
        canAnswer: screen.canChange,
    };
}
