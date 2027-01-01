import { describe, expect, it } from 'vitest';
import { launchThroughMabel } from '../packages/daemon/src/attach/direct-attach.js';
import { notReadNotice } from '../packages/daemon/src/attach/reading-blocks.js';
import { nowCard } from '../packages/web/src/settings/now-card.js';

/* The card at the top of Settings knows a game started without Mabel by the daemon's own notice, a
 * copy of whose fixed words is in now-card.ts: this fails when either side's words change. */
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
});
