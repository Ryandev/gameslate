import { hashOfPlace, PLUGINS_PREFIX, type PluginPlace } from './settings-route.js';

/* Kept out of settings-route.ts: that module is reached from the app's shell state, which the AI
 * prompt's modules reach, and no module the prompt reaches may name a plugin's credits (SETTINGS-53). */

/** The hash of a plugin's page; `#settings/plugins` for none. */
export const hashOfPluginPlace = (place: PluginPlace | null): string =>
    place === null
        ? hashOfPlace('plugins')
        : `${PLUGINS_PREFIX}${place.id}${place.credits ? '/credits' : ''}`;
