import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FakeRoute } from './plugin-release.js';
import { signed, statementFile, type TestKey } from './tester-release.js';

/*
 * Signed Linux releases for the updater's tests, signed with throwaway keys and served as GitHub serves them (docs/specs/linux-install.md, LINUXINSTALL-20).
 */

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const RELEASES = 'https://github.com/mabelguide/mabelguide/releases';
const ASSETS = 'https://release-assets.githubusercontent.com/github-production-release-asset';

export const NODE_FILE = 'node-v24.24.0-linux-x64.tar.gz';
export const NODE_URL = `https://nodejs.org/dist/v24.24.0/${NODE_FILE}`;
export const nodePin = (archive: Buffer): string => `v24.24.0 ${NODE_FILE} ${sha256(archive)}\n`;

export interface LinuxRelease {
    version: string;
    tarball: Buffer;
    /** the signed entry's fields, for a test to change */
    entry: {
        format: number;
        product: string;
        version: string;
        serial: number;
        tarball: { name: string; url: string; size: number; sha256: string };
        notes: string;
    } & Record<string, unknown>;
}

/** A release whose tarball holds `files`, packed in `dir` by the release tool the test passes
 * (no source here may name `tools/`). */
export function linuxRelease(
    packer: { dir: string; pack: (stage: string, top: string) => Buffer },
    version: string,
    files: Record<string, string>,
): LinuxRelease {
    const top = `mabel-${version}`;
    const stage = fs.mkdtempSync(path.join(packer.dir, 'stage-'));
    for (const [name, text] of Object.entries(files)) {
        const file = path.join(stage, top, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    }
    const tarball = packer.pack(stage, top);
    const name = `${top}.tar.gz`;
    return {
        version,
        tarball,
        entry: {
            format: 1,
            product: 'mabel-linux',
            version,
            serial: 1,
            tarball: {
                name,
                url: `${RELEASES}/download/v${version}/${name}`,
                size: tarball.length,
                sha256: sha256(tarball),
            },
            notes: 'notes',
        },
    };
}

/** Serves it as the latest release. */
export function publishLinuxRelease(
    routes: Map<string, FakeRoute>,
    release: LinuxRelease,
    keys: {
        root: TestKey;
        release: TestKey;
        /** the entry's signer, when it isn't the release key */
        entrySigner?: TestKey;
        statement?: Buffer;
        /** Windows' manifest of the same release, which carries the notes */
        windowsManifest?: Buffer;
    },
): void {
    const statement = keys.statement ?? statementFile(1, keys.release.publicKey);
    const entry = Buffer.from(JSON.stringify(release.entry));
    const assets: Record<string, Buffer> = {
        'release-key.json': statement,
        'release-key.json.sig': signed('statement', statement, keys.root),
        'linux-manifest.json': entry,
        'linux-manifest.json.sig': signed('linuxManifest', entry, keys.entrySigner ?? keys.release),
        [`mabel-${release.version}.tar.gz`]: release.tarball,
    };
    if (keys.windowsManifest) {
        const signature = signed('manifest', keys.windowsManifest, keys.release);
        assets['update-manifest.json'] = keys.windowsManifest;
        assets['update-manifest.json.sig'] = signature;
    }
    for (const [name, data] of Object.entries(assets)) {
        const tagged = `/mabelguide/mabelguide/releases/download/v${release.version}/${name}`;
        const host = `${ASSETS}/v${release.version}/${name}?sig=x`;
        routes.set(`${RELEASES}/latest/download/${name}`, { location: tagged });
        routes.set(`https://github.com${tagged}`, { location: host });
        routes.set(host, data);
    }
}
