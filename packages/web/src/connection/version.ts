/* The core's version, from the root package.json, put in by the build (vite.config.ts) and the
 * tests (vitest.config.ts) under the name the daemon's bundle uses; never typed in the UI. */
declare const __MABEL_VERSION__: string;

export const CORE_VERSION: string = __MABEL_VERSION__;

/** Where Mabel's source and issues are: Settings → About links it, and a problem report is
 * opened there (REPORTS-02). Here, not in AboutSection, so the report's module doesn't import a
 * panel that imports it back (a cycle the built app reached before the constant was set). */
export const SOURCE_URL = 'https://github.com/mabelguide/mabelguide';
