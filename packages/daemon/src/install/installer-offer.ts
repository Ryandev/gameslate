import { pluginPermissions } from '@gameslate/sdk';
import { permissionContextFor } from '../config/build-pins.js';
import { KNOWN_PLUGINS, type KnownEntry } from './known-plugins.js';

/*
 * What the Windows installer's Plugins page lists (PLUGINS-04, 84): each plugin of the core's index
 * with its name, its games and the permission lines the Known plugins install shows (SETTINGS-90),
 * said as this PC's system says them (Windows). `gameslate installer-offer` prints it; the
 * installer's build reads it, so the installer fetches nothing and holds no plugin code.
 */

export interface OfferedPlugin {
    id: string;
    name: string;
    games: string[];
    permissions: string[];
}

const WINDOWS = permissionContextFor(() => true);

export function installerOffer(index: readonly KnownEntry[] = KNOWN_PLUGINS): OfferedPlugin[] {
    return index.map(({ id, manifest }) => ({
        id,
        name: manifest.name,
        games: manifest.games.map(g => g.title),
        permissions: pluginPermissions(manifest, WINDOWS).map(p => p.label),
    }));
}

export const offerJson = (index?: readonly KnownEntry[]): string =>
    `${JSON.stringify(installerOffer(index), null, 2)}\n`;
