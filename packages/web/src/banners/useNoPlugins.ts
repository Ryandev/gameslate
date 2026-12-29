import { usePlugins } from '../hooks/usePlugins.js';

/**
 * Whether the PC holds no plugin at all (PLUGINS-94), read from the PC's own plugin list while no
 * game streams: `false` until that list has come, so the page never claims it before it knows.
 */
export function useNoPlugins(whileNoGame: boolean): boolean {
    const { data } = usePlugins(whileNoGame, false);
    return whileNoGame && data !== null && data.plugins.length === 0 && data.hidden.length === 0;
}
