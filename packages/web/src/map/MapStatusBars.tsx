import { actorsInDrawnCells } from '@gameslate/sdk';
import { logUnnamedCells } from './unnamed-cell-log.js';
import { levelProgressFor } from '../levelProgress.js';
import { LevelBar } from '../widgets/LevelBar.js';
import { BossBars } from './BossBar.js';
import { bossesInFight } from './enemyHealth.js';
import type { MapOptions, MapPanelProps } from './map-types.js';
import { useSpoilers } from '../widgets/Spoilers.js';

/* Under the Map's top row: a boss's named bar while its fight is on (MAP-121) and the level bar
 * (MAP-123). A boss in a cell the level hides has no bar, as it has no marker (MAP-153). Nothing draws when the pack and the game give neither. */
export function MapStatusBars({
    p,
}: {
    p: Pick<MapPanelProps, 'catalogue' | 'gameState' | 'actorNotes' | 'mapConfig'> & {
        mapOptions?: Pick<MapOptions, 'showHealthBars' | 'showLevelBar'>;
    };
}) {
    const level =
        p.mapOptions?.showLevelBar === false ? null : levelProgressFor(p.catalogue, p.gameState);
    const { level: spoilerLevel } = useSpoilers().scope;
    const enemies = p.gameState?.enemies;
    logUnnamedCells(enemies, p.mapConfig.layers);
    const drawn = enemies
        ? actorsInDrawnCells(enemies, p.mapConfig.layers, p.gameState, spoilerLevel)
        : undefined;
    const inFight = p.mapOptions?.showHealthBars !== false && bossesInFight(drawn).length > 0;
    if (!level && !inFight) return null;
    return (
        <div className="map-status-bars">
            {inFight && <BossBars enemies={drawn} />}
            {level && <LevelBar progress={level} className="map-level-bar" />}
        </div>
    );
}
