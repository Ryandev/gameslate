import type { PluginAssetsModule } from '@gameslate/sdk/plugin';
import { zeldaExtractor } from '../../zelda/tools/assets.js';

/* What the cog's extraction jobs build from the player's archives (so far: the item icons). */
const plugin: PluginAssetsModule = {
    id: 'shipofharkinian',
    extractors: new Map([
        ['ship-of-harkinian', () => zeldaExtractor('oot')],
        ['2ship2harkinian', () => zeldaExtractor('mm')],
    ]),
};
export default plugin;
