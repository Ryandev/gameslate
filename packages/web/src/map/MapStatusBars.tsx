import { levelProgressFor } from '../levelProgress.js';
import { LevelBar } from '../widgets/LevelBar.js';
import { BossBars } from './BossBar.js';
import { bossesInFight } from './enemyHealth.js';
import type { MapPanelProps } from './map-types.js';

/* Under the Map's top row: a boss's named bar while its fight is on (MAP-121) and the level bar
 * (MAP-123). Nothing draws when the pack and the game give neither. */
export function MapStatusBars({
    p,
}: {
    p: Pick<MapPanelProps, 'catalogue' | 'gameState' | 'actorNotes'>;
}) {
    const level = levelProgressFor(p.catalogue, p.gameState);
    const inFight = bossesInFight(p.gameState?.enemies).length > 0;
    if (!level && !inFight) return null;
    return (
        <div className="map-status-bars">
            <BossBars enemies={p.gameState?.enemies} />
            {level && <LevelBar progress={level} className="map-level-bar" />}
        </div>
    );
}
