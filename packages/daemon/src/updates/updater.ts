import createDebug from 'debug';
import { isDiskError } from './disk-error.js';
import { compareVersions, guard, type UpdateStatus, type UpdaterView } from '@mabelguide/sdk';
import type { FetchFn } from '../install/fetch-plugin.js';
import {
    fetchReleaseFile,
    latestAssetUrl,
    UpdateUnreachable,
    zipUrl,
    type LatestAsset,
} from './release-fetch.js';
import {
    checkManifest,
    checkStatement,
    keyIdOf,
    sha256Hex,
    UpdateRefused,
    type SeenStatement,
    type UpdateManifest,
} from './signed-files.js';
import type { KeptNotes } from './kept-notes.js';
import type { SettingsUpdater } from './settings-updater.js';
import { clearPutBack, wasPutBack } from './put-back.js';
import { forgetPassedPutBack, newer, recordPutBack, versionPutBack } from './put-back-record.js';
import {
    checkZip,
    hasStaged,
    removeLeftovers,
    removeStaged,
    stageBuild,
    unstage,
} from './staged-build.js';
import {
    FIRST_STATE,
    readUpdateState,
    writeUpdateState,
    type UpdateState,
} from './update-state.js';
import { higherStatement, type StatementRecord } from './statement-record.js';

/*
 * The tester build's updater (docs/specs/updates.md, UPDATES-08..16). It checks the core's signed
 * releases, stages a checked build in update/next, and hands it to the launcher (Mabel.cmd) by
 * stopping with exit code 75; it never writes the running build's files. One check at a time.
 */

const log = createDebug('mabel:updates');

export const FIRST_CHECK_AFTER_MS = 60 * 1000;
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** a check that couldn't finish (the network, the disk) is tried again after this */
export const RETRY_FAILED_AFTER_MS = 60 * 60 * 1000;
const SMALL_FILE_BYTES = 4 * 1024;
const MANIFEST_MAX_BYTES = 4 * 1024 * 1024;

export interface UpdaterOptions {
    /** `<MABEL_APP_DIR>/update` */
    updateDir: string;
    /** the record of the newest statement, shared with the plugin list (PLUGINS-14): the one the
     * list is given. Left out, the updater keeps only its own state.json (older behaviour). The
     * record is never inside `update/`: the launcher removes what it does not know there. */
    record?: StatementRecord;
    /** what the switch is before anything is saved (UPDATES-08): on when left out */
    startsOn?: boolean;
    /** the notes of the last release found, for the page to show once it runs (UPDATES-39) */
    notes?: KeptNotes;
    /** the version this build is */
    installed: string;
    /** the built-in root public key, or null (UPDATES-07) */
    rootKey: string | null;
    /** the lowest statement this build accepts (UPDATES-35): what a fresh install holds before it
     * has seen any. `null` is said on purpose, never left out */
    floor: SeenStatement | null;
    /** for the signed files: a short timeout */
    fetch: FetchFn;
    /** for the zip, tens of megabytes: a timeout a slow link can meet */
    fetchZip: FetchFn;
    /** wall clock, ms since the epoch */
    now: () => number;
    isGameRead: () => boolean;
    /** stops the daemon with exit code 75, for the launcher to swap the builds */
    restart: () => void;
}

/** How a check treats what it finds: `look` stages nothing (the switch is off), `auto` stages
 * but not a version the tester went back from, `install` stages anything newer. */
type CheckMode = 'look' | 'auto' | 'install';

/** A check that couldn't finish, or that refused what it found. */
type CheckProblem = Extract<UpdateStatus, { kind: 'failed' | 'refused' }>;

export class Updater implements SettingsUpdater {
    private state: UpdateState = FIRST_STATE;
    /** update/state.json is there but can't be read: everything is refused (UPDATES-20) */
    readonly unreadable: boolean = false;
    private running: Promise<void> | null = null;
    private readonly startedAt: number;
    /** whether this run has checked by itself yet: once a minute after the start (UPDATES-09) */
    private checkedThisRun = false;
    /* the build the launcher couldn't put in place before this start, by its manifest's hash: what
     * `handedOver` names once this run hands one over itself, so it is kept apart */
    private notPutInPlace: string | null = null;
    /* what the last check came to where the record went on saying a put back (UPDATES-26). In memory
     * only: the record's shape is fixed (UPDATES-25), and every start checks within a minute */
    private overPutBack: CheckProblem | null = null;
    /** the player's own Install or Try again failed, and no check has run since: the page says why */
    private pressFailed = false;

