import type { GameSupport } from './game-support-schema.js';
import type { PackData } from '../pack/pack-schema.js';
import { showsGamePictures } from '../pack/icons.js';

/* the icons values that mean pictures built from the player's files */
const PICTURE_ICONS: ReadonlySet<GameSupport['panels']['inventory']['icons']> = new Set([
    'rom',
    'extracted_hd',
]);

/* A pack naming one of the game's pictures builds it from the player's files, so its README says
 * so, and only then: mabelguide-n64 shipped ten games' icons saying `icons: none` (2026-12-10). */
export function checkIconsAgainstCode(
    support: GameSupport,
    pack: PackData,
    problems: string[],
): void {
    const { icons } = support.panels.inventory;
    const pictures = PICTURE_ICONS.has(icons);
    if (pictures === showsGamePictures(pack)) return;
    problems.push(
        pictures
            ? `panels.inventory.icons is "${icons}" but the pack shows none of the game's pictures (no logo, tab, counter, item, counter-row or pin rule icon)`
            : `panels.inventory.icons is "${icons}" but the pack shows the game's pictures (a logo, tab, counter, item, counter-row or pin rule icon): say rom or extracted_hd`,
    );
}
