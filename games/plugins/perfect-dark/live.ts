import type { PluginModule } from '@gameslate/sdk/plugin';
import perfectDarkPack from '../../perfect-dark/pack.js';
import { perfectDarkPlugin } from '../../perfect-dark/source.js';

const plugin: PluginModule = {
    id: 'perfect-dark',
    packs: [perfectDarkPack],
    sources: [perfectDarkPlugin],
};
export default plugin;
