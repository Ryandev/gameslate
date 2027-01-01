import { SDK_API } from './manifest.js';

/**
 * The version of this sdk, which a core built from it speaks: what a plugin's `minSdk` is checked
 * against (SETTINGS-68). `min-sdk.test.ts` fails when it drifts from package.json.
 */
export const SDK_VERSION = '0.65.0';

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
