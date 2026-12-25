import type { EnemyActor } from '@gameslate/sdk';

/* What a live enemy's health says on the Map (MAP-120, MAP-121). */

/**
 * How full a hurt enemy's bar is, 0 to 1, or null for no bar: no health read, no full amount to
 * measure it by, or not hurt (left at or above full). Never past either end, but the amounts
 * themselves are shown as read (`.claude/rules/fail-loud.md`, "The game's own value").
 */
export function hurtFill(health: EnemyActor['health']): number | null {
    if (!health || health.full === undefined || health.left >= health.full) return null;
    return Math.max(0, health.left / health.full);
}

/** The bosses whose fight is on: the pack flags them and the game reports their health. */
export function bossesInFight(enemies: readonly EnemyActor[] | undefined): EnemyActor[] {
    return (enemies ?? []).filter(e => e.boss === true && e.health !== undefined);
}

/** A bar's fill, 0 to 1, of an amount left of a full one; null without a usable full amount. */
export function fillOf(left: number, full: number | undefined): number | null {
    if (full === undefined || full <= 0) return null;
    return Math.min(1, Math.max(0, left / full));
}
