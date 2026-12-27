import { needsOf } from '../settings/settings-needs.js';
import { useNeeds } from './useNeeds.js';
import { usePlugins } from './usePlugins.js';

/* the cog's number is not urgent: the plugins are read again this often while Settings is shut */
const COG_POLL_MS = 30_000;

/** How many items "Needs you" lists now, for the number on the cog (SETTINGS-200): what the PC
 * says about its plugins while connected, less what this device dismissed. Unknown (not
 * connected, not read yet) is none, never a guess. Where the page may not change things
 * (`mayChange`, PAIRING-16: a visitor's phone that is not paired) "waiting on you" is untrue,
 * so there is no number and the plugins are not read for it (SETTINGS-204). */
export function useCogNeeds(connected: boolean, mayChange: boolean): number {
    const plugins = usePlugins(connected && mayChange, false, COG_POLL_MS);
    const { items } = useNeeds(needsOf(plugins.data?.plugins));
    return mayChange ? items.length : 0;
}
