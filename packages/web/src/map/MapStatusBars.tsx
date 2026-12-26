import { levelProgressFor } from '../levelProgress.js';
import { LevelBar } from '../widgets/LevelBar.js';
import type { MapOptions, MapPanelProps } from './map-types.js';

/* Under the Map's top row: the level bar (MAP-123). An enemy's health is not pinned here (MAP-300):
 * it is under the enemy's name (MAP-301) and in its card (MAP-303). Nothing draws when the pack and
 * the game give no level progress. */
export function MapStatusBars({
    p,
}: {
    p: Pick<MapPanelProps, 'catalogue' | 'gameState'> & {
        mapOptions?: Pick<MapOptions, 'showLevelBar'>;
    };
}) {
    /* off until the player turns it on (MAP-360) */
    const level =
        p.mapOptions?.showLevelBar === true ? levelProgressFor(p.catalogue, p.gameState) : null;
    if (!level) return null;
    return (
        <div className="map-status-bars">
            {level && <LevelBar progress={level} className="map-level-bar" />}
        </div>
    );
}
