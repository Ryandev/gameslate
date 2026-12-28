import type { ConsentState } from '../session/consent-messages.js';
import { useUpdates } from '../panels/UpdatesSection.js';
import { useNeedsYou } from './useNeedsYou.js';
import { usePlugins } from './usePlugins.js';
import { useBusy, type BusySaid } from './useBusy.js';
import type { Busy } from '../settings/busy.js';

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
): { count: number; busy: Busy | null; said: BusySaid } {
    const reading = connected && mayChange;
    /* every screen reads what the PC runs, for the bar (NOTICE-10); only a screen that may act
     * reads the rest */
    const plugins = usePlugins(connected, false);
    const updates = useUpdates(reading);
    const { busy, said } = useBusy(plugins.data, connected);
    const needs = useNeedsYou({
        plugins: mayChange ? plugins.data : null,
        consent: mayChange ? consent : null,
        updates: mayChange ? updates.data : null,
    });
    return { count: mayChange ? needs.count : 0, busy, said };
}
