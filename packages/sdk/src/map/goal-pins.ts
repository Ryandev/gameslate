/*
 * A registry pin may stand for a walkthrough goal (`goal`, MAP-420): it is drawn only while Next
 * is that goal, so the Whole map gains one mark at a time and not one per goal.
 */

export interface GoalRef {
    locationId: string;
    pinId: string;
}

/** What Next names: either part may be missing (a step with a place but no pin). */
export interface NextGoal {
    locationId?: string;
    pinId?: string;
}

/** Whether `pin` is drawn as far as its goal goes: a pin without one always is. */
export function goalPinVisible(pin: { goal?: GoalRef }, next: NextGoal | null): boolean {
    const { goal } = pin;
    if (goal === undefined) return true;
    if (next === null) return false;
    return next.locationId === goal.locationId && next.pinId === goal.pinId;
}

/** The goal pins a walkthrough names, per place: what a pin's `goal` must be one of. */
export interface KnownGoalPins {
    locationId: string;
    pinIds: readonly string[];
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
        const place = knownGoalPins.find(known => known.locationId === goal.locationId);
        if (place === undefined) {
            problems.push(
                `pin "${pin.id}" stands for a goal in "${goal.locationId}", which has no goal pins, so it would never be drawn`,
            );
        } else if (!place.pinIds.includes(goal.pinId)) {
            problems.push(
                `pin "${pin.id}" stands for goal pin "${goal.pinId}", which "${goal.locationId}" does not have, so it would never be drawn`,
            );
        }
    }
    return problems;
}
