import type { ConsentPrompt, ConsentState } from '../session/consent-messages.js';

/*
 * Which first-time read question is a pop-up now (docs/specs/first-run.md, FIRSTRUN-16 to 18). Pure,
 * so the rule is tested without a page.
 */

/** What the pop-up is about: the question's id and everything it shows. The daemon keeps one id
 * for a session while what it shows changes (a line, a warning, the build), so the buttons start
 * again, and wait out the quiet time, when any of it does (FIRSTRUN-16). */
export const readQuestionKey = (p: ConsentPrompt): string =>
    JSON.stringify([
        p.promptId,
        p.game,
        p.plugin,
        p.program,
        p.file,
        p.build,
        p.started,
        p.warnings,
    ]);

/** The question to draw as the pop-up, or null: the first first-time question, only for a screen
 * that may answer it, and not while another pop-up, Settings, Chat or a guide has the screen. The
 * others wait their turn (never two at once, FIRSTRUN-17); an update's question stays in Settings
 * and the banner. */
export function readPopUpFor(facts: {
    consent: ConsentState | null;
    mayChange: boolean;
    hold: boolean;
    /** the key of a question the player put away after an answer that could not be taken */
    away?: string | null;
}): ConsentPrompt | null {
    if (!facts.mayChange || facts.hold || facts.consent === null) return null;
    const found = facts.consent.prompts.find(p => p.kind === 'first' && p.canAnswer) ?? null;
    return found !== null && readQuestionKey(found) === facts.away ? null : found;
}
