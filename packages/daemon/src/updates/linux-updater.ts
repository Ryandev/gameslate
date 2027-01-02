import fs from 'node:fs';
import path from 'node:path';
import {
    compareVersions,
    PluginVersionSchema,
    type LinuxAsked,
    type LinuxOutcome,
} from '@mabelguide/sdk';
import type { FetchFn } from '../install/fetch-plugin.js';
import { isDiskError } from './disk-error.js';
import type { LinuxEntry } from './linux-entry.js';
import { fetchRelease, newestRelease, type ReadyRelease } from './linux-release.js';
import { takeRequest } from './linux-requests.js';
import { LinuxUpdateFolder, UpdateRecordUnreadable, type Attempt } from './linux-update-folder.js';
import { UpdateUnreachable } from './release-fetch.js';
import { UpdateRefused, type SeenStatement } from './signed-files.js';
import { StatementRecordUnwritable, updateStatementRecord } from './statement-record.js';

/*
 * `mabel.mjs apply-update`, which mabel-update.service runs outside Mabel's sandbox: takes the request
 * the boxed-in Mabel left, fetches and checks the newest release, has that release's own installer
 * swap it in, and writes how it went (docs/specs/linux-install.md, "Updating itself").
 */

/** What install-release.sh ends with under `--update` and `--recover` (LINUXINSTALL-57). */
const INSTALLER_ENDS = {
    installed: 0,
    unchanged: 10,
    putBack: 11,
    half: 12,
    busy: 13,
    silent: 14,
    putBackCrashed: 15,
    putBackNoAnswer: 16,
} as const;

/** What the running Mabel says of games: null when it didn't answer. */
export type GameAnswer = { reading: boolean } | null;

export interface LinuxUpdaterOptions {
    /** the installed Mabel's folder, `~/.local/share/mabel` */
    dataDir: string;
    /** Mabel's runtime folder, where the requests are */
    requestDir: string;
    /** the version of the Mabel that runs this */
    ownVersion: string;
    rootKey: string | null;
    floor: SeenStatement | null;
    now: () => number;
    fetch: FetchFn;
    /** the same, with the time a large download needs */
    fetchLarge: FetchFn;
    askGame: () => Promise<GameAnswer>;
    /** the Updates switch as saved now; throws when it can't be read */
    isSwitchOn: () => boolean;
    /** runs a program to its end, its words in the journal: its exit code, null when it was killed */
    run: (program: string, args: readonly string[]) => Promise<number | null>;
}

const wentWrong = (reason: 'busy' | 'no-answer' | 'silent' | 'internal'): LinuxOutcome => ({
    kind: 'failed',
    reason,
});

function outcomeOf(e: unknown): LinuxOutcome {
    console.error('[updates] the update stopped:', e);
    if (e instanceof UpdateRefused) return { kind: 'refused', reason: e.reason };
    if (e instanceof UpdateUnreachable) return { kind: 'failed', reason: 'unreachable' };
    if (e instanceof UpdateRecordUnreadable) return { kind: 'off', reason: 'record-unreadable' };
    if (e instanceof StatementRecordUnwritable || isDiskError(e))
        return { kind: 'failed', reason: 'disk' };
    return wentWrong('internal');
}

export class LinuxUpdater {
    private readonly folder: LinuxUpdateFolder;

    constructor(private readonly opts: LinuxUpdaterOptions) {
        this.folder = new LinuxUpdateFolder(path.join(opts.dataDir, 'update'));
    }

    /** One run of the unit: what a stop left is said, then what was asked for is done. */
    async run(): Promise<void> {
        /* the room a stopped run's downloads take, before anything is written */
        this.folder.emptyWork();
        const stillHalf = this.closeInterrupted();
        this.folder.clearWork();
        let asked: LinuxAsked | null;
        try {
            asked = takeRequest(this.opts.requestDir);
        } catch (e) {
            /* Recovered: what was asked can't be told, and nothing is installed */
            console.error("[updates] the request can't be taken away:", e);
            if (!stillHalf) this.say('now', wentWrong('internal'));
            return;
        }
        /* only the repair note's line helps now (LINUXINSTALL-72): this Mabel may be half of each. The unit
         * has just tried to put the old one back, and stopped Mabel for it, which took a tap's request away */
        if (stillHalf || asked === null) return;
        let outcome: LinuxOutcome;
        try {
            outcome = await this.update(asked);
        } catch (e) {
            /* Recovered: the reason is the outcome Settings shows */
            outcome = outcomeOf(e);
        }
        /* emptied first: on a full disk the result has no room until then. The folder itself goes last, for
         * a login that finds it knows that a run was stopped (LINUXINSTALL-68) */
        this.folder.emptyWork();
        this.say(asked, outcome);
        /* kept while half of it is in: the next login puts the old one back, then says so */
        if (outcome.kind !== 'half-installed') this.folder.endAttempt();
        this.folder.clearWork();
    }