    constructor(private readonly opts: UpdaterOptions) {
        this.startedAt = opts.now();
        try {
            this.state = readUpdateState(opts.updateDir, opts.startsOn);
        } catch (e) {
            /* Reported: an unreadable record refuses every update and Settings says so
             * ('state-unreadable'); the build waiting in update/next goes with it */
            this.unreadable = true;
            log('update/state.json unreadable: %O', e);
            /* the launcher swaps in whatever waits in update/next: with no record to say what it
             * is, it waits no longer (UPDATES-20 refuses every install) */
            try {
                removeStaged(opts.updateDir);
            } catch (e2) {
                /* the removal is what keeps the launcher from swapping in update/next with no
                 * record of it (UPDATES-20): when it fails, that build installs at the next
                 * start, so the start fails with it rather than log and go on */
                throw new Error(
                    'a downloaded update could not be removed and will install at the next start unless update/next is deleted by hand',
                    { cause: e2 },
                );
            }
            return;
        }
        try {
            this.reconcile();
        } catch (e) {
            /* Recovered: a disk that refuses the record at the start stops updates, never Mabel */
            console.error('[updates] update/state.json not written at the start:', e);
            this.state = { ...this.state, outcome: outcomeOf(e) };
        }
    }

    /* the state after a start: a build the launcher swapped in, or one it couldn't */
    private reconcile(): void {
        try {
            removeLeftovers(this.opts.updateDir);
        } catch (e) {
            /* Recovered: out of the launcher's reach (it swaps in only update/next): tried again next start */
            console.error('[updates] a leftover under update/ not removed yet:', e);
        }
        const s = { ...this.state };
        const installed = this.opts.installed;
        /* named before the lines below clear what names it */
        const putBack = wasPutBack(this.opts.updateDir)
            ? { version: versionPutBack(s, installed) }
            : null;
        if (s.newestRun !== null && compareVersions(s.newestRun, installed) > 0)
            s.holdThrough = newer(s.holdThrough, s.newestRun);
        else s.newestRun = installed;
        const staged = s.staged;
        if (staged) {
            const behind = compareVersions(staged.version, installed) <= 0;
            if (behind || !hasStaged(this.opts.updateDir)) {
                /* the launcher put it in place, but this older build runs: the tester went back
                 * (it crashed before it could record itself), so it isn't staged by itself again */
                if (!behind && s.handedOver === staged.manifestSha256)
                    s.holdThrough = newer(s.holdThrough, staged.version);
                removeStaged(this.opts.updateDir);
                if (staged.version === installed) s.outcome = { kind: 'up-to-date' };
                else if (s.outcome.kind === 'ready') s.outcome = { kind: 'not-checked' };
                s.staged = null;
                s.handedOver = null;
            } else if (s.handedOver === staged.manifestSha256) {
                s.outcome = { kind: 'install-failed', version: staged.version };
                this.notPutInPlace = staged.manifestSha256;
            }
        }
        forgetPassedPutBack(s, installed);
        if (putBack) this.recordPutBack(s, putBack.version);
        try {
            this.save(s);
        } catch (e) {
            /* Recovered: this run still holds what it found; the note waits for a start that can write */
            console.error('[updates] update/state.json not written at the start:', e);
            this.state = { ...s, outcome: outcomeOf(e) };
            return;
        }
        clearPutBack(this.opts.updateDir, line => console.error(line));
    }

    /* a note the last start couldn't remove is recorded already: once is enough */
    private recordPutBack(s: UpdateState, version: string | null): void {
        if (s.outcome.kind === 'put-back') return;
        recordPutBack(s, version);
        /* with no version to hold, nothing may install by itself, as when the switch goes off */
        if (version === null) unstage(this.opts.updateDir);
    }

    private save(next: UpdateState): void {
        writeUpdateState(this.opts.updateDir, next);
        this.state = next;
    }

