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

/** How far up the crowd an enemy is drawn (MAP-200): unhurt, hurt, a boss in its fight. */
export type DrawRank = 0 | 1 | 2;

export function drawRank(e: EnemyActor): DrawRank {
    if (e.boss === true && e.health !== undefined) return 2;
    return hurtFill(e.health) !== null ? 1 : 0;
}

/**
 * The enemies in the order they are drawn, later on top: unhurt first, then hurt, then a boss in
 * its fight (MAP-200). Pure and stable: enemies of one rank keep the order they came in.
 */
export function inDrawOrder(enemies: readonly EnemyActor[]): EnemyActor[] {
    return enemies
        .map((e, i) => ({ e, i, rank: drawRank(e) }))
        .sort((a, b) => a.rank - b.rank || a.i - b.i)
        .map(x => x.e);
}
