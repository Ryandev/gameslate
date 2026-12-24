import { actorLabelToSlug, type EnemyActor, type GameState } from '@gameslate/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { actorNameView } from '../widgets/actorNameView.js';
import { bossesInFight, fillOf } from './enemyHealth.js';

/* The named bar along the top of the Map while a boss's fight is on (MAP-121, MAP-122). */

/** What the bar calls a boss: its name where the Ref list would name it, else "Boss". */
function useBossName(
    boss: EnemyActor,
    notes: ActorNotes | null | undefined,
    state: GameState | null,
    namesSafe: boolean,
): string {
    const { scope } = useSpoilers();
    const key = actorLabelToSlug(boss.label);
    /* no facts for it: nothing says it has been met, so it is named only at "Everything" */
    const facts = notes && Object.hasOwn(notes, key) ? notes[key] : undefined;
    if (!facts) return scope.level === 'all' ? boss.label : 'Boss';
    return actorNameView({ scope, key, facts, state, namesSafe }) === 'shown' ? boss.label : 'Boss';
}

function BossRow(props: {
    boss: EnemyActor;
    notes: ActorNotes | null | undefined;
    state: GameState | null;
    namesSafe: boolean;
}) {
    const { boss } = props;
    const name = useBossName(boss, props.notes, props.state, props.namesSafe);
    const health = boss.health;
    if (!health) return null;
    const fill = fillOf(health.left, health.full);
    const amount = health.full === undefined ? `${health.left}` : `${health.left} / ${health.full}`;
    return (
        <div
            className="boss-bar"
            role={fill === null ? undefined : 'meter'}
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

export function BossBars(props: {
    enemies: readonly EnemyActor[] | undefined;
    notes: ActorNotes | null | undefined;
    state: GameState | null;
    namesSafe: boolean;
}) {
    const bosses = bossesInFight(props.enemies);
    if (bosses.length === 0) return null;
    return (
        <div className="boss-bars">
            {bosses.map(b => (
                <BossRow
                    key={b.id}
                    boss={b}
                    notes={props.notes}
                    state={props.state}
                    namesSafe={props.namesSafe}
                />
            ))}
        </div>
    );
}
