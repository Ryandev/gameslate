import fs from 'node:fs';
import path from 'node:path';
import { readCapped, TooLarge, type FetchFn } from '../install/fetch-plugin.js';
import { UpdateUnreachable } from './release-fetch.js';
import { sha256Hex, UpdateRefused } from './signed-files.js';

/*
 * The Node a release is installed with (docs/specs/linux-install.md, LINUXINSTALL-59): named by
 * `node-pin` in its tarball, which the signed entry covers.
 */

const MAX_NODE_BYTES = 100_000_000;
const NODE_DIST = 'https://nodejs.org/dist';
/* deploy/linux/node-pin: one line, <version> <file> <sha256>, as install.sh reads it */
const PIN = /^(v\d+\.\d+\.\d+) (node-\1-linux-x64\.tar\.gz) ([0-9a-f]{64})\n?$/;

export interface NodePin {
    version: string;
    file: string;
    sha256: string;
}

/** The release's pin; a tarball with none, or an unreadable one, is refused. */
export function nodePinOf(release: string): NodePin {
    const file = path.join(release, 'node-pin');
    const match = fs.existsSync(file) ? PIN.exec(fs.readFileSync(file, 'utf8')) : null;
    const [, version, name, sha256] = match ?? [];
    if (version === undefined || name === undefined || sha256 === undefined)
        throw new UpdateRefused('files-mismatch');
    return { version, file: name, sha256 };
}

/** The sha256 of the Node download that is installed in `dataDir`, or null when it isn't recorded. */
export function installedNodeSha(dataDir: string): string | null {
    const file = path.join(dataDir, 'node/.mabel-node-sha256');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}

/** The pinned Node's archive, from nodejs.org itself (a redirect is refused), once its sha256 matches. */
export async function downloadNode(fetchFn: FetchFn, pin: NodePin): Promise<Buffer> {
    const url = `${NODE_DIST}/${pin.version}/${pin.file}`;
    const unreachable = (e: unknown): never => {
        throw new UpdateUnreachable(e instanceof Error ? e.message : String(e));
    };
    const answer = await fetchFn(url).catch(unreachable);
    if (!answer.ok) throw new UpdateUnreachable(`${url}: HTTP ${answer.status}`);
    const bytes = await readCapped(answer, MAX_NODE_BYTES, url).catch((e: unknown) => {
        if (e instanceof TooLarge) throw new UpdateRefused('too-large');
        return unreachable(e);
    });
    if (sha256Hex(bytes) !== pin.sha256) throw new UpdateRefused('zip-mismatch');
    return bytes;
}
