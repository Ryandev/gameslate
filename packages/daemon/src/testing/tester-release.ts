import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { PluginManifest } from '@gameslate/sdk';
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

const LABELS = { statement: 'gameslate-release-key-v1', manifest: 'gameslate-update-manifest-v1' };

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

/** A plugin manifest for a pinned preset; `builds` sets what memory it asks to read. */
export function presetManifest(id: string, version: string, buildIds = ['aaaa']): PluginManifest {
    return {
        id,
        name: `Plugin ${id}`,
        version,
        sdkApi: 5,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        games: [
            {
                id: `${id}-game`,
                title: `Game ${id}`,
                inputs: [],
                downloads: [],
                builds: buildIds.map(b => ({ id: b, name: 'game.exe', kind: 'program' as const })),
            },
        ],
    };
}

export interface TesterRelease {
    version: string;
    zip: Buffer;
    manifest: Buffer;
    /** the manifest's fields, to change before `manifestBytes` for a bad release */
    fields: Record<string, unknown>;
}

/** A tester zip (`GameSlate-<version>/…`) and its manifest; `plugins` are raw manifest objects. */
export function testerRelease(
    version: string,
    opts: { plugins?: Array<Record<string, unknown>>; files?: Record<string, string> } = {},
): TesterRelease {
    const plugins = opts.plugins ?? [{ ...presetManifest('demo', '1.0.0') }];
    const files: Record<string, Buffer> = {
        'GameSlate.cmd': Buffer.from('@echo off\r\n'),
        'app/gameslate.mjs': Buffer.from(`/* GameSlate ${version} */\n`),
        'app/web/index.html': Buffer.from('<!doctype html>\n'),
        ...Object.fromEntries(
            plugins.map(p => [
                `app/plugins/${String(p.id)}/manifest.json`,
                Buffer.from(JSON.stringify(p)),
            ]),
        ),
        ...Object.fromEntries(
            Object.entries(opts.files ?? {}).map(([k, v]) => [k, Buffer.from(v)]),
        ),
    };
    const root = `GameSlate-${version}`;
    const zip = zipEntries(
        Object.entries(files).map(([name, data]) => ({ name: `${root}/${name}`, data })),
    );
    const fields = {
        format: 1,
        product: 'gameslate-windows-tester',
        version,
        zip: { name: `GameSlate-${version}-windows.zip`, size: zip.length, sha256: sha256(zip) },
        files: Object.entries(files)
            .map(([path, data]) => ({ path, size: data.length, sha256: sha256(data) }))
            .sort((a, b) => (a.path < b.path ? -1 : 1)),
        plugins: plugins.map(p => ({
            id: String(p.id),
            version: String(p.version),
            sha256: 'b'.repeat(64),
        })),
        node: { version: 'v24.5.0', sha256: 'c'.repeat(64) },
        notes: `What changed in ${version}.`,
    };
    return { version, zip, manifest: manifestBytes(fields), fields };
}

export const manifestBytes = (fields: Record<string, unknown>): Buffer =>
    Buffer.from(`${JSON.stringify(fields, null, 2)}\n`);

const RELEASES = 'https://github.com/Ryandev/gameslate/releases';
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
        [`GameSlate-${release.version}-windows.zip`]: release.zip,
    };
    for (const [name, data] of Object.entries(assets)) {
        const host = `${ASSETS}/${tag}/${name}?sig=x`;
        routes.set(`${RELEASES}/download/${tag}/${name}`, { location: host });
        routes.set(host, data);
        routes.set(`${RELEASES}/latest/download/${name}`, {
            location: `/Ryandev/gameslate/releases/download/${tag}/${name}`,
        });
    }
}
