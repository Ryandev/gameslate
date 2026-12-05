import type { PluginExtractModule } from '@gameslate/sdk/plugin';
import { writeCheckNotesAfterAssets } from '../../ship-of-harkinian/tools/after-assets.js';

/* After Ocarina of Time's assets: its check notes, from SoH's own data (downloaded, so unsandboxed). */
const extract: PluginExtractModule = {
    id: 'shipofharkinian',
    afterAssets: new Map([['ship-of-harkinian', writeCheckNotesAfterAssets]]),
};
export default extract;
