import { describe, expect, it } from 'vitest';
import { launchThroughMabel } from '../packages/daemon/src/attach/direct-attach.js';
import { notReadNotice } from '../packages/daemon/src/attach/reading-blocks.js';
import { PLATFORMS } from '../packages/sources/src/index.js';
import { launchNoticeOf } from '../packages/web/src/banners/launch-notice.js';
import { nowCard } from '../packages/web/src/settings/now-card.js';

/* The card at the top of Settings knows a game started without Mabel by the daemon's own notice, a
 * copy of whose fixed words is in launch-notice.ts: this fails when either side's words change. */
const actionFor = (unreadNotice: string) =>
    nowCard({
        stream: 'not-streaming',
        live: true,
        pageStale: false,
        gameTitle: null,
        unreadNotice,
        readingStopped: false,
        gameSilent: false,
        devices: 1,
        consent: null,
        noPlugins: null,
    }).action;

describe("the Settings card and the daemon's launch notice", () => {
    it("SETTINGS-897: the daemon's real notice for a game started without Mabel offers how to set one up; a blocked game's doesn't", () => {
        expect(actionFor(launchThroughMabel('Doom'))).toBe('set-up');
        expect(actionFor(launchThroughMabel('Doom', 'use the launcher'))).toBe('set-up');
        expect(actionFor(notReadNotice('Doom'))).toBe('no-show');
    });

    it('SHELL-85: the game’s name and every console’s own launcher come out of the daemon’s real notice whole', () => {
        const hints = PLATFORMS.flatMap(platform => platform.launcherHint ?? []);
        expect(hints.length).toBeGreaterThan(3);
        for (const title of ['Doom', 'Sonic (Europe)', 'Run -- Through Mabel']) {
            expect(launchNoticeOf(launchThroughMabel(title))).toEqual({ title, hint: null });
            for (const hint of hints)
                expect(launchNoticeOf(launchThroughMabel(title, hint))).toEqual({ title, hint });
        }
        expect(launchNoticeOf(notReadNotice('Doom'))).toBeNull();
        expect(launchNoticeOf(null)).toBeNull();
    });
});
