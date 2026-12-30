import type { EnemyActor } from '@mabelguide/sdk';
import { formatAmount } from '../levelProgress.js';

/* What a live enemy's health says on the Map: the bar under its name and in its card (MAP-301, MAP-303). */

/** A bar's fill, 0 to 1, of an amount left of a full one; null without a usable full amount. */
export function fillOf(left: number, full: number | undefined): number | null {
    if (full === undefined || full <= 0) return null;
    return Math.min(1, Math.max(0, left / full));
}

/**
 * How full an enemy's bar is, 0 to 1 (1 at full health), or null for no bar: no health read or no
 * full amount to measure it by. Never past either end, but the amounts themselves are shown as read
 * (`.claude/rules/fail-loud.md`, "The game's own value").
 */
export function barFill(health: EnemyActor['health']): number | null {
    return health ? fillOf(health.left, health.full) : null;
}

/** "10 / 18", the amounts as read, with a thousands separator. */
export function amountsText(left: number, full: number): string {
    return `${formatAmount(left)} / ${formatAmount(full)}`;
}

/**
 * The order enemies are drawn in, later over earlier: those with no bar or a full one, then the
 * hurt, then bosses (MAP-302, MAP-306, #491). By position only: a class for a boss would show one
 * under a "?" (MAP-301).
 */
export function drawOrder<T extends EnemyActor>(enemies: readonly T[]): T[] {
    const rank = (e: T) => {
        if (e.boss === true) return 2;
        const fill = barFill(e.health);
        return fill !== null && fill < 1 ? 1 : 0;
    };
    return [...enemies].sort((a, b) => rank(a) - rank(b));
}

/** A name the pack held back is "?" (SPOILERS-12): its card shows the bar, never the numbers. */
export const isMaskedLabel = (label: string): boolean => label.trim() === '?';
