import { describe, expect, it } from 'vitest';
import { FACTORY_RESET_QUESTION } from '../packages/daemon/src/pairing/factory-reset-words.js';
import { FACTORY_ASKS, FACTORY_GOES } from '../packages/web/src/panels/DangerZone.js';

/* The web package can't import the daemon's words, so the app's popup holds a copy: it must say what
 * the tray's message box, the command and the Steam page say, but for its first sentence, which is the
 * popup's own (SETTINGS-422) */
describe('the Factory reset question', () => {
    it("PAIRING-62: the app's popup asks the daemon's question, and says who is primary next, in its words", () => {
        const next = FACTORY_RESET_QUESTION.split('. ').at(-1) ?? '';
        expect(next).toBe('The next device to open GameSlate becomes the primary device.');
        expect(FACTORY_RESET_QUESTION.startsWith(FACTORY_ASKS)).toBe(true);
        expect(FACTORY_GOES.endsWith(next)).toBe(true);
    });
});
