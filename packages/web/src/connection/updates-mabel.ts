/* Mabel's own part of Settings → Updates (docs/specs/updates.md, UPDATES-40 to 44, 47; LINUXINSTALL-71):
 * what the PC sends, told as the sentences, notes and button the page draws. Nothing here is a
 * download's text but the signed notes, and the words are the core's own. */
import {
    compareVersions,
    type LinuxOutcome,
    type LinuxResult,
    type LinuxUpdatesPart,
    type PluginAsk,
    type UpdateFailure,
    type UpdateStatus,
    type UpdaterView,
} from '@mabelguide/sdk';
import { FAILURE_WORDS, REFUSAL_WORDS, updateBadge, windowsFailureWords } from './updates.js';
import { notesBlocks, type NotesBlock } from './update-notes.js';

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
    notes: { version: string; blocks: NotesBlock[] } | null;
    asks: readonly PluginAsk[];
    primary: Primary | null;
    /** the install line to run, with Copy (repair) */
    copyLine: string | null;
    /** a check or an install is running: Check now waits */
    working: boolean;
    /** a check is running or failed: the notes the page was showing stay, open or shut, until its answer is in (UPDATES-44) */
    keepsNotes: boolean;
    badge: string | undefined;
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
    keepsNotes: false,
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
    const blocks = notesBlocks(notesOf(view, version));
    return blocks.length === 0 ? null : { version, blocks };
}

/** What is new in the version that runs: kept from the look that found it (UPDATES-44). */
function installedNotes(view: UpdaterView) {
    const blocks = notesBlocks(view.installedNotes ?? '');
    return blocks.length === 0 ? null : { version: view.installed, blocks };
}

const install = (
    label: Primary['label'],
    disabled = false,
    beside: string | null = null,
): Primary => ({ label, route: 'install', disabled, beside });

/* Windows' updater installs what it finds by itself but for a version held back (UPDATES-15), which only
 * the player tries again; Linux' updater says in its own word when one is (LINUXINSTALL-71) */
function availableButton(view: UpdaterView): Primary | null {
    if (!view.on) return install('Install');
    return view.linux === undefined ? install('Try again') : null;
}

/** "Mabel X is available.", and with the switch off its notes and Install. */
function available(view: UpdaterView, version: string): MabelPart {
    return {
        ...NONE,
        sentences: [say(`Mabel ${version} is available.`)],
        notes: notesShown(view, version),
        primary: availableButton(view),
    };
}

function putBackWords(version: string | null, installed: string): Sentence {
    return warn(
        version === null
            ? `An update didn't start, so Mabel ${installed} was put back. Updates were turned off so it doesn't install again.`
            : `Mabel ${version} didn't start, so Mabel ${installed} was put back. It won't install by itself again.`,
    );
}

type Problem = Extract<
    UpdateStatus,
    { kind: 'install-failed' | 'put-back' | 'refused' | 'failed' }
>;

const failureWords = (view: UpdaterView, reason: UpdateFailure): Sentence =>
    warn(view.linux === undefined ? windowsFailureWords(reason, view.on) : FAILURE_WORDS[reason]);

