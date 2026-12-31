import { encodePng } from '@mabelguide/sources';
import {
    AssetWriter as CoreWriter,
    type AssetStore,
    type ListsGap,
} from '@mabelguide/sdk/assets-core';
import { FsAssetStore } from './store.js';
import type { WebpEncoder } from './webp.js';

export {
    ASSETS_MANIFEST,
    AssetIndexSchema,
    MANIFEST,
    type AssetIndex,
} from '@mabelguide/sdk/assets-core';

/** The writer (the sdk's, node-free) with the daemon's disk and encoders: `to` is the game's folder
 * or a store; images are encoded by Node's zlib (PNG) and libwebp's wasm (WebP). */
export class AssetWriter extends CoreWriter {
    constructor(
        to: string | AssetStore,
        gameId: string,
        webp: WebpEncoder | null = null,
        listsGap?: ListsGap,
    ) {
        super(
            typeof to === 'string' ? new FsAssetStore(to) : to,
            gameId,
            { png: encodePng, webp },
            listsGap,
        );
    }
}
