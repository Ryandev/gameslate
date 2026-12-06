import type { PinRule } from './catalogue.js';
import type { Condition } from './condition.js';
import { evaluate } from './condition.js';
import type { GameState } from './types.js';

/*
 * Pack knowledge about registry map pins: when a pin counts as collected and when it isn't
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
}

/** Whether `rule` matches `pin` while the player is at `locationId` (a pin's own location, for
 * a check that has no live state). */
export function pinRuleMatchesAt(rule: PinRule, pin: PinRef, locationId: string): boolean {
    const { at, kind, ids, label, labelContains } = rule.match;
    if (at !== undefined && locationId !== at) return false;
    if (kind !== undefined && pin.kind !== kind) return false;
    if (ids !== undefined && !ids.includes(pin.id)) return false;
    if (label !== undefined && pin.label !== label) return false;
    if (labelContains !== undefined && !pin.label.includes(labelContains)) return false;
    return true;
}

function ruleMatches(rule: PinRule, pin: PinRef, state: GameState): boolean {
    return pinRuleMatchesAt(rule, pin, state.locationId);
}

/** Only a definite `met` counts: an unstreamed flag must not mark a pin collected. */
export function isPinCollected(pin: PinRef, rules: readonly PinRule[], state: GameState): boolean {
    if (pin.collectedBy && evaluate(pin.collectedBy, state) === 'met') return true;
    return rules.some(
        r =>
            r.collectedBy !== undefined &&
            ruleMatches(r, pin, state) &&
            evaluate(r.collectedBy, state) === 'met',
    );
}

/** Hidden only on a definite `met`: when unsure, show the pin. */
export function isPinHidden(pin: PinRef, rules: readonly PinRule[], state: GameState): boolean {
    if (pin.hiddenWhen && evaluate(pin.hiddenWhen, state) === 'met') return true;
    return rules.some(
        r =>
            r.hiddenWhen !== undefined &&
            ruleMatches(r, pin, state) &&
            evaluate(r.hiddenWhen, state) === 'met',
    );
}

/** The first matching rule's icon, in rule order (put specific rules before general ones). */
export function findPinIcon(
    pin: PinRef,
    rules: readonly PinRule[],
    state: GameState,
): string | undefined {
    return rules.find(r => r.icon !== undefined && ruleMatches(r, pin, state))?.icon;
}
