import { describe, expect, it } from 'vitest';
import { launchThroughGameSlate } from '../packages/daemon/src/attach/direct-attach.js';
import { notReadNotice } from '../packages/daemon/src/attach/reading-blocks.js';
import { consentSpeaksOf } from '../packages/web/src/banners/ConsentBanners.js';
import { consentState, pausedEntry } from '../packages/web/src/testing/consent.js';

/* SETTINGS-115: the web matches the daemon's "Launch <game> through GameSlate" notice by its
 * opening words (the notice carries no game id), a copy that fails here when either side's words
 * change. */
describe("the paused banner and the daemon's launch notice", () => {
    it("SETTINGS-115: replaces the daemon's real notice for the game, with or without a launcher hint, and no other game's", () => {
        const paused = consentState({
            paused: [{ ...pausedEntry(), game: { id: 'g', name: 'Doom' } }],
        });
        expect(consentSpeaksOf(paused, launchThroughGameSlate('Doom'))).toBe(true);
        expect(consentSpeaksOf(paused, launchThroughGameSlate('Doom', 'use the launcher'))).toBe(
            true,
        );
        expect(consentSpeaksOf(paused, launchThroughGameSlate('Doom 64'))).toBe(false);
    });
});

/* SETTINGS-826: a blocked game that still has an Allow is told by its own banner, so the daemon's
 * "Not read: <game> is blocked" line for it is not shown beside it. A copy of the words' opening. */
describe("the blocked-though-allowed banner and the daemon's blocked notice", () => {
    it("SETTINGS-826: replaces the daemon's real blocked notice for the game, with or without a reason, and no other game's", () => {
        const blocked = consentState({
            blockedAllowed: [{ ...pausedEntry(), game: { id: 'g', name: 'Doom' } }],
        });
        expect(consentSpeaksOf(blocked, notReadNotice('Doom'))).toBe(true);
        expect(consentSpeaksOf(blocked, notReadNotice('Doom', 'the blocks file is damaged'))).toBe(
            false,
        );
        expect(consentSpeaksOf(blocked, notReadNotice('Doom 64'))).toBe(false);
        expect(consentSpeaksOf(consentState({}), notReadNotice('Doom'))).toBe(false);
    });
});
