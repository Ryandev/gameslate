/*
 * The signed files of a tester release (docs/specs/updates.md): the root-signed release-key
 * statement and the release-signed update manifest, with Node's own ed25519. The maintainer's key
 * tool (signing-keys.mjs) and the release job's signer (release-manifest.mjs) both use it.
 *
 * The daemon checks these files with its own code (packages/daemon/src/updates/signed-files.ts):
 * the bundle can't import a tool. tests/update-signing.test.ts signs here and verifies there, so
 * the two fail together when they drift.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readZip, sha256Of } from './package-windows-tester.mjs';

/** What each signature covers besides the file's bytes, so one kind never verifies as another
 * (UPDATES-02). */
export const SIGNED_KINDS = {
    statement: 'gameslate-release-key-v1',
    manifest: 'gameslate-update-manifest-v1',
    /* the Linux install's own entry: its signature never verifies as the Windows manifest's, nor
     * the other way (LINUXINSTALL-20) */
    linuxManifest: 'gameslate-linux-manifest-v1',
};

export const PRODUCT = 'gameslate-windows-tester';
export const LINUX_PRODUCT = 'gameslate-linux';
/** Where a release's files are: the Linux entry names its tarball by this address (LINUXINSTALL-20). */
export const RELEASE_DOWNLOADS = 'https://github.com/Ryandev/gameslate/releases/download';
export const MAX_NOTES_CHARS = 4000;
const RAW_KEY_BYTES = 32;

/** A public key as the files carry it: its 32 raw bytes in base64. */
export function publicKeyText(key) {
    const jwk = crypto.createPublicKey(key).export({ format: 'jwk' });
    if (jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string') throw new Error('not an ed25519 key');
    return Buffer.from(jwk.x, 'base64url').toString('base64');
}

/** The key object for a public key's text; throws unless it is 32 bytes of base64. */
export function publicKeyFrom(text) {
    if (typeof text !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(text))
        throw new Error('a public key is 32 bytes in base64');
    const raw = Buffer.from(text, 'base64');
    if (raw.length !== RAW_KEY_BYTES) throw new Error('a public key is 32 bytes in base64');
    return crypto.createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
        format: 'jwk',
    });
}

/** A key's id: the first 16 hex digits of the sha256 of its raw bytes. */
export const keyId = text => sha256Of(Buffer.from(text, 'base64')).slice(0, 16);

/** An ed25519 private key from PEM text (a key file, or the release secret), decrypted with
 * `passphrase` when it is encrypted; throws without quoting the text. */
export function privateKeyFrom(pem, passphrase) {
    let key;
    try {
        key = crypto.createPrivateKey(passphrase === undefined ? pem : { key: pem, passphrase });
    } catch {
        throw new Error('not a private key in PEM form, or the wrong passphrase');
    }
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('not an ed25519 private key');
    return key;
}

const signedBytes = (kind, bytes) =>
    Buffer.concat([Buffer.from(`${SIGNED_KINDS[kind]}\n`, 'utf8'), bytes]);

/** The signature file for `bytes`: `{ keyId, signature }`. */
export function signFile(kind, bytes, privateKey) {
    const signature = crypto.sign(null, signedBytes(kind, bytes), privateKey).toString('base64');
    const id = keyId(publicKeyText(privateKey));
    return `${JSON.stringify({ keyId: id, signature })}\n`;
}

/** Throws unless `signatureText` is `publicText`'s signature of `bytes` as `kind`. */
export function verifyFile(kind, bytes, signatureText, publicText) {
    const sig = JSON.parse(signatureText);
    if (sig.keyId !== keyId(publicText)) throw new Error(`signed by another key (${sig.keyId})`);
    const ok = crypto.verify(
        null,
        signedBytes(kind, bytes),
        publicKeyFrom(publicText),
        Buffer.from(sig.signature, 'base64'),
    );
    if (!ok) throw new Error('the signature does not verify');
}

/** `deploy/update-keys/root.json`'s key, or null while the maintainer has made none
 * (UPDATES-07); throws for anything else. */
export function readRootKey(text) {
    const json = JSON.parse(text);
    const keys = Object.keys(json);
    if (keys.length !== 1 || keys[0] !== 'publicKey')
        throw new Error('root.json holds only { "publicKey": … }');
    if (json.publicKey === null) return null;
    publicKeyFrom(json.publicKey);
    return json.publicKey;
}

export const rootKeyFile = publicKey => `${JSON.stringify({ publicKey }, null, 4)}\n`;

export const MAX_STATEMENT_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The last moment a statement whose `notAfter` is `date` holds: the end of that day, UTC. */
export const statementEndMs = date => Date.parse(`${date}T23:59:59.999Z`);

/** The `notAfter` date `days` after `nowMs` (1 to 400). */
export function notAfterDate(nowMs, days) {
    if (!Number.isSafeInteger(days) || days < 1 || days > MAX_STATEMENT_DAYS)
        throw new Error(`a statement lasts 1 to ${MAX_STATEMENT_DAYS} days`);
    return new Date(nowMs + days * DAY_MS).toISOString().slice(0, 10);
}

/** A release-key statement's text (UPDATES-13): a null key revokes without a replacement. */
export function statementText(serial, releaseKey, notAfter) {
    if (!Number.isSafeInteger(serial) || serial < 1) throw new Error('a serial is 1 or more');
    if (releaseKey !== null) publicKeyFrom(releaseKey);
    if (!DATE.test(notAfter) || Number.isNaN(statementEndMs(notAfter)))
        throw new Error('notAfter is a date, YYYY-MM-DD');
    return `${JSON.stringify({ format: 1, serial, releaseKey, notAfter }, null, 4)}\n`;
}

