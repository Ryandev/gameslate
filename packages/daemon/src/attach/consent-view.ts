import crypto from 'node:crypto';
import type { PluginManifest } from '@gameslate/sdk';
import type { ConsentPrompt } from './consent-messages.js';
import { shownText, type Facts, type Started } from './consent-facts.js';
import { isWindowsProgram, type Decision } from './consent-decision.js';
import { shownProgramName } from './reading-now.js';
import type { ConsentAnswer, ConsentEntry } from './reading-consents.js';

/** A look at a program's file that found it or was refused it (the desk's `ExeRead` less a program gone). */
export type SeenExe = { kind: 'path'; path: string } | { kind: 'refused' };

/** The kept answer for a game and the builds it covers, as the answers file lists it. */
export function entryOf(
    found: { owner: PluginManifest; game: PluginManifest['games'][number] },
    builds: string[],
    answer: ConsentAnswer,
): ConsentEntry {
    return {
        pluginId: found.owner.id,
        gameId: found.game.id,
        builds,
        listed: (found.game.builds ?? []).map(b => b.id),
        answer,
    };
}

/* The prompts a screen is shown (SETTINGS-107, 110, 112): ids and facts, with the plugin's and the
 * game's words only as text in their own slots, and never a sentence (SETTINGS-116). */

/** A reader's report that a program was matched for a game. */
export interface Attach {
    gameId: string;
    program: string | null;
    pid: number | null;
    buildId: string | null;
    started: Started;
    /** a program the daemon itself found running (a PC game on Windows, WINGAME-10, 11; an
     * emulator, SETTINGS-120): the identity of that one run. What an Allow covers, and the file's
     * path, which the OS is never asked for again. Absent for a launch wrapper's. */
    run?: Run;
}

/** One run of a program the daemon found: its start time (a FILETIME, as text) and the file's
 * checked path. With the attach's process id and build, it names the run. */
export interface Run {
    startTime: string;
    /** null when the reader can't know it (RetroArch's network commands): the question says so
     * (SETTINGS-368) */
    path: string | null;
    /** the emulator reader that found it (SETTINGS-120); absent for a PC game's own program */
    via?: 'emulator-memory' | 'network-commands';
}

export const sameRun = (a: Run | undefined, b: Run | undefined): boolean =>
    a?.startTime === b?.startTime && a?.path === b?.path && a?.via === b?.via;

/** What a reader asks the desk about: exactly one run of one program (WINGAME-10). */
export interface RunIdentity extends Run {
    gameId: string;
    /** null when no process is known (RetroArch's network commands) */
    pid: number | null;
    buildId: string;
}

/** What the desk holds of a matched program, in memory only (SETTINGS-109). */
export interface Session {
    attach: Attach;
    facts: Facts | null;
    /** the last look at the program's file that saw it or was refused it: a program gone since keeps
     * what it showed (SETTINGS-540) */
    exe?: SeenExe | null;
    promptId: string | null;
    /** what the question with that id shows (`askedOf`): a new id when it changes */
    asked?: string | null;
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

/** What a first-time question shows to a screen that may answer, as one string: the question has
 * another id when this changes, so an answer meant for what was shown never lands on what is
 * asked now (FIRSTRUN-16). */
export const askedOf = (session: { attach: Attach; facts: Facts | null }, found: Found): string =>
    JSON.stringify(firstPrompt(session, found, '', { canChange: true }));

/** Gives the session's question its id: a random one, so one from before a restart names nothing
 * now, and a new one when what is asked changes (a plugin updated, a warning gone), so an answer
 * is only ever for what its screen showed (FIRSTRUN-16). True when the id is a new one. */
export function issueId(session: Session, found: Found | null): boolean {
    if (found === null) return false;
    const asked = askedOf(session, found);
    if (session.promptId !== null && session.asked === asked) return false;
    session.promptId = `p${crypto.randomUUID()}`;
    session.asked = asked;
    return true;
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
            ? {
                  id: build.id,
                  name: shownText(build.name),
                  ...(build.version === undefined ? {} : { version: shownText(build.version) }),
                  matchedBy: facts?.matchedBy ?? null,
              }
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
    entries: readonly ConsentEntry[] = [],
): ConsentPrompt {
    const slots = found ? slotsOf(found) : null;
    const covered = new Set(entries.filter(e => e.answer === 'allow').flatMap(e => e.builds));
    const refused = new Set(entries.filter(e => e.answer === 'never').flatMap(e => e.builds));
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
            ...(b.version === undefined ? {} : { version: shownText(b.version) }),
            isNew: pause.added.includes(b.id),
            /* this Allow doesn't cover a Windows program no answer held: it asks when started; one
             * answered Never stays refused and never asks (SETTINGS-665) */
            asksAtStart: isWindowsProgram(b) && !covered.has(b.id) && !refused.has(b.id),
        })),
        canAnswer: screen.canChange,
    };
}