    private installedVersion(): string | null {
        const file = path.join(this.opts.dataDir, '.mabel-version');
        if (!fs.existsSync(file)) return null;
        const version = PluginVersionSchema.safeParse(fs.readFileSync(file, 'utf8').trim());
        return version.success ? version.data : null;
    }

    private swapIsOpen(): boolean {
        return fs.existsSync(path.join(this.opts.dataDir, '.swap/mark'));
    }

    private say(
        asked: LinuxAsked,
        outcome: LinuxOutcome,
        installed = this.installedVersion(),
    ): void {
        console.error(`[updates] ${JSON.stringify(outcome)}`);
        this.folder.say({
            format: 1,
            at: this.opts.now(),
            asked,
            installed: installed ?? this.opts.ownVersion,
            outcome,
        });
    }

    /* A run that was stopped (the PC went off) left its last word: by now the unit has put an open swap
     * right, or couldn't, and then this is true. */
    private closeInterrupted(): boolean {
        try {
            return this.sayInterrupted();
        } catch (e) {
            /* Recovered: it couldn't be written (a full disk), and the next run says it */
            console.error("[updates] how the last try ended can't be written:", e);
            return this.swapIsOpen();
        }
    }

    private sayInterrupted(): boolean {
        let attempt: Attempt | null;
        try {
            attempt = this.folder.attempt();
        } catch (e) {
            /* Recovered: what was tried is unknown, so only what is on the disk is said */
            console.error('[updates] the record of the last try is unreadable:', e);
            this.folder.endAttempt();
            attempt = null;
        }
        if (attempt === null) {
            const last = this.folder.result();
            if (last?.outcome.kind === 'working') this.say(last.asked, wentWrong('internal'));
            if (last?.outcome.kind === 'installed') this.sayIfPutBack(last.asked, last.outcome);
            return false;
        }
        const outcome = this.whatIsIn(attempt, 'interrupted');
        this.say(attempt.asked, outcome, this.installedVersion() ?? attempt.from);
        if (outcome.kind === 'half-installed') return true;
        /* gone first: a stop in between must not count this one twice */
        this.folder.endAttempt();
        if (outcome.kind === 'put-back') this.countInterruption(attempt.version);
        return false;
    }

    /* an update that went in with its mark left behind (a disk that failed) is put back at the next login */
    private sayIfPutBack(asked: LinuxAsked, { version }: { version: string }): void {
        const installed = this.installedVersion();
        if (installed === null || compareVersions(installed, version) >= 0) return;
        this.say(asked, { kind: 'put-back', version, why: 'interrupted' });
    }

    /* a put-back is a put-back whether or not it can be remembered */
    private hold(version: string): void {
        try {
            this.folder.hold(version);
        } catch (e) {
            /* Recovered: the switch may try this version once more, and it is put back again */
            console.error(`[updates] ${version} can't be remembered as put back:`, e);
        }
    }

    /* A logout or a shutdown is no fault of the release, so the switch tries it again. One that is stopped
     * twice may be what hangs the PC: then it is left alone */
    private countInterruption(version: string): void {
        try {
            if (this.folder.interruptedAgain(version)) this.hold(version);
        } catch (e) {
            /* Recovered: the next stop of it counts as the first */
            console.error(`[updates] the stop of ${version} can't be remembered:`, e);
        }
    }

    /* read from the disk, for a run whose installer didn't say how it ended */
    private whatIsIn(attempt: Attempt, why: 'failed' | 'interrupted'): LinuxOutcome {
        const { version, from } = attempt;
        if (this.swapIsOpen()) return { kind: 'half-installed', version };
        const installed = this.installedVersion();
        if (installed !== null && compareVersions(installed, version) >= 0)
            return { kind: 'installed', version: installed, from };
        return { kind: 'put-back', version, why };
    }

