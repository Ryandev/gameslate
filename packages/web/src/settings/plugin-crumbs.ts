import type { PluginsResponse } from '@mabelguide/sdk';
import { hashOfPluginPlace } from './plugin-hash.js';
import type { PluginPlace } from './settings-route.js';

export interface Crumb {
    label: string;
    href: string;
    onGo: () => void;
}

/** The steps after "Plugins" for a plugin's page (SETTINGS-313): its name, then Credits. Only a
 * plugin the PC lists has one; an id it doesn't list is shown the list, with no extra step. */
export function pluginCrumbs(
    place: PluginPlace | null,
    data: Pick<PluginsResponse, 'plugins' | 'known'> | null | undefined,
    onGo: (to: PluginPlace) => void,
): Crumb[] {
    if (place === null || !data) return [];
    const name =
        data.plugins.find(p => p.id === place.id)?.name ??
        data.known.find(k => k.id === place.id)?.name;
    if (name === undefined) return [];
    const page = { id: place.id, credits: false };
    const steps: Crumb[] = [{ label: name, href: hashOfPluginPlace(page), onGo: () => onGo(page) }];
    if (place.credits && data.plugins.some(p => p.id === place.id)) {
        steps.push({
            label: 'Credits',
            href: hashOfPluginPlace(place),
            onGo: () => onGo(place),
        });
    }
    return steps;
}
