import fs from 'node:fs';
import path from 'node:path';
import type { FetchFn } from '../install/fetch-plugin.js';
import { checkLinuxEntry, type LinuxEntry } from './linux-entry.js';
import { downloadNode, installedNodeSha, nodePinOf } from './linux-node.js';
import { unpackRelease } from './linux-tarball.js';
import { UpdateRecordUnreadable } from './linux-update-folder.js';
import {
    fetchReleaseFile,
    latestAssetUrl,
    linuxTarballUrl,
    type LatestAsset,
} from './release-fetch.js';
import {
    checkManifest,
    checkStatement,
    keyIdOf,
    sha256Hex,
    UpdateRefused,
    type SeenStatement,
} from './signed-files.js';
import { higherStatement, type StatementRecord } from './statement-record.js';

/*
 * The newest Linux release, fetched and checked by the Mabel already installed (docs/specs/linux-install.md,
 * LINUXINSTALL-58 to 60). Nothing of it runs here.
 */

/* the statement and the signatures (UPDATES-10), and the signed entry, which carries the notes */
const SMALL_FILE_BYTES = 4 * 1024;
const ENTRY_MAX_BYTES = 64 * 1024;
/* Windows' manifest names every file of its build */
const WINDOWS_MANIFEST_MAX_BYTES = 4 * 1024 * 1024;

/** What the signed files are read and checked with; no download of a release. */
export interface LookChecks {
    rootKey: string;
    floor: SeenStatement | null;
    record: StatementRecord;
    now: () => number;
    fetch: FetchFn;
}

function seenBefore(checks: LookChecks): SeenStatement | null {
    try {
        return higherStatement(checks.floor, checks.record.seen());
    } catch (e) {
        throw new UpdateRecordUnreadable("the key statement's record can't be read", { cause: e });
    }
}

const getLatest = (checks: LookChecks, name: LatestAsset, maxBytes = SMALL_FILE_BYTES) =>
    fetchReleaseFile(checks.fetch, latestAssetUrl(name), maxBytes);

/** The newest release's entry, and the key that signed it. */
export interface SignedRelease {
    entry: LinuxEntry;
    releaseKey: string;
}

/** The signed entry of the newest release: the key statement first, then the entry (UPDATES-11, 13). */
export async function signedRelease(checks: LookChecks): Promise<SignedRelease> {
    const get = (name: LatestAsset, maxBytes?: number) => getLatest(checks, name, maxBytes);
    const seen = seenBefore(checks);
    const bytes = await get('release-key.json');
    const signature = await get('release-key.json.sig');
    const statement = checkStatement({ bytes, signature }, checks.rootKey, seen, checks.now());
    const { releaseKey, serial } = statement;
    checks.record.raise({
        serial,
        sha256: sha256Hex(bytes),
        keyId: releaseKey === null ? null : keyIdOf(releaseKey),
    });
    if (releaseKey === null) throw new UpdateRefused('no-release-key');
    const entry = async () =>
        checkLinuxEntry(
            {
                bytes: await get('linux-manifest.json', ENTRY_MAX_BYTES),
                signature: await get('linux-manifest.json.sig'),
            },
            { releaseKey, serial },
        );
    /* the downloads can straddle a release being published: once more before refusing */
    const checked = await entry().catch((e: unknown) => {
        if (e instanceof UpdateRefused && e.reason === 'manifest-signature') return entry();
        throw e;
    });
    return { entry: checked, releaseKey };
}

export const newestRelease = async (checks: LookChecks): Promise<LinuxEntry> =>
    (await signedRelease(checks)).entry;

/** What is new in it, from Windows' signed manifest, the one that carries the notes (LINUXINSTALL-74);
 * null when that is another version's. */
export async function notesOfRelease(
    checks: LookChecks,
    { entry, releaseKey }: SignedRelease,
): Promise<string | null> {
    const bytes = await getLatest(checks, 'update-manifest.json', WINDOWS_MANIFEST_MAX_BYTES);
    const signature = await getLatest(checks, 'update-manifest.json.sig');
    const manifest = checkManifest(bytes, signature, releaseKey);
    return manifest.version === entry.version ? manifest.notes : null;
}

/** A checked release, unpacked and ready for its own installer. */
export interface ReadyRelease {
    installer: string;
    nodeDir: string;
    nodeSha256: string;
}

/** Downloads the release into `work`, checks it against its entry, and opens it there; its Node too,
 * when it isn't the one installed in `dataDir`. */
export async function fetchRelease(
    entry: LinuxEntry,
    folders: { work: string; dataDir: string },
    opts: { fetchLarge: FetchFn; unpackNode: (archive: string, into: string) => Promise<void> },
): Promise<ReadyRelease> {
    const { size, sha256 } = entry.tarball;
    const tarball = await fetchReleaseFile(opts.fetchLarge, linuxTarballUrl(entry.version), size);
    if (tarball.length !== size || sha256Hex(tarball) !== sha256)
        throw new UpdateRefused('zip-mismatch');
    /* the installer reads its version from its folder's name */
    const top = `mabel-${entry.version}`;
    const release = path.join(folders.work, top);
    unpackRelease(tarball, top, release);
    const installer = path.join(release, 'install-release.sh');
    if (!fs.existsSync(installer)) throw new UpdateRefused('files-mismatch');
    const pin = nodePinOf(release);
    if (installedNodeSha(folders.dataDir) === pin.sha256) {
        const nodeDir = path.join(folders.dataDir, 'node');
        return { installer, nodeDir, nodeSha256: pin.sha256 };
    }
    const archive = path.join(folders.work, pin.file);
    const nodeDir = path.join(folders.work, 'node');
    fs.writeFileSync(archive, await downloadNode(opts.fetchLarge, pin), { flag: 'wx' });
    fs.mkdirSync(nodeDir);
    await opts.unpackNode(archive, nodeDir);
    return { installer, nodeDir, nodeSha256: pin.sha256 };
}