    private async update(asked: LinuxAsked): Promise<LinuxOutcome> {
        const installed = this.installedVersion();
        if (installed === null) return { kind: 'off', reason: 'not-a-release' };
        const { rootKey } = this.opts;
        if (rootKey === null) return { kind: 'off', reason: 'no-key' };
        /* there before the first "working" and gone after the last: a login that finds it knows that a
         * run was stopped (LINUXINSTALL-68) */
        const work = this.folder.freshWork();
        this.say(asked, { kind: 'working', step: 'checking', version: null });
        const record = updateStatementRecord(this.folder.dir);
        const entry = await newestRelease({ ...this.opts, rootKey, record });
        const { version } = entry;
        const newer = compareVersions(version, installed);
        if (newer === 0) return { kind: 'up-to-date' };
        if (newer < 0) throw new UpdateRefused('older-version');
        if (asked === 'now') this.folder.dropUnreadableHold();
        if (asked === 'idle' && this.folder.isHeld(version)) return { kind: 'held', version };
        this.say(asked, { kind: 'working', step: 'downloading', version });
        const ready = await this.download(entry, work);
        if (asked === 'idle') {
            /* the last thing before the swap: a download can take longer than starting a game */
            const game = await this.opts.askGame();
            if (!this.switchIsStillOn()) return { kind: 'switched-off', version };
            if (game === null) return wentWrong('no-answer');
            if (game.reading) return { kind: 'game-running', version };
        }
        return this.install(ready, { asked, version, from: installed });
    }

    /* Mabel's word is only ever taken to stop: on installs nothing that wasn't asked for and checked */
    private switchIsStillOn(): boolean {
        try {
            return this.opts.isSwitchOn();
        } catch (e) {
            /* Recovered: a switch that can't be read stops the update, as off does */
            console.error("[updates] the Updates switch can't be read:", e);
            return false;
        }
    }

    private download(entry: LinuxEntry, work: string): Promise<ReadyRelease> {
        const { dataDir, fetchLarge, run } = this.opts;
        return fetchRelease(
            entry,
            { work, dataDir },
            {
                fetchLarge,
                unpackNode: async (archive, into) => {
                    const args = ['-xzf', archive, '--strip-components=1', '-C', into];
                    /* the sha256 matched, so it is the disk that couldn't take it */
                    if ((await run('tar', args)) !== 0)
                        throw new StatementRecordUnwritable("Node couldn't be unpacked");
                },
            },
        );
    }

    private async install(ready: ReadyRelease, attempt: Attempt): Promise<LinuxOutcome> {
        const { version, from, asked } = attempt;
        this.say(asked, { kind: 'working', step: 'installing', version });
        this.folder.startAttempt(attempt);
        const node = ['--node', ready.nodeDir, '--node-sha256', ready.nodeSha256];
        const code = await this.opts.run('sh', [ready.installer, '--update', ...node]);
        switch (code) {
            case INSTALLER_ENDS.installed:
                return { kind: 'installed', version, from };
            case INSTALLER_ENDS.unchanged:
                return wentWrong('internal');
            case INSTALLER_ENDS.putBack:
                return this.putBack(version, 'failed');
            case INSTALLER_ENDS.putBackCrashed:
                return this.putBack(version, 'crashed');
            case INSTALLER_ENDS.putBackNoAnswer:
                return this.putBack(version, 'no-answer');
            case INSTALLER_ENDS.half:
                this.hold(version);
                return { kind: 'half-installed', version };
            case INSTALLER_ENDS.busy:
                return wentWrong('busy');
            case INSTALLER_ENDS.silent:
                return this.oldIsSilent(version);
            case null:
            default:
                return this.afterUnknownEnd(attempt);
        }
    }

    private putBack(version: string, why: 'failed' | 'crashed' | 'no-answer'): LinuxOutcome {
        this.hold(version);
        return { kind: 'put-back', version, why };
    }

    /* the old install is back whole and doesn't answer: the switch doesn't try `version` again */
    private oldIsSilent(version: string): LinuxOutcome {
        this.hold(version);
        return wentWrong('silent');
    }

    /* the installer was killed, or is a later one with an end this Mabel doesn't know */
    private async afterUnknownEnd(attempt: Attempt): Promise<LinuxOutcome> {
        if (this.swapIsOpen()) {
            const installer = path.join(this.opts.dataDir, '.swap/install-release.sh');
            const code = await this.opts.run('sh', [installer, '--recover']);
            if (code === INSTALLER_ENDS.silent) return this.oldIsSilent(attempt.version);
            /* any other end is read from the disk, below */
        }
        const outcome = this.whatIsIn(attempt, 'failed');
        if (outcome.kind !== 'installed') this.hold(attempt.version);
        return outcome;
    }
}