/* a look or an install that went wrong: the warning colour, and Try again where a version can be tried */
function fromProblem(view: UpdaterView, status: Problem, isLinux: boolean): MabelPart {
    const { installed, checkFailed } = view;
    /* the last check's own line, under the sentence about a version that stays said */
    const since = checkFailed === undefined ? [] : [failureWords(view, checkFailed)];
    const problem = (rest: Partial<MabelPart>): MabelPart => ({ ...NONE, ...rest });
    switch (status.kind) {
        case 'install-failed':
            return problem({
                sentences: [
                    warn(`Mabel ${status.version} didn't install. You still have ${installed}.`),
                    ...(isLinux
                        ? []
                        : [say("Close any window open in Mabel's folder, then try again.")]),
                    ...since,
                ],
                primary: install('Try again'),
            });
        case 'put-back':
            return problem({
                sentences: [putBackWords(status.version, installed), ...since],
                primary: status.version === null ? null : install('Try again'),
            });
        case 'refused':
            return problem({
                sentences: [
                    warn(`Update refused: ${REFUSAL_WORDS[status.reason]}. Nothing was installed.`),
                ],
            });
        case 'failed':
            return problem({ sentences: [failureWords(view, status.reason)], keepsNotes: true });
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
                keepsNotes: true,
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

/* a word about a version counts only while that version is newer than the one that runs, and until a
 * newer one is found (as UPDATES-26 keeps a put-back until one is) */
function isVersionStillWaiting(view: UpdaterView, version: string): boolean {
    if (compareVersions(version, view.installed) <= 0) return false;
    const found = foundVersion(view.status);
    return found === null || compareVersions(found, version) <= 0;
}

/* a word about no version (a refusal, a failure) counts only for the version that made it, and until a
 * check comes after it: what that check found (Install, or "Up to date.") is then what shows */
function isOfThisRun(view: UpdaterView, result: LinuxResult, isSinceChecked: boolean): boolean {
    if (result.installed !== view.installed) return false;
    return !isSinceChecked || result.at >= (view.lastCheckAt ?? 0);
}

function isCurrent(view: UpdaterView, result: LinuxResult): boolean {
    const { outcome } = result;
    switch (outcome.kind) {
        case 'working':
        case 'up-to-date':
        case 'installed':
        case 'off':
            return true;
        case 'put-back':
        case 'held':
        case 'half-installed':
        case 'game-running':
        case 'switched-off':
            return isVersionStillWaiting(view, outcome.version);
        case 'refused':
            return isOfThisRun(view, result, true);
        case 'failed':
            /* a silent old install holds that release, whatever a later check finds */
            return isOfThisRun(view, result, outcome.reason !== 'silent');
    }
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
    silent: "Mabel didn't answer after the update, so the old one was put back. It won't install by itself again.",
} as const;

function failed(view: UpdaterView, reason: keyof typeof FAILED_WORDS): MabelPart {
    /* with the switch on it waits for the game like any other: one sentence (UPDATES-41) */
    if (reason === 'no-answer' && view.on)
        return { ...NONE, sentences: [installsOnce(foundVersion(view.status))] };
    /* a failed install is tried again while there is a version to try; the silent one is held */
    const canTry =
        reason === 'no-answer' || reason === 'silent' || foundVersion(view.status) !== null;
    return {
        ...NONE,
        sentences: [warn(FAILED_WORDS[reason])],
        primary: canTry ? install('Try again') : null,
        keepsNotes: true,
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
            keepsNotes: true,
        };
    return {
        ...NONE,
        sentences: [isInstalling(version)],
        notes: notesShown(view, version),
        primary: view.on ? null : install('Install', true),
        working: true,
    };
}

/* a version put back: each way it went has its words, and all are held (the switch leaves it alone) */
function putBackWordsOf(
    version: string,
    why: Extract<LinuxOutcome, { kind: 'put-back' }>['why'],
    installed: string,
): Sentence {
    switch (why) {
        case 'failed':
            return warn(`Mabel ${version} didn't install. You still have ${installed}.`);
        case 'interrupted':
            return warn(`Mabel ${version} didn't finish installing. You still have ${installed}.`);
        case 'crashed':
            return putBackWords(version, installed);
        case 'no-answer':
            return warn(
                `Mabel ${version} started but didn't answer in time, so Mabel ${installed} was put back. It won't install by itself again.`,
            );
    }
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
                sentences: [putBackWordsOf(outcome.version, outcome.why, installed)],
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
            if (view.on)
                return { ...NONE, sentences: [say(asking)], working: true, keepsNotes: true };
            return {
                ...NONE,
                sentences: found === null ? [] : [say(`Mabel ${found} is available.`)],
                notes: found === null ? null : notesShown(view, found),
                primary: install('Install', true, asking),
                working: true,
                keepsNotes: true,
            };
        }
        case 'after-game':
            return view.on ? { ...NONE, sentences: [installsOnce(request.version)] } : null;
    }
}

function fromLinux(view: UpdaterView, linux: LinuxUpdatesPart): MabelPart | null {
    const { result } = linux;
    /* at work, the run's own words come before a request made meanwhile */
    if (result?.outcome.kind === 'working') return afterTheWord(view, result.outcome);
    const asked = fromRequest(view, linux);
    if (asked !== null) return asked;
    if (result === null || !isCurrent(view, result)) return null;
    return afterTheWord(view, result.outcome);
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
