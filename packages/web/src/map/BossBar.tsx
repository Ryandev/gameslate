import type { EnemyActor } from '@gameslate/sdk';
import { formatAmount } from '../levelProgress.js';
import { bossesInFight, fillOf } from './enemyHealth.js';

/* The named bar along the top of the Map while a boss's fight is on (MAP-121, MAP-122). */

function BossRow({ boss }: { boss: EnemyActor }) {
    /* the pack decides when a live boss may be named: it sends a plainer label until then */
    const name = boss.label;
    const health = boss.health;
    if (!health) return null;
    const fill = fillOf(health.left, health.full);
    const left = formatAmount(health.left);
    const amount = health.full === undefined ? left : `${left} / ${formatAmount(health.full)}`;
    return (
        <div
            className="boss-bar"
            role={fill === null ? 'group' : 'meter'}
            aria-label={name}
            aria-valuemin={fill === null ? undefined : 0}
            aria-valuemax={fill === null ? undefined : 100}
            aria-valuenow={fill === null ? undefined : Math.round(fill * 100)}
            aria-valuetext={amount}
        >
            <span className="boss-bar-name">{name}</span>
            {fill !== null && (
                <span className="boss-bar-track" aria-hidden="true">
                    <span className="boss-bar-fill" style={{ width: `${fill * 100}%` }} />
                </span>
            )}
            <span className="boss-bar-amount">{amount}</span>
        </div>
    );
}

export function BossBars({ enemies }: { enemies: readonly EnemyActor[] | undefined }) {
    const bosses = bossesInFight(enemies);
    if (bosses.length === 0) return null;
    return (
        <div className="boss-bars">
            {bosses.map(b => (
                <BossRow key={b.id} boss={b} />
            ))}
        </div>
    );
}
