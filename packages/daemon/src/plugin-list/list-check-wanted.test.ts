import { describe, expect, it } from 'vitest';
import { LIST_CHECK_EVERY_MS } from './check-due.js';
import { listCheckWanted, type ListCheckInput, type ListCheckWanted } from './list-check-wanted.js';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const OLD = NOW - LIST_CHECK_EVERY_MS - 1;

/* an ordinary automatic moment: due, switch on, an index plugin installed */
const base: ListCheckInput = {
    now: NOW,
    lastCheck: OLD,
    installedFromIndex: true,
    firstStartWanted: false,
    checkNow: false,
    switchOn: true,
    testerBuild: false,
    dailyCheckDue: false,
};

describe('when the plugin list is asked for (PLUGINS-21)', () => {
    const rows: [string, Partial<ListCheckInput>, ListCheckWanted][] = [
        ['an index plugin installed, last check over a day ago', {}, 'ask'],
        ['never checked', { lastCheck: null }, 'ask'],
        ['exactly a day ago', { lastCheck: NOW - LIST_CHECK_EVERY_MS }, 'ask'],
        ['a check ahead of the clock is due', { lastCheck: NOW + 1000 }, 'ask'],
        ['a check under a day ago', { lastCheck: NOW - LIST_CHECK_EVERY_MS + 1 }, 'not-due'],
        ['no index plugin installed', { installedFromIndex: false }, 'no-index-plugin'],
        [
            'no index plugin but a wanted install at the first start',
            { installedFromIndex: false, firstStartWanted: true, lastCheck: null },
            'ask',
        ],
        [
            'a wanted install at the first start, already checked today',
            { installedFromIndex: false, firstStartWanted: true, lastCheck: NOW - 1000 },
            'not-due',
        ],
        ['the switch off', { switchOn: false }, 'switch-off'],
        [
            'the switch off, even for the first start',
            { switchOn: false, firstStartWanted: true, lastCheck: null },
            'switch-off',
        ],
        [
            'Check now with no index plugin, the switch off and a check a second ago',
            { checkNow: true, installedFromIndex: false, switchOn: false, lastCheck: NOW - 1000 },
            'ask',
        ],
        ['the tester build daily check, due', { testerBuild: true, dailyCheckDue: true }, 'ask'],
        [
            'the tester build daily check, checked an hour ago',
            { testerBuild: true, dailyCheckDue: true, lastCheck: NOW - 3_600_000 },
            'not-due',
        ],
        [
            'the daily check of a build that is not the tester build',
            { testerBuild: false, dailyCheckDue: true },
            'not-a-moment',
        ],
    ];
    it.each(rows)('PLUGINS-21: %s → %s', (_name, over, expected) => {
        expect(listCheckWanted({ ...base, ...over })).toBe(expected);
    });
});
