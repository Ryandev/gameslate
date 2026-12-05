import type { PluginModule } from '@gameslate/sdk/plugin';
import timeSplitters2Pack from '../../timesplitters-2/pack.js';
import { timeSplitters2Plugin } from '../../timesplitters-2/source.js';

const plugin: PluginModule = {
    id: 'timesplitters-2',
    packs: [timeSplitters2Pack],
    sources: [timeSplitters2Plugin],
};
export default plugin;
