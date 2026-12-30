import { SDK_API, VERSION_PATTERN, type PluginManifest } from './manifest.js';
import { compareVersions } from './permissions.js';

/**
 * The version of this sdk, which a core built from it speaks: what a plugin's `minSdk` is checked
 * against (SETTINGS-68). `min-sdk.test.ts` fails when it drifts from package.json.
 */
export const SDK_VERSION = '0.56.0';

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

/**
 * `minSdkProblem` for a manifest not read by the schema yet (SETTINGS-147): a plugin made for a
 * newer GameSlate may carry a shape this core's schema refuses, and the schema's words ("games.0
 * …") would hide the one thing the player can act on. Only a plain `major.minor.patch` string is
 * taken; anything else is the schema's to judge.
 */
export function minSdkProblemOfRaw(raw: unknown, coreSdk: string = SDK_VERSION): string | null {
    if (typeof raw !== 'object' || raw === null || !('minSdk' in raw)) return null;
    const { minSdk } = raw;
    if (typeof minSdk !== 'string' || !VERSION_PATTERN.test(minSdk)) return null;
    return minSdkProblem({ minSdk }, coreSdk);
}

/**
 * Why a manifest not read by the schema yet is built for another plugin contract, or null
 * (SETTINGS-50, SETTINGS-832): a contract-4 manifest fails the schema on its first build, and a
 * key this core doesn't know adds its own words in front, so the player reads the contract first.
 * Only a plain integer `sdkApi` is taken; anything else is the schema's to judge.
 */
export function contractProblemOfRaw(raw: unknown, core: number = SDK_API): string | null {
    if (typeof raw !== 'object' || raw === null || !('sdkApi' in raw)) return null;
    const { sdkApi } = raw;
    if (typeof sdkApi !== 'number' || !Number.isInteger(sdkApi) || sdkApi === core) return null;
    return `built for plugin contract ${sdkApi}, this core speaks ${core}`;
}