    /** What Settings → Updates shows. */
    view(): UpdaterView {
        const installedNotes = this.opts.notes?.of(this.opts.installed) ?? null;
        const status = this.status();
        const { staged } = this.state;
        const waits = staged !== null && staged.manifestSha256 !== this.notPutInPlace;
        const last = this.lastCheck();
        const saysVersion = status.kind === 'put-back' || status.kind === 'install-failed';
        return {
            updater: true,
            installed: this.opts.installed,
            on: !this.unreadable && this.state.on,
            /* unknown when the record can't be read: not "never" */
            lastCheckAt: this.unreadable ? null : this.state.lastCheckAt,
            status,
            staged: waits ? { version: staged.version, notes: staged.notes } : null,
            ...(saysVersion && last.kind === 'failed' && { checkFailed: last.reason }),
            ...(installedNotes !== null && { installedNotes }),
        };
    }

    private status(): UpdateStatus {
        if (this.opts.rootKey === null) return { kind: 'no-key' };
        if (this.unreadable) return { kind: 'state-unreadable' };
        if (this.running) return { kind: 'checking' };
        /* a refusal is said over everything; the next good check says the put back again */
        if (this.overPutBack?.kind === 'refused') return this.overPutBack;
        return this.failedInstall() ?? this.state.outcome;
    }

    private lastCheck(): UpdateStatus {
        return this.overPutBack ?? this.state.outcome;
    }

    /* what the record says after a check: a version put back stays said over a check that couldn't
     * finish, or the next one would find it "available", with the switch on and nothing to press */
    private recorded(outcome: UpdateStatus): UpdateStatus {
        const said = this.state.outcome;
        const isProblem = outcome.kind === 'failed' || outcome.kind === 'refused';
        const keeps = isProblem && said.kind === 'put-back' && said.version !== null;
        this.overPutBack = keeps ? outcome : null;
        return keeps ? said : outcome;
    }

    /* an install that failed stays said, whatever a check finds since: that build still waits, and
     * only Install now tries it again (UPDATES-43). Not over a newer version, a refusal, or why the
     * player's own press came to nothing. */
    private failedInstall(): UpdateStatus | null {
        const { staged, outcome } = this.state;
        if (staged === null || staged.manifestSha256 !== this.notPutInPlace) return null;
        if (outcome.kind === 'available' || outcome.kind === 'refused') return null;
        if (outcome.kind === 'failed' && this.pressFailed) return null;
        return { kind: 'install-failed', version: staged.version };
    }

    /** Why updates can't be used at all, or null: the routes answer 409 with it. */
    refusedWhy(): string | null {
        if (this.opts.rootKey === null) return 'this build has no update key';
        if (this.unreadable) return "the update record can't be read";
        return null;
    }

    setOn(on: boolean): void {
        const why = this.refusedWhy();
        guard(!why, `updates are off: ${why}`);
        if (on) {
            /* "Updates were turned off" no longer holds once they're on again */
            const said = this.state.outcome;
            const unnamed = said.kind === 'put-back' && said.version === null;
            this.save({ ...this.state, on, ...(unnamed && { outcome: { kind: 'not-checked' } }) });
            /* the next tick checks, whenever the last check was */
            this.checkedThisRun = false;
            return;
        }
        /* off means nothing installs: the launcher swaps in whatever waits in update/next, so it
         * goes before the record stops naming it, and goes even when the record names nothing
         * (a check whose record write failed after staging) (UPDATES-23) */
        unstage(this.opts.updateDir);
        const staged = this.state.staged;
        const off = { ...this.state, on, staged: null, handedOver: null };
        try {
            this.save(
                staged ? { ...off, outcome: { kind: 'discarded', version: staged.version } } : off,
            );
        } catch (e) {
            /* the build is gone though the switch wasn't saved: never "ready" for a build that
             * isn't there, nor handed to the launcher (the next start drops it from the record) */
            this.state = { ...this.state, staged: null, handedOver: null, outcome: outcomeOf(e) };
            throw e;
        }
        try {
            removeLeftovers(this.opts.updateDir);
        } catch (e) {
            /* Recovered: already out of the launcher's reach and off the record: the next start removes
             * it (`reconcile`), so the switch did go off */
            console.error('[updates] a discarded build not removed yet:', e);
        }
    }

    /** Check now (UPDATES-09): stages only while the switch is on. */
    checkNow(): Promise<void> {
        return this.check(this.state.on ? 'auto' : 'look');
    }

