import type { MouseEvent } from 'react';

/** half the 44 px touch area every pin takes taps across (MAP-07) */
const HIT_RADIUS_PX = 22;

/**
 * The live boss a stepped-back boss pin (`data-fought-by`: the live bosses' ids) hands its tap to,
 * wherever it stands (MAP-385); none for any other pin, or when none of them is drawn.
 */
function liveBossOf(pin: HTMLElement): HTMLElement | undefined {
    const ids = pin.dataset.foughtBy?.split(' ').filter(Boolean) ?? [];
    return [
        ...(pin.parentElement?.querySelectorAll<HTMLElement>(':scope > [data-actor-id]') ?? []),
    ].find(el => ids.includes(el.dataset.actorId ?? ''));
}

/**
 * Map pins are drawn at 10–28 px but take taps across 44 px, the UI checklist's touch size
 * (docs/game-skins.md, MAP-07). Where two pins' tap areas overlap, the pin whose centre is nearest
 * the tap wins, not the one painted last. A tap outside every pin's area (on a pin's name label,
 * which reaches past it) stays with the pin tapped.
 */
export function nearestPin(tapped: HTMLElement, x: number, y: number): HTMLElement {
    const boss = liveBossOf(tapped);
    if (boss) return boss;
    let best = tapped;
    let bestDistance = HIT_RADIUS_PX;
    for (const pin of tapped.parentElement?.querySelectorAll<HTMLElement>(
        ':scope > .map-landmark',
    ) ?? []) {
        /* a pin stepped back for a live boss takes no tap from another pin (MAP-385) */
        if (pin.dataset.foughtBy !== undefined && pin !== tapped) continue;
        const r = pin.getBoundingClientRect();
        const distance = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
        if (distance <= bestDistance) {
            best = pin;
            bestDistance = distance;
        }
    }
    return best;
}

/** A pin's click: opens it, or hands the tap to a nearer pin. */
export function openNearestPin(e: MouseEvent<HTMLElement>, open: () => void): void {
    e.stopPropagation();
    /* detail 0: a keyboard press, or a tap this function handed on, which opens its own pin */
    if (e.detail === 0) return open();
    const pin = nearestPin(e.currentTarget, e.clientX, e.clientY);
    if (pin === e.currentTarget) open();
    else pin.click();
}
