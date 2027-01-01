import { listCheckDue } from './check-due.js';

/*
 * When the signed plugin list is asked for (PLUGINS-21), as one pure decision: the caller says
 * what moment it is and what the PC holds, and gets a closed answer. Nothing here reads a clock
 * or a file.
 */

export interface ListCheckInput {
    now: number;
    /** when the last check ended, whatever its outcome; null when none was recorded */
    lastCheck: number | null;
    /** a plugin of the core's index is installed */
    installedFromIndex: boolean;
    /** the first start has a wanted install to make (PLUGINS-06) */
    firstStartWanted: boolean;
    /** the player pressed Check now */
    checkNow: boolean;
    /** Settings → Plugins → "Check for plugin updates" */
    switchOn: boolean;
    testerBuild: boolean;
    /** this moment is Mabel's own daily check (UPDATES-09), not the start or Settings opening */
    dailyCheckDue: boolean;
}

export type ListCheckWanted = 'ask' | 'switch-off' | 'no-index-plugin' | 'not-a-moment' | 'not-due';

export function listCheckWanted(i: ListCheckInput): ListCheckWanted {
    if (i.checkNow) return 'ask';
    if (!i.switchOn) return 'switch-off';
    if (i.dailyCheckDue && !i.testerBuild) return 'not-a-moment';
    if (!i.installedFromIndex && !i.firstStartWanted) return 'no-index-plugin';
    return listCheckDue(i.lastCheck, i.now) ? 'ask' : 'not-due';
}
