import type { EnemyActor, GameState } from '@gameslate/sdk';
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

/** The enemies a tapped enemy's card follows (MAP-303): none with "Health bars" off (MAP-304). */
export function cardEnemies(
    gameState: GameState | null,
    options: { showHealthBars?: boolean },
): GameState['enemies'] {
    return options.showHealthBars === false ? undefined : (gameState?.enemies ?? []);
}
