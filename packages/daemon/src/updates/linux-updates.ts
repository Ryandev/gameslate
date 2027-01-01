import {
    type LinuxOutcome,
    compareVersions,
    guard,
    type LinuxRequest,
    type LinuxResult,
    type LinuxUpdatesPart,
    type UpdateStatus,
    type UpdaterView,
} from '@mabelguide/sdk';
import type { StartOff } from '../config/updates-start.js';
import type { FetchFn } from '../install/fetch-plugin.js';
import { isDiskError } from './disk-error.js';
import type { KeptNotes } from './kept-notes.js';
import { makeRequest, readResult, requestSince, withdrawIdleRequest } from './linux-asking.js';
import {
    FIRST_LOOKS,
    isStillToObey,
    readLooks,
    writeLooks,
    type LinuxLooks,
} from './linux-looks.js';
import { notesOfRelease, signedRelease } from './linux-release.js';
import { UpdateRecordUnreadable } from './linux-update-folder.js';
import { UpdateUnreachable } from './release-fetch.js';
import type { SettingsUpdater } from './settings-updater.js';
import { UpdateRefused, type SeenStatement } from './signed-files.js';
import { StatementRecordUnwritable, type StatementRecord } from './statement-record.js';
import { ZIP_FETCH_TIMEOUT_MS } from './tester-updater.js';
import { CHECK_EVERY_MS, FIRST_CHECK_AFTER_MS, RETRY_FAILED_AFTER_MS } from './updater.js';

/*
 * Updates on Linux as the boxed-in Mabel sees them (docs/specs/linux-install.md, LINUXINSTALL-74). It looks
 * for a newer release and, as the switch says, asks the updater for it; the updater is a unit of its own
 * (linux-updater.ts), which checks everything again and installs. No release is downloaded here.
 */

/** A request still there after this was not picked up (LINUXINSTALL-74). */
const PICKED_UP_WITHIN_MS = 30 * 1000;
/** A run's longest time at one step: two large downloads, and unpacking them. One that has said nothing for
 * longer was cut off. */
const STEP_AT_MOST_MS = 2 * ZIP_FETCH_TIMEOUT_MS + 10 * 60 * 1000;

export interface LinuxUpdatesOptions {
    /** Mabel's settings folder, for its own record */
    configDir: string;
    /** the updater's folder, which Mabel only reads */
    updateDir: string;
    /** Mabel's runtime folder, where a request goes */
    requestDir: string;
    /** the version this build is */
    installed: string;
    /** what the switch is while nobody has saved it (LINUXINSTALL-73) */
    startsOn: () => boolean;
    rootKey: string | null;
    floor: SeenStatement | null;
    /** the key statement's record, shared with the plugin list */
    record: StatementRecord;
    notes: KeptNotes;
    fetch: FetchFn;
    /** wall clock, ms since the epoch: what is shown and stored */
    now: () => number;
    /** a clock nobody sets, for how long something took */
    monotonicNow: () => number;
    isGameRead: () => boolean;
}

function outcomeOf(e: unknown): UpdateStatus {
    console.error('[updates] the look for a new version stopped:', e);
    if (e instanceof UpdateRefused) return { kind: 'refused', reason: e.reason };
    if (e instanceof UpdateUnreachable) return { kind: 'failed', reason: 'unreachable' };
    if (e instanceof UpdateRecordUnreadable) return { kind: 'state-unreadable' };
    const isDisk = e instanceof StatementRecordUnwritable || isDiskError(e);
    return { kind: 'failed', reason: isDisk ? 'disk' : 'internal' };
}

/* whether a word of the updater can leave a version to a tap; every word is listed, so a new one must be placed */
const CAN_LEAVE_TO_A_TAP: Record<LinuxOutcome['kind'], boolean> = {
    held: true,
    'half-installed': true,
    'put-back': true,
    failed: true,
    working: false,
    'up-to-date': false,
    installed: false,
    'game-running': false,
    'switched-off': false,
    refused: false,
    off: false,
};

/* whether the updater leaves `version` to a tap: it, or a newer one, was put back before; a `silent`
 * failure names no version: it is the one asked for, if the updater answered that ask */
function isHeld(
    version: string,
    result: LinuxResult | null,
    asked: { version: string; wallAt: number } | null,
): boolean {
    if (result === null) return false;
    const last = result.outcome;
    if (!CAN_LEAVE_TO_A_TAP[last.kind]) return false;
    if (last.kind === 'failed') {
        const isAnswerToAsk = asked !== null && result.at >= asked.wallAt;
        return (
            last.reason === 'silent' &&
            isAnswerToAsk &&
            compareVersions(version, asked.version) <= 0
        );
    }
    /* one stopped half-way is tried once more by the updater itself, which says "held" after that */
    if (last.kind === 'put-back' && last.why === 'interrupted') return false;
    if (last.kind === 'held' || last.kind === 'half-installed' || last.kind === 'put-back')
        return compareVersions(version, last.version) <= 0;
    return false;
}