export function parseStatement(text) {
    const s = JSON.parse(text);
    if (s.format !== 1 || !Number.isSafeInteger(s.serial) || s.serial < 1)
        throw new Error('not a release-key statement');
    if (s.releaseKey !== null) publicKeyFrom(s.releaseKey);
    if (typeof s.notAfter !== 'string' || !DATE.test(s.notAfter))
        throw new Error('the statement has no notAfter date');
    return { serial: s.serial, releaseKey: s.releaseKey, notAfter: s.notAfter };
}

/** The tag's annotation as release notes: plain text, at most 4,000 characters. */
export function releaseNotes(text) {
    const notes = text.replace(/\r\n/g, '\n').trim();
    if (notes === '')
        throw new Error('the tag has no message: tag with git tag -a, saying what changed');
    if (notes.length > MAX_NOTES_CHARS)
        throw new Error(`the release notes are over ${MAX_NOTES_CHARS} characters`);
    return notes;
}

/* the plugin folders a zip's app holds, by id, with the version their manifest names */
function zipPlugins(files, root) {
    const prefix = `${root}/app/plugins/`;
    const found = new Map();
    for (const [name, data] of files) {
        if (!name.startsWith(prefix)) continue;
        const [id, ...rest] = name.slice(prefix.length).split('/');
        if (rest.join('/') !== 'manifest.json') {
            if (!found.has(id)) found.set(id, null);
            continue;
        }
        found.set(id, JSON.parse(data.toString('utf8')).version);
    }
    return found;
}

/** Throws unless the zip's plugin folders are exactly the lock's ids at the lock's versions. */
export function checkPluginsMatchLock(files, root, lockPlugins) {
    const found = zipPlugins(files, root);
    const want = new Map(lockPlugins.map(p => [p.id, p.version]));
    const problems = [];
    for (const [id, version] of want)
        if (found.get(id) !== version)
            problems.push(`${id} ${version} is ${found.has(id) ? `${found.get(id)}` : 'missing'}`);
    for (const id of found.keys()) if (!want.has(id)) problems.push(`${id} isn't in the lock`);
    if (problems.length > 0)
        throw new Error(`the zip's plugins aren't the lock's: ${problems.join('; ')}`);
}

/** The update manifest's text for a tester zip (UPDATES-05). */
export function manifestText({ version, zipName, zip, lock, nodePin, notes }) {
    if (zipName !== `GameSlate-${version}-windows.zip`)
        throw new Error(`the zip is ${zipName}, not GameSlate-${version}-windows.zip`);
    const root = `GameSlate-${version}`;
    const files = readZip(zip);
    const outside = [...files.keys()].filter(n => !n.startsWith(`${root}/`));
    if (outside.length > 0) throw new Error(`files outside ${root}/: ${outside.join(', ')}`);
    const plugins = lock.plugins.map(p => ({ id: p.id, version: p.version, sha256: p.sha256 }));
    checkPluginsMatchLock(files, root, plugins);
    const manifest = {
        format: 1,
        product: PRODUCT,
        version,
        zip: { name: zipName, size: zip.length, sha256: sha256Of(zip) },
        files: [...files]
            .map(([name, data]) => ({
                path: name.slice(root.length + 1),
                size: data.length,
                sha256: sha256Of(data),
            }))
            .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
        plugins,
        node: { version: nodePin.version, sha256: nodePin.sha256 },
        notes: releaseNotes(notes),
    };
    return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The Linux install's signed entry for a release's tarball (LINUXINSTALL-20): its own file,
 * separate from the Windows manifest. `serial` is the committed release-key statement's. */
export function linuxManifestText({ version, tarName, tar, serial, notes }) {
    if (tarName !== `gameslate-${version}.tar.gz`)
        throw new Error(`the tarball is ${tarName}, not gameslate-${version}.tar.gz`);
    if (!Number.isSafeInteger(serial) || serial < 1) throw new Error('a serial is 1 or more');
    const manifest = {
        format: 1,
        product: LINUX_PRODUCT,
        version,
        serial,
        tarball: {
            name: tarName,
            url: `${RELEASE_DOWNLOADS}/v${version}/${tarName}`,
            size: tar.length,
            sha256: sha256Of(tar),
        },
        notes: releaseNotes(notes),
    };
    return `${JSON.stringify(manifest, null, 2)}\n`;
}

/* a path with its links resolved, as far as it exists: a link into the checkout is inside it */
function realPath(p) {
    const abs = path.resolve(p);
    if (fs.existsSync(abs)) return fs.realpathSync(abs);
    const parent = path.dirname(abs);
    return parent === abs ? abs : path.join(realPath(parent), path.basename(abs));
}

/** Whether `file` lies inside `dir`, links resolved. */
export function isInside(dir, file) {
    const rel = path.relative(realPath(dir), realPath(file));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Writes a private key to a new file only its owner can read, encrypted when a passphrase is
 * given: never inside the repo, never over a file (UPDATES-01). */
export function writePrivateKey(repoRoot, file, key, passphrase) {
    if (isInside(repoRoot, file))
        throw new Error(`${file} is inside the repository: keep private keys outside it`);
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true, mode: 0o700 });
    const encrypted = passphrase === undefined ? {} : { cipher: 'aes-256-cbc', passphrase };
    fs.writeFileSync(file, key.export({ format: 'pem', type: 'pkcs8', ...encrypted }), {
        mode: 0o600,
        flag: 'wx',
    });
}
