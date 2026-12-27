import type { ConsentState } from '../session/consent-messages.js';
import { useUpdates } from '../panels/UpdatesSection.js';
import { useNeedsYou } from './useNeedsYou.js';
import { usePlugins } from './usePlugins.js';

/* the cog's number is not urgent: the plugins are read again this often while Settings is shut */
const COG_POLL_MS = 30_000;

/** How many items "Needs you" lists now, for the number on the cog (SETTINGS-200): the one list the
 * page reads (SETTINGS-347), from what the PC says about its plugins and updates and the read
 * questions it asks, less what this device dismissed. Unknown (not connected, not read yet) is
 * none, never a guess. Where the page may not change things (`mayChange`, PAIRING-16: a visitor's
 * phone that is not paired) "waiting on you" is untrue, so there is no number and nothing is read
 * for it (SETTINGS-204). */
export function useCogNeeds(
    connected: boolean,
    mayChange: boolean,
    consent: ConsentState | null | undefined,
): number {
    const reading = connected && mayChange;
    const plugins = usePlugins(reading, false, COG_POLL_MS);
    const updates = useUpdates(reading);
    const needs = useNeedsYou({
        plugins: mayChange ? plugins.data : null,
        consent: mayChange ? consent : null,
        updates: mayChange ? updates.data : null,
    });
    return mayChange ? needs.count : 0;
}
