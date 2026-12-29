import { usePlugins } from '../hooks/usePlugins.js';

/** What the front page says of plugins in place of "No game streaming" (PLUGINS-94, 95): to add them,
 * that the chosen ones are on their way, or that none could be installed; null for nothing to say. */
export type NoPluginsLine = 'add' | 'coming' | 'failed' | null;

/**
 * Read from the PC's own plugin list while no game streams: null until that list has come, so the page
 * never claims it before it knows. A list with a plugin in it (or a hidden one) says nothing.
 */
export function useNoPlugins(whileNoGame: boolean): NoPluginsLine {
    const { data } = usePlugins(whileNoGame, false);
    if (!whileNoGame || data === null) return null;
    if (data.plugins.length > 0 || data.hidden.length > 0) return null;
    const wanted = data.wanted ?? [];
    if (wanted.some(w => !w.failed)) return 'coming';
    if (wanted.length > 0 || data.refused.length > 0) return 'failed';
    return 'add';
}
