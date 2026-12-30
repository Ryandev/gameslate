import type { PluginManifest } from '@mabelguide/sdk';
import type { InstallerOptions } from './install-options.js';
import type { InstallState } from './install-state.js';
import type { KnownEntry } from './known-plugins.js';
import type { WantedHost } from './wanted-install.js';

/*
 * What the installer lends to the first-start install (wanted-install.ts), built from its own
 * parts so installer.ts stays about installing (PLUGINS-61 to 64).
 */

export interface WantedParts {
    state(): InstallState;
    write(state: InstallState): void;
    index: readonly KnownEntry[];
    opts: Pick<InstallerOptions, 'fetch' | 'loaded'>;
    /** whether `installed.json` holds a copy added under this id */
    hasRecorded(id: string): boolean;
    /** installs the zip as a first start (PLUGINS-63) */
    activate(
        zip: Buffer,
        manifest: PluginManifest,
        source: { url: string; kind: 'index'; autoUpdate: false },
    ): Promise<void>;
}

export function wantedHostFor(parts: WantedParts): WantedHost {
    return {
        state: () => parts.state(),
        write: state => parts.write(state),
        index: parts.index,
        fetch: parts.opts.fetch,
        isHere: id => parts.hasRecorded(id) || parts.opts.loaded().some(p => p.manifest.id === id),
        install: (zip, pin) =>
            parts.activate(zip, pin.manifest, {
                url: pin.url,
                kind: 'index',
                autoUpdate: false,
            }),
    };
}
