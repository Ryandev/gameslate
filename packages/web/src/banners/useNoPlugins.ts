import type { PluginsResponse } from '@mabelguide/sdk';
import { usePlugins } from '../hooks/usePlugins.js';
import type { NoPluginsLine } from './NoGameBanner.js';

/** What to say of the PC's plugin list: nothing until it has come, or with a plugin in it (or a
 * hidden one). */
export function noPluginsOf(data: PluginsResponse | null): NoPluginsLine {
    if (data === null || data.plugins.length > 0 || data.hidden.length > 0) return null;
    if (data.chosen === 'coming') return 'coming';
    if (data.chosen === 'failed' || data.refused.length > 0) return 'failed';
    return 'add';
}

/**
 * Read from the PC's own plugin list while no game streams: null until that list has come, so the page
 * never claims it before it knows. A list with a plugin in it (or a hidden one) says nothing.
 */
export function useNoPlugins(whileNoGame: boolean): NoPluginsLine {
    const { data } = usePlugins(whileNoGame, false);
    return whileNoGame ? noPluginsOf(data) : null;
}
