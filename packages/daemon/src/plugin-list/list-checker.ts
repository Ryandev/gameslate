import createDebug from 'debug';
import { readLastCheck, writeLastCheck, type LastCheck } from './last-check.js';
import { listCheckWanted, type ListCheckWanted } from './list-check-wanted.js';
import { readPluginList, type ListOutcome, type ReadListOptions } from './read-list.js';

const log = createDebug('mabel:plugin-list');

/*
 * The one place that asks for the signed plugin list (PLUGINS-21): the daemon's start, Settings →
 * Plugins opening and Check now come here, each says which moment it is, and `listCheckWanted`
 * decides. Every ask, whatever its outcome, records its time in the last-check file.
 */

export type CheckMoment = 'start' | 'settings-opened' | 'daily-check' | 'check-now';

export type ListCheckResult =
    { asked: true; outcome: ListOutcome } | { asked: false; why: Exclude<ListCheckWanted, 'ask'> };

export interface ListCheckerOptions {
    /** how the list is read; `dir` also holds the last-check file */
    read: ReadListOptions;
    /** the settings file's "Check for plugin updates", on unless the player turned it off */
    switchOn: () => boolean;
    /** a plugin of the core's index is installed */
    installedFromIndex: () => boolean;
    /** the installer's choice has a plugin still to install (PLUGINS-06) */
    firstStartWanted: () => boolean;
    testerBuild: boolean;
}

const outcomeRecord = (outcome: ListOutcome, at: number): LastCheck => ({
    at,
    outcome: outcome.kind === 'current' ? 'current' : outcome.kind,
    reason: outcome.kind === 'refused' ? outcome.reason : null,
});

const newest = (first: number | null, second: number | null): number | null => {
    if (first === null) return second;
    if (second === null) return first;
    return Math.max(first, second);
};

export class PluginListChecker {
    /* when this run last asked, kept in memory too: a disk that refuses the last-check file, or a
     * read that throws, must not make every Settings open a request (PLUGINS-21) */
    private lastAskedAt: number | null = null;

    constructor(private readonly o: ListCheckerOptions) {}

    /** Asks for the list when the rules of PLUGINS-21 say this moment should. Never throws on a
     * state it can't read: that is the outcome. A bug throws. */
    async check(moment: CheckMoment): Promise<ListCheckResult> {
        const { read } = this.o;
        const now = read.now();
        const last = readLastCheck(read.dir);
        const wanted = listCheckWanted({
            now,
            /* Recovered: a damaged file says nothing of when, so the check is due and its write
             * puts a good file over it */
            lastCheck: newest(last.kind === 'read' ? last.check.at : null, this.lastAskedAt),
            installedFromIndex: this.o.installedFromIndex(),
            firstStartWanted: moment === 'start' && this.o.firstStartWanted(),
            checkNow: moment === 'check-now',
            switchOn: this.o.switchOn(),
            testerBuild: this.o.testerBuild,
            dailyCheckDue: moment === 'daily-check',
        });
        if (wanted !== 'ask') return { asked: false, why: wanted };
        this.lastAskedAt = now;
        const outcome = await readPluginList(read);
        const written = writeLastCheck(read.dir, outcomeRecord(outcome, read.now()));
        if (written === 'unwritable') log('the time of the plugin list check was not kept');
        return { asked: true, outcome };
    }
}
