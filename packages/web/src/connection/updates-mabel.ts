/* Mabel's own part of Settings → Updates (docs/specs/updates.md, UPDATES-40 to 44, 47; LINUXINSTALL-71):
 * what the PC sends, told as the sentences, notes and button the page draws. Nothing here is a
 * download's text but the signed notes, and the words are the core's own. */
import {
    compareVersions,
    type LinuxOutcome,
    type LinuxUpdatesPart,
    type PluginAsk,
    type UpdateStatus,
    type UpdaterView,
} from '@mabelguide/sdk';
import { FAILURE_WORDS, INTERNAL_FAILURE_WINDOWS, REFUSAL_WORDS, updateBadge } from './updates.js';

export interface Sentence {
    text: string;
    warn: boolean;
}

export interface Primary {
    label: 'Install' | 'Try again' | 'Allow and install';
    /** sent with the press; `accept` names the release it answers for */
    route: 'install' | 'accept';
    manifestSha256?: string;
    /** asked for already: greyed while it goes */
    disabled: boolean;
    /** a few words beside it */
    beside: string | null;
}

export interface MabelPart {
    sentences: Sentence[];
    notes: { version: string; items: string[] } | null;
    asks: readonly PluginAsk[];
    primary: Primary | null;
    /** the install line to run, with Copy (repair) */
    copyLine: string | null;
    /** a check or an install is running: Check now waits */
    working: boolean;
    badge: string | undefined;
}

/** The release notes as bullets: lines of plain text, a leading bullet mark dropped. */
export function bulletsOf(notes: string): string[] {
    return notes
        .split('\n')
        .map(line => line.trim().replace(/^[-*•]\s+/, ''))
        .filter(line => line !== '');
}

/** The install line of LINUXINSTALL-53, naming a release's tag; it installs the latest release whichever tag it names. */
export const installLineOf = (version: string): string =>
    `curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/v${version}/deploy/linux/install.sh | sh`;

const say = (text: string): Sentence => ({ text, warn: false });
const warn = (text: string): Sentence => ({ text, warn: true });

const NONE: MabelPart = {
    sentences: [],
    notes: null,
    asks: [],
    primary: null,
    copyLine: null,
    working: false,
    badge: undefined,
};

const installsOnce = (version: string | null): Sentence =>
    say(
        version === null
            ? 'Mabel installs once you stop playing.'
            : `Mabel ${version} installs once you stop playing.`,
    );

const isInstalling = (version: string): Sentence =>
    say(`Mabel ${version} is installing. This page comes back by itself.`);

/* the notes of the version, when the last look or a staged build has them */
function notesOf(view: UpdaterView, version: string): string {
    const { status, staged } = view;
    if ('notes' in status && status.version === version) return status.notes;
    return staged?.version === version ? staged.notes : '';
}

/* the switch off: the player reads what is new before deciding; on, never (UPDATES-41) */
function notesShown(view: UpdaterView, version: string) {
    if (view.on) return null;
    const items = bulletsOf(notesOf(view, version));
    return items.length === 0 ? null : { version, items };
}

/** What is new in the version that runs: kept from the look that found it (UPDATES-44). */
function installedNotes(view: UpdaterView) {
    const items = bulletsOf(view.installedNotes ?? '');
    return items.length === 0 ? null : { version: view.installed, items };
}

const install = (
    label: Primary['label'],
    disabled = false,
    beside: string | null = null,
): Primary => ({ label, route: 'install', disabled, beside });

/** "Mabel X is available.", and with the switch off its notes and Install. */
function available(view: UpdaterView, version: string): MabelPart {
    return {
        ...NONE,
        sentences: [say(`Mabel ${version} is available.`)],
        notes: notesShown(view, version),
        primary: view.on ? null : install('Install'),
    };
}

function putBackWords(version: string | null, installed: string): Sentence {
    return warn(
        version === null
            ? `An update didn't start, so ${installed} was put back. Updates were turned off so it doesn't install again.`
            : `Mabel ${version} didn't start, so ${installed} was put back. It won't install by itself again.`,
    );
}

type Problem = Extract<
    UpdateStatus,
    { kind: 'install-failed' | 'put-back' | 'refused' | 'failed' }
>;

