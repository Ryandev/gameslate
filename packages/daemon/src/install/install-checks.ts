import createDebug from 'debug';
import { PREVIOUS_SDK_API, SDK_API, type PluginManifest } from '@gameslate/sdk';
import { claimProblem } from '../plugins/loader.js';
import { zipManifest, zipMismatch } from './fetch-plugin.js';
import { RejectedVersion } from './install-rejected.js';
import { readZip, type ZipFile } from './zip.js';

const log = createDebug('gameslate:install');

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The checks on a zip whose hash held, before anything is unpacked: it reads, its manifest is the
 * published one, and no other loaded plugin provides its games. Throws `RejectedVersion`, whose
 * words are the core's; what the check said goes to the log (PLUGINS-09).
 */
export function checkedZip(
    zip: Buffer,
    published: PluginManifest | null,
    loaded: Parameters<typeof claimProblem>[1],
): { manifest: PluginManifest; files: ZipFile[] } {
    let files: ZipFile[];
    let manifest: PluginManifest;
    try {
        files = readZip(zip);
        manifest = zipManifest(files);
    } catch (e) {
        /* Reported: the install answers "couldn't be installed", and the log keeps the cause */
        log('a zip that passed its hash is unreadable: %s', errorText(e));
        throw new RejectedVersion({
            kind: 'unreadable',
            version: published?.version ?? null,
            detail: errorText(e),
            id: published?.id ?? null,
            ofBytes: true,
        });
    }
    const mismatch = published ? zipMismatch(published, manifest) : null;
    /* another plugin providing a game is this PC's, not a fault of the zip (PLUGINS-38) */
    const claim = mismatch
        ? null
        : claimProblem(
              manifest,
              loaded.filter(p => p.manifest.id !== manifest.id),
          );
    const problem = mismatch ?? claim;
    if (problem) {
        log('%s %s refused: %s', manifest.id, manifest.version, problem);
        throw new RejectedVersion({
            kind: 'checks',
            version: manifest.version,
            detail: problem,
            id: manifest.id,
            ofBytes: mismatch !== null,
        });
    }
    return { manifest, files };
}

/** Why this PC can't take the plugin, whatever its bytes: a contract this core doesn't speak, or
 * a game folder the PC doesn't have (PLUGINS-38); null when it can. */
export function pcProblemOf(
    manifest: PluginManifest,
    folderProblem: (manifest: PluginManifest) => string | null,
): string | null {
    if (manifest.sdkApi !== SDK_API && manifest.sdkApi !== PREVIOUS_SDK_API) {
        return `built for plugin contract ${manifest.sdkApi}, this core speaks ${SDK_API}`;
    }
    return folderProblem(manifest);
}
