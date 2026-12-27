import type { ConsentPrompt, ConsentState } from '../session/consent-messages.js';

/*
 * Which first-time read question is a pop-up now (docs/specs/first-run.md, FIRSTRUN-16 to 18). Pure,
 * so the rule is tested without a page.
 */

/** The question to draw as the pop-up, or null: the first first-time question, only for a screen
 * that may answer it, and not while another pop-up, Settings, Chat or a guide has the screen. The
 * others wait their turn (never two at once, FIRSTRUN-17); an update's question stays in Settings
 * and the banner. */
export function readPopUpFor(facts: {
    consent: ConsentState | null;
    mayChange: boolean;
    hold: boolean;
}): ConsentPrompt | null {
    if (!facts.mayChange || facts.hold || facts.consent === null) return null;
    return facts.consent.prompts.find(p => p.kind === 'first' && p.canAnswer) ?? null;
}
