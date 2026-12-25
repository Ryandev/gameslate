import { useState } from 'react';
import { actorsInDrawnCells, type EnemyActor, type GameState, type MapLayer } from '@gameslate/sdk';
import { useSpoilers } from '../widgets/Spoilers.js';
import { EnemyBar } from './EnemyBar.js';
import { amountsText, fillOf, isMaskedLabel } from './enemyHealth.js';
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

/**
 * The reading the card shows. A game reuses its slots: the enemy is the one with this id and this
 * name, and once it has left the state, or the id comes back under another name, the card keeps
 * its last reading and follows nothing more (MAP-303).
 */
function useReading(enemies: readonly EnemyActor[], id: string, label: string) {
    const live = enemies.find(e => e.id === id && e.label === label);
    const [ended, setEnded] = useState(false);
    if (!ended && live === undefined) setEnded(true);
    const sample = ended ? null : amountsOf(live);
    const [last, setLast] = useState<Amounts | null>(sample);
    if (sample && !same(sample, last)) setLast(sample);
    return { shown: sample ?? last, ended };
}

function Held({
    id,
    label,
    enemies,
}: {
    id: string;
    label: string;
    enemies: readonly EnemyActor[];
}) {
    const { shown, ended } = useReading(enemies, id, label);
    if (!shown) return null;
    const defeated = shown.left <= 0;
    const gone = ended && !defeated;
    /* a name held back as "?" shows its bar and no numbers (MAP-303) */
    const text = isMaskedLabel(label) ? null : amountsText(shown.left, shown.full);
    return (
        <div className={`spot-enemy-bar${gone ? ' is-gone' : ''}`}>
            <span
                {...(text === null
                    ? { role: 'img', 'aria-label': 'Health' }
                    : {
                          role: 'meter',
                          'aria-label': label,
                          'aria-valuemin': 0,
                          'aria-valuemax': shown.full,
                          'aria-valuenow': shown.left,
                          'aria-valuetext': text,
                      })}
                className="spot-enemy-meter"
            >
                <EnemyBar fill={fillOf(shown.left, shown.full) ?? 0} className="is-card" />
            </span>
            {text !== null && <span className="spot-enemy-amount">{text}</span>}
            {defeated && <span className="spot-enemy-status">Defeated</span>}
            {gone && <span className="spot-enemy-status">Defeated or out of sight</span>}
        </div>
    );
}

/**
 * The card of an enemy's pin: its bar, while "Health bars" is on (`bars` given). It follows the
 * enemies the Map draws (MAP-151): one the level holds back has no bar here, as it has no pin.
 */
export function EnemyCardBar({
    spot,
    gameState,
    bars,
}: {
    spot: SpotCardState;
    gameState: GameState | null;
    bars: { layers: readonly MapLayer[] } | undefined;
}) {
    const { level } = useSpoilers().scope;
    const lm = spot.payload.landmark;
    if (lm?.kind !== 'enemy' || !bars) return null;
    const all = gameState?.enemies ?? [];
    const drawn = actorsInDrawnCells(all, bars.layers, gameState, level);
    if (all.some(e => e.id === lm.id) && !drawn.some(e => e.id === lm.id)) return null;
    return <Held key={lm.id} id={lm.id} label={lm.label} enemies={drawn} />;
}
