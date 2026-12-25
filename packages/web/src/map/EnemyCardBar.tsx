import { useState } from 'react';
import type { EnemyActor, GameState } from '@gameslate/sdk';
import { EnemyBar } from './EnemyBar.js';
import { amountsText, fillOf } from './enemyHealth.js';
import type { SpotCardState } from './SpotPopover.js';

/* MAP-303: the bar and amounts in a tapped enemy's card, kept as the game reports them while the
 * card is open. The card is the one place the numbers show; the bar itself says none. */

interface Amounts {
    left: number;
    full: number;
}

const amountsOf = (e: EnemyActor | undefined): Amounts | null =>
    e?.health && e.health.full !== undefined && e.health.full > 0
        ? { left: e.health.left, full: e.health.full }
        : null;

const same = (a: Amounts | null, b: Amounts | null) => a?.left === b?.left && a?.full === b?.full;

function Held({
    id,
    label,
    enemies,
}: {
    id: string;
    label: string;
    enemies: GameState['enemies'];
}) {
    const live = enemies?.find(e => e.id === id);
    const sample = amountsOf(live);
    /* the last amounts read, held when the enemy leaves the state: death or leaving the room */
    const [last, setLast] = useState<Amounts | null>(sample);
    if (sample && !same(sample, last)) setLast(sample);
    const shown = sample ?? last;
    if (!shown) return null;
    const defeated = shown.left <= 0;
    const gone = live === undefined && !defeated;
    const text = amountsText(shown.left, shown.full);
    return (
        <div className={`spot-enemy-bar${gone ? ' is-gone' : ''}`}>
            <span
                role="meter"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={shown.full}
                aria-valuenow={Math.min(shown.full, Math.max(0, shown.left))}
                aria-valuetext={text}
                className="spot-enemy-meter"
            >
                <EnemyBar fill={fillOf(shown.left, shown.full) ?? 0} className="is-card" />
            </span>
            <span className="spot-enemy-amount">{text}</span>
            {defeated && <span className="spot-enemy-status">Defeated</span>}
            {gone && <span className="spot-enemy-status">No longer in sight</span>}
        </div>
    );
}

/** The card of an enemy's pin: its bar, while "Health bars" is on (`enemies` given). */
export function EnemyCardBar({
    spot,
    enemies,
}: {
    spot: SpotCardState;
    enemies: GameState['enemies'];
}) {
    const lm = spot.payload.landmark;
    if (lm?.kind !== 'enemy' || !enemies) return null;
    return <Held key={lm.id} id={lm.id} label={lm.label} enemies={enemies} />;
}
