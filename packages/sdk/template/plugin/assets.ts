import type { AssetOutput, InputFile } from '@mabelguide/sdk';
import type { AssetExtractor, PluginAssetsModule } from '@mabelguide/sdk/plugin';

/*
 * A starting point for asset code: what the cog's extraction jobs build from the player's own
 * files, in the core's sandbox (no Node APIs, files read by range). Nothing it outputs is ever
 * committed (.claude/rules/data-licensing.md). This example reads a made-up `icons.bin` (a 16×16
 * RGBA picture) and builds the Health counter's `heart` icon from it; replace it with the game's
 * real formats, and declare where its files usually are in the manifest's `inputs`.
 */

const ICONS_FILE = 'icons.bin';
const ICON_SIZE_PX = 16;
const ICON_BYTES = ICON_SIZE_PX * ICON_SIZE_PX * 4;

const iconsIn = (inputs: readonly InputFile[]) =>
    inputs.find(f => f.name === ICONS_FILE && f.size >= ICON_BYTES);

function extractor(): AssetExtractor {
    return {
        listAssets: inputs =>
            iconsIn(inputs)
                ? { assets: [{ id: 'icons', label: 'HUD icons' }], notes: [] }
                : { assets: [], notes: [`no ${ICONS_FILE} of ${ICON_BYTES} bytes or more here`] },
        buildAsset: (id, inputs): AssetOutput[] => {
            const file = iconsIn(inputs);
            if (id !== 'icons' || file === undefined)
                throw new Error(`can't build ${id} from these files`);
            return [
                {
                    kind: 'image',
                    id: 'heart',
                    purpose: 'icon',
                    width: ICON_SIZE_PX,
                    height: ICON_SIZE_PX,
                    pixels: file.read(0, ICON_BYTES),
                },
            ];
        },
    };
}

const assets: PluginAssetsModule = {
    id: '{{id}}',
    extractors: new Map([['{{id}}-game', extractor]]),
};
export default assets;