export class LinuxUpdates implements SettingsUpdater {
    private looks: LinuxLooks = FIRST_LOOKS;
    /** updates.json is there and can't be read: nothing is asked for until someone looks */
    private readonly unreadable: boolean = false;
    /** on the clock nobody sets, as is `asked.at` */
    private readonly startedAt: number;
    private looking: Promise<void> | null = null;
    /** whether a look has ended since the start, or since the switch went on */
    private lookedThisRun = false;
    /** the version the switch last asked for in this run */
    private asked: { version: string; at: number; wallAt: number } | null = null;
    /** since when the version found has waited to be asked for */
    private found: { version: string; since: number } | null = null;

    constructor(private readonly opts: LinuxUpdatesOptions) {
        this.startedAt = opts.monotonicNow();
        try {
            this.looks = readLooks(opts.configDir);
        } catch (e) {
            /* Reported: Settings says that the record can't be read, and nothing is asked for */
            console.error("[updates] updates.json can't be read:", e);
            this.unreadable = true;
        }
        const { outcome } = this.looks;
        if (outcome.kind === 'available' && compareVersions(outcome.version, opts.installed) <= 0)
            this.looks = { ...this.looks, outcome: { kind: 'up-to-date' } };
    }

    /** Obeys an install that was told `--no-updates`, once: off is then the saved answer, for the plugins too
     * (LINUXINSTALL-73). */
    obeyStartOff(startOff: StartOff, turnPluginsOff: () => void): void {
        if (this.unreadable || startOff.kind !== 'there') return;
        if (!isStillToObey(this.looks, startOff)) return;
        /* this run is off whether or not it can be written, and a later save of anything writes it too */
        this.looks = { ...this.looks, on: false, startOffObeyed: startOff.mark };
        try {
            turnPluginsOff();
            this.save(this.looks);
        } catch (e) {
            /* Reported: not written down as obeyed, so the next start does it again */
            console.error("[updates] the install's --no-updates couldn't be saved:", e);
        }
    }

    private isOn(): boolean {
        if (this.unreadable) return false;
        return this.looks.on ?? this.opts.startsOn();
    }

    view(): UpdaterView {
        const { installed, notes, updateDir } = this.opts;
        const installedNotes = notes.of(installed);
        return {
            updater: true,
            installed,
            on: this.isOn(),
            lastCheckAt: this.looks.lastCheckAt,
            status: this.status(),
            staged: null,
            ...(installedNotes !== null && { installedNotes }),
            linux: this.linuxPart(readResult(updateDir)),
        };
    }

    private status(): UpdateStatus {
        if (this.opts.rootKey === null) return { kind: 'no-key' };
        if (this.unreadable) return { kind: 'state-unreadable' };
        if (this.looking) return { kind: 'checking' };
        return this.looks.outcome;
    }

    /* a `working` older than any step takes was cut off: the page is not told it is still installing
     * (LINUXINSTALL-74); the request still counts the run's age for itself */
    private isCutOff(result: LinuxResult | null): boolean {
        if (result?.outcome.kind !== 'working') return false;
        const now = this.opts.now();
        return result.at > now || now - result.at >= STEP_AT_MOST_MS;
    }

    private linuxPart(result: LinuxResult | null): LinuxUpdatesPart {
        return { result: this.isCutOff(result) ? null : result, request: this.request(result) };
    }

    /* the updater takes one request at a time: one left during a run waits until that run has ended */
    private isLate(since: number, result: LinuxResult | null): boolean {
        const now = this.opts.now();
        const lastWord = result !== null && result.at <= now ? result.at : 0;
        const isAtWork = result?.outcome.kind === 'working' && now - lastWord < STEP_AT_MOST_MS;
        return !isAtWork && now - Math.max(since, lastWord) >= PICKED_UP_WITHIN_MS;
    }

    private request(result: LinuxResult | null): LinuxRequest {
        const since = requestSince(this.opts.requestDir);
        if (since !== null)
            return { kind: this.isLate(since, result) ? 'not-picked-up' : 'waiting', since };
        const version = this.wanted();
        if (version === null || this.found === null) return { kind: 'none' };
        return { kind: 'after-game', version, since: this.found.since };
    }

    refusedWhy(): string | null {
        if (this.opts.rootKey === null) return 'this build has no update key';
        if (this.unreadable) return "the update record can't be read";
        return null;
    }

    private save(next: LinuxLooks): void {
        writeLooks(this.opts.configDir, next);
        this.looks = next;
    }

    setOn(on: boolean): void {
        const why = this.refusedWhy();
        guard(!why, `updates are off: ${why}`);
        /* before the switch is saved: off never leaves a request behind */
        if (!on) withdrawIdleRequest(this.opts.requestDir);
        this.save({ ...this.looks, on });
        /* on looks at the next tick, whenever the last look was, and asks anew for what it finds */
        if (on) this.lookedThisRun = false;
        this.asked = null;
    }

