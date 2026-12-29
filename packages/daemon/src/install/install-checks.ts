import createDebug from 'debug';
import type { PluginManifest } from '@gameslate/sdk';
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
        });
    }
    const problem =
        (published ? zipMismatch(published, manifest) : null) ??
        claimProblem(
            manifest,
            loaded.filter(p => p.manifest.id !== manifest.id),
        );
    if (problem) {
        log('%s %s refused: %s', manifest.id, manifest.version, problem);
        throw new RejectedVersion({
            kind: 'checks',
            version: manifest.version,
            detail: problem,
            id: manifest.id,
        });
    }
    return { manifest, files };
}
