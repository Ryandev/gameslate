import { levelProgressFor } from '../levelProgress.js';
import { LevelBar } from '../widgets/LevelBar.js';
import { BossBars } from './BossBar.js';
import type { MapPanelProps } from './map-types.js';

/* Under the Map's top row: a boss's named bar while its fight is on (MAP-121) and the level bar
 * (MAP-123). Nothing draws when the pack and the game give neither. */
export function MapStatusBars({
    p,
}: {
    p: Pick<MapPanelProps, 'catalogue' | 'gameState' | 'actorNotes'>;
}) {
    const level = levelProgressFor(p.catalogue, p.gameState);
    const hasBoss = p.gameState?.enemies?.some(e => e.boss === true && e.health) ?? false;
    if (!level && !hasBoss) return null;
    return (
        <div className="map-status-bars">
            <BossBars
                enemies={p.gameState?.enemies}
                notes={p.actorNotes}
                state={p.gameState}
                namesSafe={p.catalogue?.actorNotes?.reference?.namesSafe === true}
            />
            {level && <LevelBar progress={level} className="map-level-bar" />}
        </div>
    );
}