    /** Install now (UPDATES-15): the staged build, or what a check stages first. Where the page offers
     * a version newer than the one staged, that one or nothing. */
    async installNow(): Promise<void> {
        const { staged, outcome } = this.state;
        const passedOver = outcome.kind === 'available' ? staged : null;
        if (!staged || passedOver) await this.check('install');
        const now = this.state.staged;
        if (now && now.manifestSha256 !== passedOver?.manifestSha256) this.handOver();
    }

    /** The tester's yes to one release, which installs it. No build holds a plugin now, so no
     * release waits for a yes (PLUGINS-71); the route stays until the page's button goes. */
    async accept(manifestSha256: string): Promise<void> {
        await this.check('install');
        if (this.state.staged?.manifestSha256 === manifestSha256) this.handOver();
    }

    /** Every minute: the switch's checks, and the install once no game is being read. */
    async tick(): Promise<void> {
        if (!this.state.on || this.refusedWhy()) return;
        const now = this.opts.now();
        if (now - this.startedAt >= FIRST_CHECK_AFTER_MS && this.due(now)) {
            this.checkedThisRun = true;
            await this.check('auto');
        }
        const staged = this.state.staged;
        if (staged && this.state.handedOver !== staged.manifestSha256 && !this.opts.isGameRead())
            this.handOver();
    }

    /* once each run, then daily; a check that couldn't finish, hourly */
    private due(now: number): boolean {
        const last = this.state.lastCheckAt;
        /* ahead of the clock is due: a clock that was wrong must not stop the checks */
        if (!this.checkedThisRun || last === null || last > now) return true;
        const wait = this.lastCheck().kind === 'failed' ? RETRY_FAILED_AFTER_MS : CHECK_EVERY_MS;
        return now - last >= wait;
    }

    private handOver(): void {
        const staged = this.state.staged;
        if (!staged) return;
        try {
            const { version, notes, manifestSha256 } = staged;
            const tried = this.notPutInPlace === manifestSha256;
            this.save({
                ...this.state,
                handedOver: manifestSha256,
                ...(tried && { outcome: { kind: 'ready', version, notes } }),
            });
            this.notPutInPlace = null;
        } catch (e) {
            /* not handed over: the page says why, rather than "ready" on every Install now */
            this.state = { ...this.state, outcome: outcomeOf(e) };
            this.pressFailed = true;
            throw e;
        }
        log('handing %s to the launcher', staged.version);
        this.opts.restart();
    }

    /* one check at a time: a second caller waits for the running one; Install now and a yes
     * then run their own, since a daily or look-only check stages nothing they asked for */
    private check(mode: CheckMode): Promise<void> {
        const why = this.refusedWhy();
        if (why) return Promise.reject(new Error(`updates are off: ${why}`));
        if (this.running) {
            if (mode !== 'install') return this.running;
            const after = () => this.check(mode);
            return this.running.then(after, after);
        }
        this.running = this.runCheck(mode).finally(() => {
            this.running = null;
        });
        return this.running;
    }

    private async runCheck(mode: CheckMode): Promise<void> {
        let outcome: UpdateStatus;
        try {
            outcome = await this.findUpdate(mode);
        } catch (e) {
            /* Recovered: a failed check becomes the recorded outcome (outcomeOf), so the player
             * sees why */
            outcome = outcomeOf(e);
        }
        const next = {
            ...this.state,
            outcome: this.recorded(outcome),
            lastCheckAt: this.opts.now(),
        };
        try {
            this.save(next);
        } catch (e) {
            /* Recovered: the page still learns the check ended, and why, though the record wasn't written */
            console.error('[updates] update/state.json not written:', e);
            this.state = { ...next, outcome: this.recorded(outcomeOf(e)) };
        }
        this.pressFailed = mode === 'install' && this.lastCheck().kind === 'failed';
    }

    private get(name: LatestAsset, maxBytes: number): Promise<Buffer> {
        return fetchReleaseFile(this.opts.fetch, latestAssetUrl(name), maxBytes);
    }