/* a look or an install that went wrong: the warning colour, and Try again where a version can be tried */
function fromProblem(view: UpdaterView, status: Problem, isLinux: boolean): MabelPart {
    const { installed } = view;
    const problem = (rest: Partial<MabelPart>): MabelPart => ({ ...NONE, ...rest });
    switch (status.kind) {
        case 'install-failed':
            return problem({
                sentences: [
                    warn(`Mabel ${status.version} didn't install. You still have ${installed}.`),
                    ...(isLinux
                        ? []
                        : [say("Close any window open in Mabel's folder, then try again.")]),
                ],
                primary: install('Try again'),
            });
        case 'put-back':
            return problem({
                sentences: [putBackWords(status.version, installed)],
                primary: status.version === null ? null : install('Try again'),
            });
        case 'refused':
            return problem({
                sentences: [
                    warn(`Update refused: ${REFUSAL_WORDS[status.reason]}. Nothing was installed.`),
                ],
            });
        case 'failed':
            return problem({
                sentences: [
                    warn(
                        status.reason === 'internal' && !isLinux
                            ? INTERNAL_FAILURE_WINDOWS
                            : FAILURE_WORDS[status.reason],
                    ),
                ],
            });
    }
}

type Staged = Extract<UpdateStatus, { kind: 'ready' | 'needs-yes' }>;

/* a build checked and staged: it installs once no game is read, or waits for the player's yes */
function fromStaged(view: UpdaterView, status: Staged): MabelPart {
    const notes = notesShown(view, status.version);
    if (status.kind === 'needs-yes')
        return {
            ...NONE,
            sentences: [say(`Mabel ${status.version} needs your yes: these plugins ask for more.`)],
            notes,
            asks: status.plugins,
            primary: {
                label: 'Allow and install',
                route: 'accept',
                manifestSha256: status.manifestSha256,
                disabled: false,
                beside: null,
            },
        };
    const sentence = view.on
        ? installsOnce(status.version)
        : say(`Mabel ${status.version} is ready. It installs once you stop playing.`);
    return { ...NONE, sentences: [sentence], notes };
}

function fromStatus(view: UpdaterView, isLinux: boolean): MabelPart {
    const { status } = view;
    const badge = updateBadge(status);
    const part = (rest: Partial<MabelPart>): MabelPart => ({ ...NONE, badge, ...rest });
    switch (status.kind) {
        case 'no-key':
            return part({ sentences: [say('Updates are off: this build has no update key.')] });
        case 'state-unreadable':
            return part({
                sentences: [
                    warn(
                        isLinux
                            ? "Updates are off: Mabel's update record can't be read."
                            : "Updates are off: the update record can't be read (update\\state.json in Mabel's folder).",
                    ),
                ],
            });
        case 'not-checked':
            return part({ sentences: [say('Not checked yet.')], notes: installedNotes(view) });
        case 'checking':
            return part({
                sentences: [say('Checking…')],
                notes: installedNotes(view),
                working: true,
            });
        case 'up-to-date':
            return part({ sentences: [say('Up to date.')], notes: installedNotes(view) });
        case 'available':
            return { ...available(view, status.version), badge };
        case 'ready':
        case 'needs-yes':
            return { ...fromStaged(view, status), badge };
        case 'discarded':
            return part({
                sentences: [
                    say(
                        `Updates are off, so the downloaded Mabel ${status.version} was discarded. Nothing will install.`,
                    ),
                ],
            });
        case 'install-failed':
        case 'put-back':
        case 'refused':
        case 'failed':
            return { ...fromProblem(view, status, isLinux), badge };
    }
}

/* a staged build the last check doesn't name still installs once no game is read (UPDATES-08) */
function withStaged(view: UpdaterView, part: MabelPart): MabelPart {
    const { staged, status } = view;
    const named =
        status.kind === 'ready' || status.kind === 'install-failed' || status.kind === 'needs-yes';
    if (staged === null || named) return part;
    return { ...part, sentences: [...part.sentences, installsOnce(staged.version)] };
}

const foundVersion = (status: UpdateStatus): string | null =>
    status.kind === 'available' ? status.version : null;

/* the updater's last word about a version counts only while that version is newer than the one that
 * runs, and until a newer one is found (as UPDATES-26 keeps a put-back until one is) */
function isCurrent(view: UpdaterView, outcome: LinuxOutcome): boolean {
    if (
        outcome.kind !== 'put-back' &&
        outcome.kind !== 'held' &&
        outcome.kind !== 'half-installed' &&
        outcome.kind !== 'game-running' &&
        outcome.kind !== 'switched-off'
    )
        return true;
    if (compareVersions(outcome.version, view.installed) <= 0) return false;
    const found = foundVersion(view.status);
    return found === null || compareVersions(found, outcome.version) <= 0;
}

const OFF_WORDS = {
    'no-key': 'Updates are off: this build has no update key.',
    'record-unreadable': "Updates are off: Mabel's update record can't be read.",
    'not-a-release': "This Mabel can't update itself.",
} as const;

const FAILED_WORDS = {
    unreachable: FAILURE_WORDS.unreachable,
    disk: FAILURE_WORDS.disk,
    internal: FAILURE_WORDS.internal,
    busy: 'Another install of Mabel is running.',
    'no-answer': "Mabel didn't say whether a game is being read, so nothing was installed.",
} as const;

