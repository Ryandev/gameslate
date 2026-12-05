import type { PluginModule } from '@gameslate/sdk/plugin';
import twoShipPack from '../../2ship2harkinian/pack.js';
import shipOfHarkinianPack from '../../ship-of-harkinian/pack.js';
import { twoShipPlugin } from '../../2ship2harkinian/source.js';
import { shipOfHarkinianPlugin } from '../../ship-of-harkinian/source.js';
import { ootN64Plugin } from '../../ship-of-harkinian/source-n64.js';
import { mmN64Plugin } from '../../2ship2harkinian/source-n64.js';

/* The Harbour Masters ports (Ship of Harkinian, 2 Ship 2 Harkinian): OoT and MM; and both N64
 * cartridges in an emulator, which share the ports' packs. */
const plugin: PluginModule = {
    id: 'shipofharkinian',
    packs: [shipOfHarkinianPack, twoShipPack],
    sources: [shipOfHarkinianPlugin, twoShipPlugin, ootN64Plugin, mmN64Plugin],
};
export default plugin;
