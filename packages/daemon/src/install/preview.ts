import {
    fileLines,
    pluginFileGrants,
    pluginPermissions,
    type PluginPreview,
} from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import type { Fetched } from './fetch-plugin.js';

/** What a fetched plugin shows the player before it is installed: its own words (hostile text,
 * shown as text) and the core's permission lines. `knownAs` is the index's name for the id it
 * takes, if it takes a known plugin's (SETTINGS-94). */
export function previewOf(
    fetched: Fetched,
    replaces: PluginPreview['replaces'],
    knownAs: string | undefined,
): PluginPreview {
    const { manifest } = fetched;
    return {
        url: fetched.url,
        kind: fetched.kind,
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        games: manifest.games.map(g => ({ id: g.id, title: g.title })),
        permissions: pluginPermissions(manifest, PERMISSION_CONTEXT),
        files: fileLines(pluginFileGrants(manifest)),
        sha256: fetched.kind === 'manifest' ? fetched.bundle.sha256 : fetched.sha256,
        checksum: fetched.kind === 'manifest' ? 'manifest' : fetched.checksum,
        replaces,
        knownAs: knownAs ?? null,
    };
}