function failed(view: UpdaterView, reason: keyof typeof FAILED_WORDS): MabelPart {
    /* with the switch on it waits for the game like any other: one sentence (UPDATES-41) */
    if (reason === 'no-answer' && view.on)
        return { ...NONE, sentences: [installsOnce(foundVersion(view.status))] };
    return {
        ...NONE,
        sentences: [warn(FAILED_WORDS[reason])],
        primary: reason === 'no-answer' ? install('Try again') : null,
        badge: 'Failed',
    };
}

/* an install is under way: the sentence says it, and Install waits greyed with the switch off */
function working(view: UpdaterView, version: string | null): MabelPart {
    if (version === null)
        return {
            ...NONE,
            sentences: [say('Checking…')],
            notes: installedNotes(view),
            working: true,
        };
    return {
        ...NONE,
        sentences: [isInstalling(version)],
        notes: notesShown(view, version),
        primary: view.on ? null : install('Install', true),
        working: true,
    };
}

function afterTheWord(view: UpdaterView, outcome: LinuxOutcome): MabelPart | null {
    const { installed } = view;
    switch (outcome.kind) {
        case 'working':
            return working(view, outcome.version);
        case 'up-to-date':
        case 'installed':
            /* what runs is what Mabel's own look says */
            return null;
        case 'game-running':
            return view.on ? { ...NONE, sentences: [installsOnce(outcome.version)] } : null;
        case 'switched-off':
            return view.on ? null : available(view, outcome.version);
        case 'held':
            return {
                ...NONE,
                sentences: [putBackWords(outcome.version, installed)],
                primary: install('Try again'),
                badge: 'Put back',
            };
        case 'put-back':
            return {
                ...NONE,
                sentences: [
                    warn(
                        outcome.why === 'failed'
                            ? `Mabel ${outcome.version} didn't install. You still have ${installed}.`
                            : `Mabel ${outcome.version} didn't finish installing. You still have ${installed}.`,
                    ),
                ],
                primary: install('Try again'),
                badge: 'Put back',
            };
        case 'half-installed':
            return {
                ...NONE,
                sentences: [
                    warn(
                        `Mabel ${outcome.version} only installed in part. Run the install line again to repair it.`,
                    ),
                ],
                copyLine: installLineOf(outcome.version),
                badge: 'Failed',
            };
        case 'refused':
            return {
                ...NONE,
                sentences: [
                    warn(
                        `Update refused: ${REFUSAL_WORDS[outcome.reason]}. Nothing was installed.`,
                    ),
                ],
                badge: 'Refused',
            };
        case 'failed':
            return failed(view, outcome.reason);
        case 'off':
            return { ...NONE, sentences: [say(OFF_WORDS[outcome.reason])] };
    }
}

function fromRequest(view: UpdaterView, linux: LinuxUpdatesPart): MabelPart | null {
    const { request } = linux;
    const found = foundVersion(view.status);
    switch (request.kind) {
        case 'none':
            return null;
        case 'not-picked-up':
            return {
                ...NONE,
                sentences: [warn("The updater didn't start.")],
                primary: install('Try again'),
                badge: 'Failed',
            };
        case 'waiting': {
            const asking = 'Asking the updater…';
            if (view.on) return { ...NONE, sentences: [say(asking)], working: true };
            return {
                ...NONE,
                sentences: found === null ? [] : [say(`Mabel ${found} is available.`)],
                notes: found === null ? null : notesShown(view, found),
                primary: install('Install', true, asking),
                working: true,
            };
        }
        case 'after-game':
            return view.on ? { ...NONE, sentences: [installsOnce(request.version)] } : null;
    }
}

function fromLinux(view: UpdaterView, linux: LinuxUpdatesPart): MabelPart | null {
    const word = linux.result?.outcome ?? null;
    /* at work, the run's own words come before a request made meanwhile */
    if (word?.kind === 'working') return afterTheWord(view, word);
    const asked = fromRequest(view, linux);
    if (asked !== null) return asked;
    if (word === null || !isCurrent(view, word)) return null;
    return afterTheWord(view, word);
}

/** Mabel's part of the page for what the PC sends (UPDATES-40 to 44). */
export function mabelPart(view: UpdaterView): MabelPart {
    const { linux, status } = view;
    const unusable = status.kind === 'no-key' || status.kind === 'state-unreadable';
    const isLinux = linux !== undefined;
    const asked = isLinux && !unusable ? fromLinux(view, linux) : null;
    const part = asked ?? withStaged(view, fromStatus(view, isLinux));
    return { ...part, badge: part.badge ?? updateBadge(status) };
}
