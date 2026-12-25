import type { PinRule } from '../catalogue/catalogue.js';
import type { Condition } from '../condition.js';
import { evaluate } from '../condition.js';
import type { GameState } from '../types.js';

/*
 * Pack knowledge about registry map pins (a rule tied to a place reads the pin's `locationId`, never
 * where the player is; the `_state` parameters the readers of a rule's effect don't use stay for
 * the plugins that call them): when a pin counts as collected and when it isn't
 * there at all. Pins are matched by location, id and label (PinRule.match).
 */

export interface PinRef {
    id: string;
    label: string;
    /** effective kind (the registry default applied), for rules that match on it */
    kind?: string;
    /** registry-declared status condition, when the registry builder emitted one */
    collectedBy?: Condition;
    /** registry-declared absence (e.g. a Doom thing that only spawns on some skills) */
    hiddenWhen?: Condition;
    /** registry-declared reveal: safe to name before it's collected once this holds */
    revealWhen?: Condition;
    contextRevealWhen?: Condition;
    holdsRevealWhen?: Condition;
    area?: string;
    storyLayer?: string;
    /** the place (location id) whose map the pin is on, for a rule tied to a place (`match.at`);
     * a pin that doesn't say matches no such rule (MAP-367) */
    locationId?: string;
}

/** Whether `rule` matches `pin` on the map of place `locationId` (a pin's own place, for a check
 * that has no live state). */
export function pinRuleMatchesAt(rule: PinRule, pin: PinRef, locationId: string): boolean {
    const { at, kind, ids, label, labelContains, storyLayer } = rule.match;
    if (storyLayer !== undefined && pin.storyLayer !== storyLayer) return false;
    if (at !== undefined && locationId !== at) return false;
    if (kind !== undefined && pin.kind !== kind) return false;
    if (ids !== undefined && !ids.includes(pin.id)) return false;
    if (label !== undefined && pin.label !== label) return false;
    if (labelContains !== undefined && !pin.label.includes(labelContains)) return false;
    return true;
}

/* MAP-367: a rule tied to a place is compared with the place of the pin's map, never with where
 * the player is (`state` only answers the conditions) */
function ruleMatches(rule: PinRule, pin: PinRef): boolean {
    if (rule.match.at !== undefined && pin.locationId === undefined) return false;
    return pinRuleMatchesAt(rule, pin, pin.locationId ?? '');
}

/** Only a definite `met` counts: an unstreamed flag must not mark a pin collected. */
export function isPinCollected(pin: PinRef, rules: readonly PinRule[], state: GameState): boolean {
    if (pin.collectedBy && evaluate(pin.collectedBy, state) === 'met') return true;
    return rules.some(
        r =>
            r.collectedBy !== undefined &&
            ruleMatches(r, pin) &&
            evaluate(r.collectedBy, state) === 'met',
    );
}

/** Hidden only on a definite `met`: when unsure, show the pin. */
export function isPinHidden(pin: PinRef, rules: readonly PinRule[], state: GameState): boolean {
    if (pin.hiddenWhen && evaluate(pin.hiddenWhen, state) === 'met') return true;
    return rules.some(
        r =>
            r.hiddenWhen !== undefined &&
            ruleMatches(r, pin) &&
            evaluate(r.hiddenWhen, state) === 'met',
    );
}

/** The first matching rule's icon, in rule order (put specific rules before general ones). */
export function findPinIcon(
    pin: PinRef,
    rules: readonly PinRule[],
    _state: GameState,
): string | undefined {
    return rules.find(r => r.icon !== undefined && ruleMatches(r, pin))?.icon;
}

/** When a pin is safe to name before it's collected (SPOILERS-06): its own `revealWhen`, else the
 * first matching rule's; undefined when neither sets one. */
export function findPinRevealWhen(
    pin: PinRef,
    rules: readonly PinRule[],
    _state: GameState,
): Condition | undefined {
    return pin.revealWhen ?? rules.find(r => r.revealWhen && ruleMatches(r, pin))?.revealWhen;
}

/** Whether a pin is a thing to find: it has a collected state, its own or a rule's. */
export function isPinFindable(pin: PinRef, rules: readonly PinRule[], _state: GameState): boolean {
    return (
        pin.collectedBy !== undefined ||
        rules.some(r => r.collectedBy !== undefined && ruleMatches(r, pin))
    );
}

/** When a pin's `context` is safe to show before it's collected (SPOILERS-19): its own
 * `contextRevealWhen`, else the first matching rule's. */
export function findPinContextRevealWhen(
    pin: PinRef,
    rules: readonly PinRule[],
    _state: GameState,
): Condition | undefined {
    return (
        pin.contextRevealWhen ??
        rules.find(r => r.contextRevealWhen && ruleMatches(r, pin))?.contextRevealWhen
    );
}

/** When a pin's `holds` line is safe to show before it's found (SPOILERS-45): its own
 * `holdsRevealWhen`, else the first matching rule's. */
export function findPinHoldsRevealWhen(
    pin: PinRef,
    rules: readonly PinRule[],
    _state: GameState,
): Condition | undefined {
    return (
        pin.holdsRevealWhen ??
        rules.find(r => r.holdsRevealWhen && ruleMatches(r, pin))?.holdsRevealWhen
    );
}

/** The area a pin is in or leads to, where its pack says (SPOILERS-12). */
export function findPinArea(
    pin: PinRef,
    rules: readonly PinRule[],
    _state: GameState,
): string | undefined {
    return pin.area ?? rules.find(r => r.area && ruleMatches(r, pin))?.area;
}
