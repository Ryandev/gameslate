import type { MouseEvent } from 'react';
import { isOrdinaryEnemy, OPENS_MAP_CLASS } from './exit-pins.js';

/** half the 44 px touch area every pin takes taps across (MAP-07) */
const HIT_RADIUS_PX = 22;

/** The radius of a pin's drawn marker: half its first child's box, which is the marker, drawn at
 * its own scale already (the pin's box has padding round it, MAP-559). */
const markRadius = (pin: HTMLElement): number => {
    const r = (pin.firstElementChild ?? pin).getBoundingClientRect();
    return Math.max(r.width, r.height) / 2;
};

/** A pin or live actor's centre on screen. */
const centre = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** The live bosses a stepped-back boss pin (`data-fought-by`: their ids) stands for, as drawn. */
function liveBossesOf(pin: HTMLElement): HTMLElement[] {
    const ids = pin.dataset.foughtBy?.split(' ').filter(Boolean) ?? [];
    return [
        ...(pin.parentElement?.querySelectorAll<HTMLElement>(':scope > [data-actor-id]') ?? []),
    ].filter(el => ids.includes(el.dataset.actorId ?? ''));
}

/** A pin that is done and nothing more: neither a place still (MAP-180) nor a way that opens a map. */
const isOnlyDone = (pin: HTMLElement): boolean =>
    pin.classList.contains('is-done') &&
    !['is-place', OPENS_MAP_CLASS].some(c => pin.classList.contains(c));

/**
 * The pin itself, or the live enemy or person over it when it is done: one whose drawn marker the tap is on, or that covers the
 * middle of the pin. What is there now is worth more than what was taken there (MAP-629).
 */
function orLiveOver(
    pin: HTMLElement | undefined,
    dist: (el: HTMLElement) => number,
): HTMLElement | undefined {
    if (!pin || !isOnlyDone(pin)) return pin;
    const { x, y } = centre(pin);
    const fromPin = (el: HTMLElement) => Math.hypot(centre(el).x - x, centre(el).y - y);
    const [live] = [
        ...(pin.parentElement?.querySelectorAll<HTMLElement>(':scope > [data-actor-id]') ?? []),
    ]
        .filter(el => dist(el) <= HIT_RADIUS_PX)
        .filter(el => dist(el) <= markRadius(el) || fromPin(el) <= markRadius(el))
        .sort((a, b) => dist(a) - dist(b));
    return live ?? pin;
}

/**
 * Map pins are drawn at 10–28 px but take taps across 44 px, the UI checklist's touch size
 * (docs/game-skins.md, MAP-07). Where two pins' tap areas overlap, the pin whose centre is nearest
 * the tap wins, not the one painted last. A tap outside every pin's area (on a pin's name label,
 * which reaches past it) stays with the pin tapped.
 */
export function nearestPin(tapped: HTMLElement, x: number, y: number): HTMLElement {
    const dist = (el: HTMLElement) => Math.hypot(centre(el).x - x, centre(el).y - y);
    let best: HTMLElement | undefined;
    let bestDistance = HIT_RADIUS_PX;
    for (const pin of tapped.parentElement?.querySelectorAll<HTMLElement>(
        ':scope > .map-landmark',
    ) ?? []) {
        /* a pin stepped back for a live boss takes no tap, the live boss being what is there (MAP-385) */
        if (pin.dataset.foughtBy !== undefined) continue;
        const distance = dist(pin);
        if (distance <= bestDistance) {
            best = pin;
            bestDistance = distance;
        }
    }
    best = orLiveOver(best, dist);
    /* an exit that opens a map is drawn above an ordinary enemy, so it takes a tap on its own drawn
     * marker (not the whole 44 px area they share): MAP-559 */
    if (best && isOrdinaryEnemy(best)) {
        const gates = [
            ...(tapped.parentElement?.querySelectorAll<HTMLElement>(
                `:scope > .map-landmark.${OPENS_MAP_CLASS}`,
            ) ?? []),
        ].filter(pin => dist(pin) <= markRadius(pin));
        const gate = gates.sort((a, b) => dist(a) - dist(b))[0];
        if (gate) return gate;
    }
    if (best) return best;
    if (tapped.dataset.foughtBy === undefined) return tapped;
    /* a tap on the stepped-back pin's own label or edge: the live boss, if it is nearer the tap */
    const boss = liveBossesOf(tapped).sort((a, b) => dist(a) - dist(b))[0];
    return boss && dist(boss) < dist(tapped) ? boss : tapped;
}

/** A pin's click: opens it, or hands the tap to a nearer pin. */
export function openNearestPin(e: MouseEvent<HTMLElement>, open: () => void): void {
    e.stopPropagation();
    /* detail 0: a keyboard press, or a tap this function handed on, which opens its own pin */
    if (e.detail === 0) {
        /* a stepped-back boss pin, pressed by keyboard, opens its live boss as a tap does (MAP-385) */
        const boss = liveBossesOf(e.currentTarget)[0];
        return boss ? boss.click() : open();
    }
    const pin = nearestPin(e.currentTarget, e.clientX, e.clientY);
    if (pin === e.currentTarget) open();
    else pin.click();
}
