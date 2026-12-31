import { z } from 'zod';
import { listedAs } from './ai-models.js';
import { AI_KINDS } from './ai-settings.js';
import type { AiKind } from './ai-settings.js';

/*
 * The models we have tried (SETTINGS-882): the only ones Settings may name as tried. A row says what
 * a test showed and nothing more; add one only after running the test, and replace a row whose model
 * the provider has since renamed (its `date` shows how old it is). The price beside a model comes
 * from ai-prices.ts, never from here.
 */

export const triedModelSchema = z.object({
    kind: z.enum(AI_KINDS),
    /** the id its price row has */
    model: z.string().min(1),
    /** the day recorded for the test, YYYY-MM-DD (see the note by TRIED_MODELS) */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    asked: z.string().min(1),
    /** the one line shown beside the name */
    why: z.string().min(1),
    verdict: z.enum(['good', 'weaker']),
});
export const triedModelsSchema = z.array(triedModelSchema);
export type TriedModel = z.infer<typeof triedModelSchema>;

const MAJORA_SWITCH_ROOM =
    "A Majora's Mask switch room, given the same facts: where is the way on?";

/* In this order: the one that did well first. The date is that of the approved lines in
 * SETTINGS-835, which came from this test: the day the test ran is not recorded, so
 * the maintainer corrects it here. The `why` lines are the ticket's own words. */
export const TRIED_MODELS: readonly TriedModel[] = triedModelsSchema.parse([
    {
        kind: 'gemini',
        model: 'gemini-3.8-flash',
        date: '2026-12-29',
        asked: MAJORA_SWITCH_ROOM,
        why: 'Solves puzzles',
        verdict: 'good',
    },
    {
        kind: 'gemini',
        model: 'gemini-3.5-flash-lite',
        date: '2026-12-29',
        asked: MAJORA_SWITCH_ROOM,
        why: 'Cheaper, misses more',
        verdict: 'weaker',
    },
]);

/** A tried model the provider's list still has, with the id the list gives it. */
export type ListedTried = TriedModel & { id: string };

/** The tried models the list still has (in the table's order), then every other id unchanged. */
export function triedFirst(
    kind: AiKind,
    listed: readonly string[],
): { tried: ListedTried[]; rest: string[] } {
    const tried = TRIED_MODELS.filter(m => m.kind === kind).flatMap(m => {
        const id = listedAs(kind, listed, m.model);
        return id === undefined ? [] : [{ ...m, id }];
    });
    const shown = new Set(tried.map(m => m.id));
    return { tried, rest: listed.filter(id => !shown.has(id)) };
}

/** What a device with nothing chosen starts on; undefined when no tried good model is listed. */
export function startingModel(
    kind: AiKind,
    listed: readonly string[],
    current: string,
): string | undefined {
    if (current.trim() !== '') {
        return current;
    }
    return triedFirst(kind, listed).tried.find(m => m.verdict === 'good')?.id;
}

export const UNTRIED_NOTE = "We haven't tried these. Pick a bigger one for puzzles.";

/** The line for a type with no tried model; undefined when the table has one. */
export const providerNote = (kind: AiKind): string | undefined =>
    TRIED_MODELS.some(m => m.kind === kind) ? undefined : UNTRIED_NOTE;
