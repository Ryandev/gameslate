import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { zipEntries } from '../../../sdk/build/zip.mjs';
import type { FakeRoute } from './plugin-release.js';

/*
 * Signed tester releases for the updater's tests, made with throwaway keys and served by a fake
 * GitHub (docs/specs/updates.md). The real release tools make the same files
 * (tools/update-signing.mjs); tests/update-signing.test.ts holds the two formats together.
 */

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export interface TestKey {
    publicKey: string;
    privateKey: KeyObject;
}

export function newKey(): TestKey {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const x = publicKey.export({ format: 'jwk' }).x ?? '';
    return { publicKey: Buffer.from(x, 'base64url').toString('base64'), privateKey };
}

const LABELS = {
    statement: 'mabel-release-key-v1',
    manifest: 'mabel-update-manifest-v1',
    linuxManifest: 'mabel-linux-manifest-v1',
    pluginList: 'mabel-plugin-list-v1',
};

/** `key`'s signature file for `bytes` as `kind`. */
export function signed(kind: keyof typeof LABELS, bytes: Buffer, key: TestKey): Buffer {
    const signature = sign(
        null,
        Buffer.concat([Buffer.from(`${LABELS[kind]}\n`), bytes]),
        key.privateKey,
    );
    const keyId = sha256(Buffer.from(key.publicKey, 'base64')).slice(0, 16);
    return Buffer.from(JSON.stringify({ keyId, signature: signature.toString('base64') }));
}

export function statementFile(
    serial: number,
    releaseKey: string | null,
    notAfter = '2099-12-31',
): Buffer {
    return Buffer.from(`${JSON.stringify({ format: 1, serial, releaseKey, notAfter }, null, 4)}\n`);
}

export interface TesterRelease {
    version: string;
    zip: Buffer;
    manifest: Buffer;
    /** the manifest's fields, to change before `manifestBytes` for a bad release */
    fields: Record<string, unknown>;
}

/** A tester zip (`Mabel-<version>/…`) and its manifest. A build holds no plugin (PLUGINS-69,
 * 71); `files` adds any other file. */
export function testerRelease(
    version: string,
    opts: { files?: Record<string, string> } = {},
): TesterRelease {
    const files: Record<string, Buffer> = {
        'Mabel.cmd': Buffer.from('@echo off\r\n'),
        'app/mabel.mjs': Buffer.from(`/* Mabel ${version} */\n`),
        'app/web/index.html': Buffer.from('<!doctype html>\n'),
        ...Object.fromEntries(
            Object.entries(opts.files ?? {}).map(([k, v]) => [k, Buffer.from(v)]),
        ),
    };
    const root = `Mabel-${version}`;
    const zip = zipEntries(
        Object.entries(files).map(([name, data]) => ({ name: `${root}/${name}`, data })),
    );
    const fields = {
        format: 1,
        product: 'mabel-windows-tester',
        version,
        zip: { name: `Mabel-${version}-windows.zip`, size: zip.length, sha256: sha256(zip) },
        files: Object.entries(files)
            .map(([path, data]) => ({ path, size: data.length, sha256: sha256(data) }))
            .sort((a, b) => (a.path < b.path ? -1 : 1)),
        node: { version: 'v24.5.0', sha256: 'c'.repeat(64) },
        notes: `What changed in ${version}.`,
    };
    return { version, zip, manifest: manifestBytes(fields), fields };
}

export const manifestBytes = (fields: Record<string, unknown>): Buffer =>
    Buffer.from(`${JSON.stringify(fields, null, 2)}\n`);

const RELEASES = 'https://github.com/mabelguide/mabelguide/releases';
const ASSETS = 'https://release-assets.githubusercontent.com/github-production-release-asset';

/** Serves a release as GitHub does: `latest/download/<name>` redirects to the tag's asset, which
 * redirects to the asset host. */
export function publishRelease(
    routes: Map<string, FakeRoute>,
    release: { version: string; zip: Buffer; manifest: Buffer },
    files: { statement: Buffer; statementSig: Buffer; manifestSig: Buffer },
): void {
    const tag = `v${release.version}`;
    const assets: Record<string, Buffer> = {
        'release-key.json': files.statement,
        'release-key.json.sig': files.statementSig,
        'update-manifest.json': release.manifest,
        'update-manifest.json.sig': files.manifestSig,
        [`Mabel-${release.version}-windows.zip`]: release.zip,
    };
    for (const [name, data] of Object.entries(assets)) {
        const host = `${ASSETS}/${tag}/${name}?sig=x`;
        routes.set(`${RELEASES}/download/${tag}/${name}`, { location: host });
        routes.set(host, data);
        routes.set(`${RELEASES}/latest/download/${name}`, {
            location: `/mabelguide/mabelguide/releases/download/${tag}/${name}`,
        });
    }
}