    /** Check now: with the switch on, a newer release found is asked for at once. */
    async checkNow(): Promise<void> {
        await this.look();
        this.asked = null;
        this.askWhenIdle();
    }

    /** Install now: the updater finds the newest release itself, and tries one it holds (LINUXINSTALL-65). */
    installNow(): Promise<void> {
        makeRequest(this.opts.requestDir, 'now');
        return Promise.resolve();
    }

    /** No release asks for a yes on Linux. */
    accept(): Promise<void> {
        return Promise.reject(new Error('no update on Linux waits for a yes'));
    }

    /** Every minute: the switch's looks, and its request once no game is read. */
    async tick(): Promise<void> {
        if (this.refusedWhy() !== null || !this.isOn()) return;
        const hasSettled = this.opts.monotonicNow() - this.startedAt >= FIRST_CHECK_AFTER_MS;
        if (hasSettled && this.isDue(this.opts.now())) await this.look();
        this.askWhenIdle();
    }

    /* once each run, then daily; a look that couldn't finish, hourly. One said to be ahead of the clock is
     * due: a clock that was wrong must not stop the looks */
    private isDue(now: number): boolean {
        const { lastCheckAt, outcome } = this.looks;
        if (!this.lookedThisRun || lastCheckAt === null || lastCheckAt > now) return true;
        const wait = outcome.kind === 'failed' ? RETRY_FAILED_AFTER_MS : CHECK_EVERY_MS;
        return now - lastCheckAt >= wait;
    }

    /* the version the switch is still to ask for, whether or not a game is read; null for none */
    private wanted(): string | null {
        const { outcome } = this.looks;
        if (!this.isOn() || !this.lookedThisRun || outcome.kind !== 'available') return null;
        const { version } = outcome;
        const result = readResult(this.opts.updateDir);
        if (isHeld(version, result, this.asked)) return null;
        const { asked } = this;
        if (asked === null || asked.version !== version) return version;
        const answer = result !== null && result.at >= asked.wallAt ? result.outcome.kind : null;
        /* a game was started while the updater fetched it: asked again once that one ends */
        if (answer === 'game-running') return version;
        const wait = answer === 'failed' ? RETRY_FAILED_AFTER_MS : CHECK_EVERY_MS;
        return this.opts.monotonicNow() - asked.at >= wait ? version : null;
    }

    private askWhenIdle(): void {
        const { requestDir, isGameRead, now, monotonicNow } = this.opts;
        if (requestSince(requestDir) !== null || isGameRead()) return;
        const version = this.wanted();
        if (version === null) return;
        makeRequest(requestDir, 'idle');
        this.asked = { version, at: monotonicNow(), wallAt: now() };
    }

    /* one look at a time: whoever asks during one waits for it */
    private look(): Promise<void> {
        const why = this.refusedWhy();
        if (why !== null) return Promise.reject(new Error(`updates are off: ${why}`));
        this.looking ??= this.runLook().finally(() => {
            this.looking = null;
        });
        return this.looking;
    }

    private async runLook(): Promise<void> {
        let outcome: UpdateStatus;
        try {
            outcome = await this.findUpdate();
        } catch (e) {
            /* Recovered: the reason is what Settings shows */
            outcome = outcomeOf(e);
        }
        const at = this.opts.now();
        this.lookedThisRun = true;
        if (outcome.kind === 'available' && this.found?.version !== outcome.version)
            this.found = { version: outcome.version, since: at };
        /* the switch may have been changed while this looked: only what was found is new */
        const next = { ...this.looks, outcome, lastCheckAt: at };
        try {
            this.save(next);
        } catch (e) {
            /* Reported: this run goes on with what it found; the next start looks again */
            console.error('[updates] updates.json not written:', e);
            this.looks = next;
        }
    }

    private async findUpdate(): Promise<UpdateStatus> {
        const { rootKey, installed } = this.opts;
        if (rootKey === null) return { kind: 'no-key' };
        const checks = { ...this.opts, rootKey };
        const release = await signedRelease(checks);
        const { version } = release.entry;
        const newer = compareVersions(version, installed);
        if (newer < 0) throw new UpdateRefused('older-version');
        const notes = await this.notesOf(version, () => notesOfRelease(checks, release));
        return newer === 0
            ? { kind: 'up-to-date' }
            : { kind: 'available', version, notes: notes ?? '' };
    }

    /* an update never waits for its notes: without them the page shows none */
    private async notesOf(
        version: string,
        fetchNotes: () => Promise<string | null>,
    ): Promise<string | null> {
        const kept = this.opts.notes.of(version);
        if (kept !== null) return kept;
        try {
            const notes = await fetchNotes();
            if (notes !== null) this.opts.notes.keep({ version, notes });
            return notes;
        } catch (e) {
            /* Recovered: shown without notes, and the next look asks for them again */
            console.error(`[updates] the notes of ${version} couldn't be read:`, e);
            return null;
        }
    }
}