    /* the statement, then the manifest, checked in that order (UPDATES-11, 13) */
    private async signedManifest(
        rootKey: string,
    ): Promise<{ manifest: UpdateManifest; sha256: string }> {
        const { record } = this.opts;
        const statementBytes = await this.get('release-key.json', SMALL_FILE_BYTES);
        const statementSig = await this.get('release-key.json.sig', SMALL_FILE_BYTES);
        const statement = checkStatement(
            { bytes: statementBytes, signature: statementSig },
            rootKey,
            higherStatement(
                this.opts.floor,
                higherStatement(this.state.statement, record?.seen() ?? null),
            ),
            this.opts.now(),
        );
        const verified = { serial: statement.serial, sha256: sha256Hex(statementBytes) };
        /* the record both roads share first: state.json is written back whole at every save */
        record?.raise({
            ...verified,
            keyId: statement.releaseKey === null ? null : keyIdOf(statement.releaseKey),
        });
        this.save({ ...this.state, statement: verified });
        const releaseKey = statement.releaseKey;
        if (releaseKey === null) throw new UpdateRefused('no-release-key');
        const fetchManifest = async () => {
            const bytes = await this.get('update-manifest.json', MANIFEST_MAX_BYTES);
            const sig = await this.get('update-manifest.json.sig', SMALL_FILE_BYTES);
            return { manifest: checkManifest(bytes, sig, releaseKey), sha256: sha256Hex(bytes) };
        };
        /* four downloads can straddle a release being published: once more before refusing */
        return fetchManifest().catch((e: unknown) => {
            if (e instanceof UpdateRefused && e.reason === 'manifest-signature')
                return fetchManifest();
            throw e;
        });
    }

    /* what a check that stages nothing says (notes null: the installed version): a put back
     * stays said, whatever the switch, while a check finds that version or an older (UPDATES-26) */
    private unstaged(mode: CheckMode, version: string, notes: string | null): UpdateStatus {
        const said = this.state.outcome;
        if (
            mode !== 'install' &&
            said.kind === 'put-back' &&
            said.version !== null &&
            compareVersions(version, said.version) <= 0
        )
            return said;
        return notes === null ? { kind: 'up-to-date' } : { kind: 'available', version, notes };
    }

    private switchedOff(mode: CheckMode): boolean {
        return mode === 'auto' && !this.state.on;
    }

    /* what a check the switch stopped says: "discarded" stays, if turning it off discarded one */
    private offOutcome(version: string, notes: string): UpdateStatus {
        const now = this.state.outcome;
        return now.kind === 'discarded' ? now : { kind: 'available', version, notes };
    }

    private async findUpdate(mode: CheckMode): Promise<UpdateStatus> {
        const rootKey = this.opts.rootKey;
        if (rootKey === null) return { kind: 'no-key' };
        const { manifest, sha256 } = await this.signedManifest(rootKey);
        const { version, notes } = manifest;
        const vsInstalled = compareVersions(version, this.opts.installed);
        if (vsInstalled >= 0) this.opts.notes?.keep({ version, notes });
        if (vsInstalled === 0) return this.unstaged(mode, version, null);
        if (vsInstalled < 0) throw new UpdateRefused('older-version');
        const staged = this.state.staged;
        if (
            staged &&
            (staged.manifestSha256 === sha256 || compareVersions(version, staged.version) <= 0)
        )
            return { kind: 'ready', version: staged.version, notes: staged.notes };
        const held =
            this.state.holdThrough !== null &&
            compareVersions(version, this.state.holdThrough) <= 0;
        if (mode === 'look' || (mode === 'auto' && held))
            return this.unstaged(mode, version, notes);
        /* the switch went off while this check ran: it downloads and stages nothing (UPDATES-23) */
        if (this.switchedOff(mode)) return this.offOutcome(version, notes);
        const zip = await fetchReleaseFile(this.opts.fetchZip, zipUrl(version), manifest.zip.size);
        const files = checkZip(zip, manifest);
        if (this.switchedOff(mode)) return this.offOutcome(version, notes);
        stageBuild(this.opts.updateDir, files);
        this.save({
            ...this.state,
            staged: { version, manifestSha256: sha256, notes },
            handedOver: null,
        });
        log('staged %s', version);
        return { kind: 'ready', version, notes };
    }
}

/** A failed check's outcome: a refusal, the network, the disk, or anything else (in the window). */
function outcomeOf(e: unknown): UpdateStatus {
    if (e instanceof UpdateRefused) return { kind: 'refused', reason: e.reason };
    if (e instanceof UpdateUnreachable) {
        log('update check: %s', e.message);
        return { kind: 'failed', reason: 'unreachable' };
    }
    console.error('[updates] the check failed:', e);
    return { kind: 'failed', reason: isDiskError(e) ? 'disk' : 'internal' };
}
