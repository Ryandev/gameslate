import { describe, expect, it } from 'vitest';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import { readPopUpFor, readQuestionKey } from './readQuestionRules.js';

/* which first-time read question is a pop-up now (FIRSTRUN-16 to 18) */

describe('which read question is the pop-up', () => {
    it('FIRSTRUN-16: the first first-time question of a screen that may answer', () => {
        const a = prompt({ promptId: 'a' });
        const b = prompt({ promptId: 'b', game: { id: 'oot', name: 'Ocarina' } });
        const up = readPopUpFor({
            consent: consentState({ prompts: [a, b] }),
            mayChange: true,
            hold: false,
        });
        expect(up?.promptId).toBe('a');
    });

    it('FIRSTRUN-18: none for a screen that may not answer, one with buttons withheld, or no question', () => {
        const asking = consentState({ prompts: [prompt()] });
        expect(readPopUpFor({ consent: asking, mayChange: false, hold: false })).toBeNull();
        const readOnly = consentState({ prompts: [prompt({ canAnswer: false })] });
        expect(readPopUpFor({ consent: readOnly, mayChange: true, hold: false })).toBeNull();
        expect(readPopUpFor({ consent: null, mayChange: true, hold: false })).toBeNull();
    });

    it('FIRSTRUN-17: none while another pop-up or Settings, Chat or a guide has the screen', () => {
        const asking = consentState({ prompts: [prompt()] });
        expect(readPopUpFor({ consent: asking, mayChange: true, hold: true })).toBeNull();
    });

    it('FIRSTRUN-18: an update’s question and a pause are not pop-ups', () => {
        const update = consentState({
            prompts: [prompt({ kind: 'update' })],
            paused: [pausedEntry()],
        });
        expect(readPopUpFor({ consent: update, mayChange: true, hold: false })).toBeNull();
    });

    it('FIRSTRUN-16: one put away stays away while it is the same, and returns when what it shows changes', () => {
        const p = prompt();
        const asking = (q = p) => consentState({ prompts: [q] });
        const away = readQuestionKey(p);
        expect(readPopUpFor({ consent: asking(), mayChange: true, hold: false, away })).toBeNull();
        const changed = prompt({ file: '~/elsewhere/game.elf' });
        expect(
            readPopUpFor({ consent: asking(changed), mayChange: true, hold: false, away })?.file,
        ).toBe('~/elsewhere/game.elf');
    });
});
