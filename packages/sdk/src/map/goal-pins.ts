/*
 * A registry pin may stand for a walkthrough goal (`goal`, MAP-420): it is drawn only while Next
 * is that goal, so the Whole map gains one mark at a time and not one per goal.
 */

export interface GoalRef {
    locationId: string;
    pinId: string;
    /** drawn by the normal rules, marked only while Next is this goal (MAP-427) */
    always?: boolean | undefined;
}

/** What Next names: either part may be missing (a step with a place but no pin). */
export interface NextGoal {
    locationId?: string;
    pinId?: string;
}

/**
 * Whether `pin` is drawn as far as its goal goes: a pin without one, or with `goal.always`, is.
 *
 * Spoiler contract (MAP-425): the caller passes `null` (or leaves `next` out) whenever NEXT shows
 * nothing: no walkthrough, a shuffled or unknown run, every step done, or the level or spoiler
 * level holding the step back. A goal pin therefore never shows where a held-back goal is.
 */
export function goalPinVisible(pin: { goal?: GoalRef }, next?: NextGoal | null): boolean {
    const { goal } = pin;
    if (goal === undefined || goal.always === true) return true;
    if (next === null || next === undefined) return false;
    return next.locationId === goal.locationId && next.pinId === goal.pinId;
}

/**
 * Whether `pin` is the mark of the goal Next names (MAP-427): it has a `goal`, Next names a goal,
 * and both ids equal; `always` does not matter. `null` or no Next never marks (MAP-425).
 *
 * The mark is the spoiler-sensitive part: an `always` pin is always drawn, so a mark that leaks is
 * visible. The caller passes `null` whenever NEXT shows nothing, as for `goalPinVisible`.
 */
export function goalPinMarked(pin: { goal?: GoalRef }, next?: NextGoal | null): boolean {
    const { goal } = pin;
    if (goal === undefined || next === null || next === undefined) return false;
    return next.locationId === goal.locationId && next.pinId === goal.pinId;
}

/** The goal pins a walkthrough names, per place: what a pin's `goal` must be one of. A built map's
 * pins take the same shape for `rowPinProblems` (MISSIONS-57). */
export interface KnownGoalPins {
    locationId: string;
    pinIds: readonly string[];
}

/**
 * The goal pins a walkthrough names, per place (MAP-439): each step's `pinId` under the step's
 * own `locationId`, else its chapter's. A step with no pin, or with no place, adds none.
 */
export function knownGoalPins(walkthrough: {
    chapters: readonly {
        locationId?: string | undefined;
        steps: readonly { pinId?: string | undefined; locationId?: string | undefined }[];
    }[];
}): KnownGoalPins[] {
    const byPlace = new Map<string, string[]>();
    for (const chapter of walkthrough.chapters) {
        for (const step of chapter.steps) {
            const place = step.locationId ?? chapter.locationId;
            if (place === undefined || step.pinId === undefined) continue;
            const ids = byPlace.get(place) ?? [];
            if (!ids.includes(step.pinId)) ids.push(step.pinId);
            byPlace.set(place, ids);
        }
    }
    return [...byPlace].map(([locationId, pinIds]) => ({ locationId, pinIds }));
}

/** One plain-words problem per pin whose `goal` names no known goal pin. */
export function goalPinProblems(
    pins: readonly { id: string; goal?: GoalRef }[],
    knownGoalPins: readonly KnownGoalPins[],
): string[] {
    const problems: string[] = [];
    for (const pin of pins) {
        const { goal } = pin;
        if (goal === undefined) continue;
        const places = knownGoalPins.filter(known => known.locationId === goal.locationId);
        if (places.length === 0) {
            problems.push(
                `pin "${pin.id}" stands for a goal in "${goal.locationId}", which has no goal pins, so it would never be drawn`,
            );
        } else if (!places.some(place => place.pinIds.includes(goal.pinId))) {
            problems.push(
                `pin "${pin.id}" stands for goal pin "${goal.pinId}", which "${goal.locationId}" does not have, so it would never be drawn`,
            );
        }
    }
    return problems;
}
