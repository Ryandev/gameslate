import type { PluginManifest } from './manifest.js';
import { compareVersions } from './permissions.js';

/**
 * The version of this sdk, which a core built from it speaks: what a plugin's `minSdk` is checked
 * against (SETTINGS-68). `min-sdk.test.ts` fails when it drifts from package.json.
 */
export const SDK_VERSION = '0.42.0';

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
    return `This plugin needs a newer GameSlate: update GameSlate and try again (it needs sdk ${minSdk} or later; this one has ${coreSdk}).`;
}

const PLAIN_VERSION = /^\d+\.\d+\.\d+$/;

/**
 * `minSdkProblem` for a manifest not read by the schema yet (SETTINGS-147): a plugin made for a
 * newer GameSlate may carry a shape this core's schema refuses, and the schema's words ("games.0
 * …") would hide the one thing the player can act on. Only a plain `major.minor.patch` string is
 * taken; anything else is the schema's to judge.
 */
export function minSdkProblemOfRaw(raw: unknown, coreSdk: string = SDK_VERSION): string | null {
    if (typeof raw !== 'object' || raw === null || !('minSdk' in raw)) return null;
    const { minSdk } = raw;
    if (typeof minSdk !== 'string' || !PLAIN_VERSION.test(minSdk)) return null;
    return minSdkProblem({ minSdk }, coreSdk);
}
