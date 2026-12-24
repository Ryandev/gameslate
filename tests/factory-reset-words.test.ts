import { describe, expect, it } from 'vitest';
import { FACTORY_RESET_QUESTION as DAEMON_QUESTION } from '../packages/daemon/src/pairing/factory-reset-words.js';
import { FACTORY_RESET_QUESTION as WEB_QUESTION } from '../packages/web/src/panels/PairingSection.js';

/* The web package can't import the daemon's words, so the app's page holds a copy: it must say what
 * the tray's message box, the command and the Steam page say */
describe('the Factory reset question', () => {
    it("PAIRING-62: the app's page asks in the daemon's words", () => {
        expect(WEB_QUESTION).toBe(DAEMON_QUESTION);
    });
});
