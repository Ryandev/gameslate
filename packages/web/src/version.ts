/* The core's version, from the root package.json, put in by the build (vite.config.ts) and the
 * tests (vitest.config.ts) under the name the daemon's bundle uses; never typed in the UI. */
declare const __GAMESLATE_VERSION__: string;

export const CORE_VERSION: string = __GAMESLATE_VERSION__;
