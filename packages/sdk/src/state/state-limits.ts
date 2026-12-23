import { z } from 'zod';

/*
 * How big a plugin's state and views may be (docs/plugin-architecture.md § Capabilities, security
 * audit M2). Both go to every viewer and into the AI prompt, so a plugin that copied game memory
 * into them could ship it off the PC by the megabyte. Each bound sits well above the largest
 * value the pinned plugins emit, measured 2026-12-13 (n64 0.159.0, idtech1 0.8.0, ps1 0.1.0,
 * shipofharkinian 0.8.0, perfect-dark 0.5.0, timesplitters-2 0.4.0); the real maximum is beside
 * each. Over a bound the state is refused with the field and the limit named, never cut short.
 */
export const STATE_LIMITS = {
    /** ids, labels, map keys (real: 39, a DK64 blueprint id) */
    idChars: 200,
    /** a view's text: a fact, a timeline entry's question (real: 201, the MM notebook's "ask") */
    textChars: 1000,
    /** actors and held items (real: 619 monsters on a Freedoom map; 354 Paper Mario items) */
    listEntries: 4000,
    /** keys of a record: flags, objectives, counters, flag sets (real: 423 item flags on a
     * Freedoom map; 184 Banjo-Kazooie objectives) */
    recordKeys: 4000,
    /** one flag set's bytes (real: 1,024, Chrono Cross's scriptVars); 8 KB also holds the secret
     * bits of a Doom map with the format's 65,535 sectors */
    flagSetBytes: 8 * 1024,
    /** a poll's whole state as JSON (real: about 91 KB, the Freedoom map with the most monsters
     * and items, every monster given the longest label) */
    stateJsonChars: 512 * 1024,
    /** facts in the AI prompt (real: 6) */
    facts: 200,
    /** timelines and their entries (real: 1 timeline, the MM notebook's 17 entries) */
    timelines: 50,
    timelineEntries: 1000,
    /** a timeline entry's reward tiers (real: none yet, sdk 0.5.17) */
    rewardTiers: 100,
    /** a map trail's waypoints (real: 25, "Route all" through every remaining pin of a kind: web/nav/routeAll.ts) */
    trailWaypoints: 200,
    /** a state's views as JSON (real: 6.8 KB, the MM notebook) */
    viewsJsonChars: 64 * 1024,
} as const;

export const boundedId = () => z.string().max(STATE_LIMITS.idChars);
export const boundedText = () => z.string().max(STATE_LIMITS.textChars);

/** A record with bounded keys and at most `STATE_LIMITS.recordKeys` of them. */
export function boundedRecord<T extends z.ZodTypeAny>(value: T) {
    return z
        .record(boundedId(), value)
        .refine(r => Object.keys(r).length <= STATE_LIMITS.recordKeys, {
            message: `more than ${STATE_LIMITS.recordKeys} keys`,
        });
}
