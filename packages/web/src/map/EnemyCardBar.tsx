import { useState } from 'react';
import { actorsInDrawnCells, type EnemyActor, type GameState, type MapLayer } from '@gameslate/sdk';
import { useSpoilers } from '../widgets/Spoilers.js';
import { EnemyBar } from './EnemyBar.js';
import { amountsText, fillOf, isMaskedLabel } from './enemyHealth.js';
import type { SpotCardState } from './SpotPopover.js';

/* MAP-303: the bar and amounts in a tapped enemy's card, kept as the game reports them while the
 * card is open. The card is the one place the numbers show; the bar itself says none. */

/* MAP-344: the games that have given an enemy's health this session. Once one has, a room with no
 * live enemy still says why a card has no bar; kept per game, so another game starts afresh. */
const gaveHealth = new Set<string>();

function gameGivesHealth(gameId: string | null | undefined, now: boolean): boolean {
    if (gameId == null) return now;
    if (now) gaveHealth.add(gameId);
    return gaveHealth.has(gameId);
}

const AWAY_LINE = "Its health shows once you're near it";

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
    const [seen, setSeen] = useState(live !== undefined);
    if (!seen && live !== undefined) setSeen(true);
    const [ended, setEnded] = useState(false);
    /* an enemy never seen live has not ended: it may yet come near (MAP-346) */
    if (seen && !ended && live === undefined) setEnded(true);
    const sample = ended ? null : amountsOf(live);
    const [last, setLast] = useState<Amounts | null>(sample);
    if (sample && !same(sample, last)) setLast(sample);
    return { shown: sample ?? last, ended };
}

function Held({
    id,
    label,
    enemies,
    givesHealth,
    done,
}: {
    id: string;
    label: string;
    enemies: readonly EnemyActor[];
    givesHealth: boolean;
    done: boolean;
}) {
    const { shown, ended } = useReading(enemies, id, label);
    /* MAP-344: not live, in a game that gives health: say why there is no bar. A live enemy
     * without health says nothing, nor does one with this id under another name (a slot reused,
     * or a name held back): it is near, so "once you're near it" would be false (MAP-345). Nor does
     * a pin that is done: it will never have a bar (MAP-345). */
    if (!shown) {
        return !ended && !done && givesHealth && !enemies.some(e => e.id === id) ? (
            <div className="spot-enemy-bar is-away">
                <span className="spot-enemy-status">{AWAY_LINE}</span>
            </div>
        ) : null;
    }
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
    done,
}: {
    spot: SpotCardState;
    gameState: GameState | null;
    bars: { layers: readonly MapLayer[]; gameId?: string | null | undefined } | undefined;
    done: boolean;
}) {
    const { level } = useSpoilers().scope;
    const lm = spot.payload.landmark;
    if (lm?.kind !== 'enemy' || !bars) return null;
    const all = gameState?.enemies ?? [];
    const drawn = actorsInDrawnCells(all, bars.layers, gameState, level);
    if (all.some(e => e.id === lm.id) && !drawn.some(e => e.id === lm.id)) return null;
    return (
        <Held
            key={`${lm.id}\n${lm.label}`}
            id={lm.id}
            label={lm.label}
            enemies={drawn}
            givesHealth={gameGivesHealth(
                bars.gameId,
                all.some(e => e.health),
            )}
            done={done}
        />
    );
}
