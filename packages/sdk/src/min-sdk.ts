import type { PluginManifest } from './plugin-manifest.js';
import { compareVersions } from './plugin-permissions.js';

/**
 * The version of this sdk, which a core built from it speaks: what a plugin's `minSdk` is checked
 * against (SETTINGS-68). `min-sdk.test.ts` fails when it drifts from package.json.
 */
export const SDK_VERSION = '0.19.0';

/**
 * Why a core with sdk `coreSdk` can't take `manifest`, or null: it needs a newer sdk than the core
 * has (SETTINGS-66). A plugin without `minSdk` needs nothing in particular (SETTINGS-67).
 */
export function minSdkProblem(
    manifest: Pick<PluginManifest, 'minSdk'>,
    coreSdk: string = SDK_VERSION,
): string | null {
    const { minSdk } = manifest;
    if (minSdk === undefined || compareVersions(minSdk, coreSdk) <= 0) return null;
    return `needs GameSlate with sdk ${minSdk} or later (this one has ${coreSdk}); update GameSlate`;
}
