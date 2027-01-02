/*
 * What tools/windows-path-made-up.mjs takes from the packages' own tests, so a made-up disc, plugin and
 * PlayStation are the same ones those tests read: bundled as it runs, in no build of Mabel.
 */
export { SDK_API } from '../packages/sdk/src/plugin-package/manifest.js';
export {
    psxBuildId,
    readPsxDisc,
    PSX_EXE_HEADER_BYTES,
    PSX_RAM_BYTES,
} from '../packages/sources/src/platforms/psx/psx-disc.js';
export {
    fakePsxEmulator,
    fakePsxImage,
    sliceReaderOf,
} from '../packages/sources/src/platforms/psx/testing/psx-fakes.js';
