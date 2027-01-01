/*
 * Checks a downloaded Linux release before anything of it is installed (docs/specs/linux-install.md,
 * LINUXINSTALL-04..07). install.sh runs it with the pinned Node, from the release's tag.
 *
 * It checks the signature chain the updater checks (docs/specs/updates.md, UPDATES-11): the
 * release-key statement against the root key, the update manifest against the release key the
 * statement names, and the tarball's own signed entry. Then every file of the unpacked tarball that
 * the manifest vouches for must match it, and those it can't vouch for that the tag has (the
 * installer, the unit, the command) must equal the copies fetched from there. Any other plain file is
 * vouched for by the signed entry alone, which covers the whole tarball (LINUXINSTALL-58).
 *
 * Node built-ins only, because install.sh fetches it alone. The signature format is a copy of
 * tools/update-signing.mjs (the bundle can't import a tool, nor can this): tests/linux-install-verify.test.ts
 * signs with that file and verifies here, so the copies fail together when they drift.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SIGNED_KINDS = {
    statement: 'mabel-release-key-v1',
    manifest: 'mabel-update-manifest-v1',
    linuxManifest: 'mabel-linux-manifest-v1',
};
export const PRODUCT = 'mabel-windows-tester';
export const LINUX_PRODUCT = 'mabel-linux';
const RELEASE_DOWNLOADS = 'https://github.com/mabelguide/mabelguide/releases/download';
export const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
/* the updater's own limits (UPDATES-10): the statement and each signature, and the Linux entry */
const MAX_SMALL_BYTES = 4 * 1024;
const MAX_ENTRY_BYTES = 64 * 1024;
const MAX_BYTES = {
    statement: MAX_SMALL_BYTES,
    manifest: MAX_MANIFEST_BYTES,
    linuxManifest: MAX_ENTRY_BYTES,
};
const KEY_TEXT = /^[A-Za-z0-9+/]{43}=$/;
const DAY_END = 'T23:59:59.999Z';
const VERSION = /^\d+\.\d+\.\d+$/;

/** What the tarball holds that the manifest vouches for, by its path inside the tarball's folder.
 * The Windows zip's `app/` holds the same bytes (one build makes both), so its entries vouch for
 * these. Everything under `web/` too (a release holds no plugin, PLUGINS-69). */
export const SIGNED_FILES = [
    'mabel.mjs',
    'quickjs.wasm',
    'webp_enc.wasm',
    'webp_enc.LICENSE',
    'THIRD_PARTY_LICENSES.txt',
];
export const SIGNED_FOLDERS = ['web'];
/** What the manifest can't vouch for, and the tag's own copy it must equal: what the installer
 * runs or installs (the installer, the command, the unit and the entry in Steam; print-address.mjs shows the QR). */
export const TAG_COPIES = {
    'install-release.sh': 'install-release.sh',
    'print-address.mjs': 'print-address.mjs',
    'node-pin': 'node-pin',
    'mabel.service': 'mabel.service',
    'bin/mabel': 'mabel',
    'gs-steam-entry': 'gs-steam-entry',
    'gs-steam-entry.mjs': 'gs-steam-entry.mjs',
    LICENSE: 'LICENSE',
    'THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
};
/** Files the installer never reads or runs: the README and the plugin
 * exception, which it doesn't copy (web/ holds one: packages/web/vite.config.ts). (The two licence
 * files are copied, so they are tag copies.) */
/** What the tarball's signed entry alone vouches for, in this release as in a later one: the install line
 * before it fetches no copy of them (LINUXINSTALL-58). */
const BY_THE_ENTRY = ['mabel-update.service', 'mabel-update.path'];
const INERT = [/^README\.md$/, /^PLUGIN-EXCEPTION\.md$/];
/** A console launcher, which the installer puts in the home folder's bin (LINUXINSTALL-42): the
 * tag's copy of it is `deploy/<its name>`. None is required, but one whose copy the install line
 * fetched must equal it. A launcher newer than that line has the signed entry's word. */
const LAUNCHER = /^bin\/([a-z0-9]+-mabel)$/;

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const refuse = message => {
    throw new Error(message);
};

function publicKeyFrom(text) {
    if (
        typeof text !== 'string' ||
        !KEY_TEXT.test(text) ||
        Buffer.from(text, 'base64').length !== 32
    )
        refuse('a public key is 32 bytes in base64');
    return crypto.createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(text, 'base64').toString('base64url') },
        format: 'jwk',
    });
}

const keyId = text => sha256(Buffer.from(text, 'base64')).slice(0, 16);

function verifyFile(kind, bytes, signatureText, publicText) {
    const sig = JSON.parse(signatureText);
    if (sig === null || typeof sig !== 'object' || typeof sig.signature !== 'string')
        refuse('the signature file is malformed');
    /* nothing of an unverified file is printed: a key id is 16 hex digits or the file is malformed */
    if (typeof sig.keyId !== 'string' || !/^[0-9a-f]{16}$/.test(sig.keyId))
        refuse('the signature file is malformed');
    if (sig.keyId !== keyId(publicText)) refuse(`signed by another key (${sig.keyId})`);
    const signed = Buffer.concat([Buffer.from(`${SIGNED_KINDS[kind]}\n`, 'utf8'), bytes]);
    if (
        !crypto.verify(
            null,
            signed,
            publicKeyFrom(publicText),
            Buffer.from(sig.signature, 'base64'),
        )
    )
        refuse('the signature does not verify');
}

function readCapped(file, maxBytes) {
    const size = fs.statSync(file).size;
    if (size > maxBytes) refuse(`${path.basename(file)} is over ${maxBytes} bytes`);
    return fs.readFileSync(file);
}

/** The key in root.json, which must be one `publicKey`. */
function rootKey(text) {
    const json = JSON.parse(text);
    if (Object.keys(json).join() !== 'publicKey') refuse('root.json holds only { "publicKey": … }');
    if (json.publicKey === null)
        refuse('this release has no root key, so nothing signed can be trusted yet');
    publicKeyFrom(json.publicKey);
    return json.publicKey;
}

/* a signed file of the release, checked as `kind` against `key`, or the reason it isn't */
function readSigned({ kind, name, releaseDir, key, who }) {
    const max = MAX_BYTES[kind];
    const bytes = readCapped(path.join(releaseDir, name), max);
    const signature = readCapped(path.join(releaseDir, `${name}.sig`), MAX_SMALL_BYTES);
    try {
        verifyFile(kind, bytes, signature.toString('utf8'), key);
    } catch (e) {
        refuse(`${name} isn't signed by the ${who}: ${e.message}`);
    }
    return bytes;
}

/* The tag's own release-key.json (the trust anchor, as root.json is) is the floor: a statement
 * with a lower serial is an old one, and one with the same serial must be the same bytes. A higher
 * serial is allowed: a new statement is put on the latest release before the next tag. */
function checkAgainstTag(statement, bytes, rawDir) {
    let held;
    let heldSerial;
    try {
        held = readCapped(path.join(rawDir, 'release-key.json'), MAX_SMALL_BYTES);
        heldSerial = JSON.parse(held.toString('utf8')).serial;
        if (!Number.isSafeInteger(heldSerial) || heldSerial < 1) throw new Error('no serial');
    } catch (e) {
        refuse(`the tag's release-key.json can't be read (${e.message})`);
    }
    if (statement.serial < heldSerial)
        refuse(
            `the release's key statement (serial ${statement.serial}) is older than the tag's serial ${heldSerial}: its release key was replaced`,
        );
    if (statement.serial === heldSerial && !held.equals(bytes))
        refuse("the release's key statement has the same serial as the tag's, with other content");
}

/* the release key the root-signed statement names, while the statement holds */
function releaseKeyOf(rootText, releaseDir, rawDir, nowMs) {
    const bytes = readSigned({
        kind: 'statement',
        name: 'release-key.json',
        releaseDir,
        key: rootKey(rootText),
        who: 'root key',
    });
    const statement = JSON.parse(bytes.toString('utf8'));
    if (statement.format !== 1 || !Number.isSafeInteger(statement.serial) || statement.serial < 1)
        refuse('release-key.json is not a release-key statement');
    if (statement.releaseKey === null) refuse('the release key was revoked: no release is trusted');
    publicKeyFrom(statement.releaseKey);
    if (typeof statement.notAfter !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(statement.notAfter))
        refuse('release-key.json has no end date');
    const endMs = Date.parse(`${statement.notAfter}${DAY_END}`);
    /* a date no calendar has (2020-13-45) parses to NaN, which no time is ever past */
    if (Number.isNaN(endMs) || !new Date(endMs).toISOString().startsWith(statement.notAfter))
        refuse('release-key.json has no end date');
    checkAgainstTag(statement, bytes, rawDir);
    if (nowMs > endMs) refuse(`the release key's statement ended on ${statement.notAfter}`);
    return { key: statement.releaseKey, serial: statement.serial };
}

/** Throws unless the statement and the manifest verify. Returns the manifest, parsed. */
export function checkSignatures({ rootText, releaseDir, rawDir, version, nowMs }) {
    const { key: releaseKey } = releaseKeyOf(rootText, releaseDir, rawDir, nowMs);
    const bytes = readSigned({
        kind: 'manifest',
        name: 'update-manifest.json',
        releaseDir,
        key: releaseKey,
        who: 'release key',
    });
    const manifest = JSON.parse(bytes.toString('utf8'));
    if (manifest.format !== 1 || manifest.product !== PRODUCT || !Array.isArray(manifest.files))
        refuse('update-manifest.json is not a Mabel release manifest');
    if (typeof manifest.version !== 'string' || !VERSION.test(manifest.version))
        refuse('update-manifest.json has no version');
    if (manifest.version !== version)
        refuse(`the signed manifest is for ${manifest.version}, not ${version}`);
    return manifest;
}

/** Throws unless the Linux entry (`linux-manifest.json`, signed by the release key under its own
 * kind) is this release's and names the tarball that was downloaded: its name, address, size and
 * sha256 (LINUXINSTALL-20). The serial may not be above the statement's: an entry for a newer key
 * statement than the one presented is refused. */
export function checkLinuxManifest({ rootText, releaseDir, rawDir, version, nowMs }) {
    const { key, serial } = releaseKeyOf(rootText, releaseDir, rawDir, nowMs);
    const bytes = readSigned({
        kind: 'linuxManifest',
        name: 'linux-manifest.json',
        releaseDir,
        key,
        who: 'release key',
    });
    const entry = JSON.parse(bytes.toString('utf8'));
    if (
        entry === null ||
        typeof entry !== 'object' ||
        entry.format !== 1 ||
        entry.product !== LINUX_PRODUCT
    )
        refuse('linux-manifest.json is not a Mabel Linux entry');
    if (entry.version !== version)
        refuse(`the signed Linux entry is for ${entry.version}, not ${version}`);
    if (!Number.isSafeInteger(entry.serial) || entry.serial < 1 || entry.serial > serial)
        refuse(
            `the signed Linux entry's serial ${entry.serial} isn't one the key statement (${serial}) covers`,
        );
    const name = `mabel-${version}.tar.gz`;
    const tarball = entry.tarball ?? {};
    if (tarball.name !== name) refuse(`the signed Linux entry names ${tarball.name}, not ${name}`);
    if (tarball.url !== `${RELEASE_DOWNLOADS}/v${version}/${name}`)
        refuse(`the signed Linux entry's address isn't this release's ${name}`);
    const file = path.join(releaseDir, name);
    if (fs.statSync(file).size !== tarball.size)
        refuse(`${name} isn't the size the signed Linux entry says`);
    if (sha256(fs.readFileSync(file)) !== tarball.sha256)
        refuse(`${name} isn't what the signed Linux entry says (its sha256 differs)`);
    return entry;
}

/* every regular file under `dir`, as slash paths relative to it; throws on anything else */
function filesUnder(dir, prefix = '') {
    const found = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = `${prefix}${entry.name}`;
        if (entry.isDirectory()) found.push(...filesUnder(path.join(dir, entry.name), `${rel}/`));
        else if (entry.isFile()) found.push(rel);
        else refuse(`${rel} is a link or a special file`);
    }
    return found;
}

/** How a file in the tarball is vouched for: by the signed manifest, by the tag's own copy, as a
 * file the installer never reads, or null for one this copy doesn't know, in a release newer than it:
 * the tarball's signed entry vouches for that one (LINUXINSTALL-58). */
export function classify(rel) {
    if (SIGNED_FILES.includes(rel) || SIGNED_FOLDERS.some(f => rel.startsWith(`${f}/`)))
        return 'signed';
    if (rel in TAG_COPIES || LAUNCHER.test(rel)) return 'tag';
    if (BY_THE_ENTRY.includes(rel)) return 'entry';
    return INERT.some(re => re.test(rel)) ? 'inert' : null;
}

function checkTagCopy(rel, tree, rawDir) {
    const copyPath = path.join(rawDir, TAG_COPIES[rel] ?? LAUNCHER.exec(rel)?.[1] ?? rel);
    /* only a launcher can be newer than the install line that fetched the copies */
    if (!fs.existsSync(copyPath)) {
        if (rel in TAG_COPIES) refuse(`the release's tag has no copy of ${rel}`);
        return;
    }
    if (!fs.readFileSync(copyPath).equals(fs.readFileSync(path.join(tree, rel))))
        refuse(`${rel} isn't the copy in the release's tag`);
}

/** Throws unless the unpacked tarball is what the manifest and the tag's copies say. `tree` is
 * the folder inside the tarball. */
export function checkTree({ tree, manifest, rawDir }) {
    const signed = new Map(
        manifest.files
            .map(f => [f.path, f])
            .filter(([p]) => typeof p === 'string' && p.startsWith('app/')),
    );
    const present = filesUnder(tree);
    for (const rel of present) {
        const how = classify(rel);
        if (how === 'signed') {
            const want = signed.get(`app/${rel}`);
            if (want === undefined) refuse(`${rel} isn't in the signed manifest`);
            const bytes = fs.readFileSync(path.join(tree, rel));
            if (bytes.length !== want.size || sha256(bytes) !== want.sha256)
                refuse(`${rel} isn't what the signed manifest says`);
        } else if (how === 'tag') checkTagCopy(rel, tree, rawDir);
    }
    const have = new Set(present);
    const lacking = [...signed.keys()]
        .map(p => p.slice('app/'.length))
        .filter(rel => classify(rel) === 'signed' && !have.has(rel));
    for (const rel of Object.keys(TAG_COPIES)) if (!have.has(rel)) lacking.push(rel);
    if (lacking.length > 0) refuse(`the release is missing ${lacking.slice(0, 5).join(', ')}`);
    return present.length;
}

/** The checks that need nothing unpacked: the key chain, the Windows manifest's signature and the
 * Linux entry's, and the tarball's size and sha256 against the entry. install.sh runs this before it
 * opens the tarball with anything (LINUXINSTALL-20). */
export function verifySigned({ rootText, releaseDir, rawDir, tag, nowMs }) {
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) refuse(`${tag} isn't a release tag`);
    const version = tag.slice(1);
    checkSignatures({ rootText, releaseDir, rawDir, version, nowMs });
    checkLinuxManifest({ rootText, releaseDir, rawDir, version, nowMs });
    return { version };
}

/** The whole check; returns what it checked. `stage` holds exactly `mabel-<version>/`. */
export function verifyRelease({ rootText, releaseDir, stage, rawDir, tag, nowMs }) {
    const version = tag.replace(/^v/, '');
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) refuse(`${tag} isn't a release tag`);
    const manifest = checkSignatures({ rootText, releaseDir, rawDir, version, nowMs });
    checkLinuxManifest({ rootText, releaseDir, rawDir, version, nowMs });
    const folder = `mabel-${version}`;
    const entries = fs.readdirSync(stage);
    if (entries.length !== 1 || entries[0] !== folder)
        refuse(`the tarball holds ${entries.join(', ') || 'nothing'}, not just ${folder}/`);
    const files = checkTree({ tree: path.join(stage, folder), manifest, rawDir });
    return { version, files };
}

function main(argv) {
    const args = new Map();
    for (let i = 0; i < argv.length; i += 2) args.set(argv[i], argv[i + 1]);
    const need = flag =>
        args.get(flag) ??
        refuse(
            `usage: verify-release.mjs --root <root.json> --release <dir> --stage <dir> --raw <dir> --tag <vX.Y.Z> (no ${flag})`,
        );
    if (!args.has('--stage')) {
        const signed = verifySigned({
            rootText: fs.readFileSync(need('--root'), 'utf8'),
            releaseDir: need('--release'),
            rawDir: need('--raw'),
            tag: need('--tag'),
            nowMs: Date.now(),
        });
        process.stdout.write(`signed entry and tarball checked for Mabel ${signed.version}\n`);
        return;
    }
    const done = verifyRelease({
        rootText: fs.readFileSync(need('--root'), 'utf8'),
        releaseDir: need('--release'),
        stage: need('--stage'),
        rawDir: need('--raw'),
        tag: need('--tag'),
        nowMs: Date.now(),
    });
    process.stdout.write(`signature and ${done.files} files checked for Mabel ${done.version}\n`);
}

/* real paths: a temporary folder under a link (macOS's /var) would otherwise make this a silent no-op */
if (fs.realpathSync(process.argv[1] ?? '') === fs.realpathSync(fileURLToPath(import.meta.url))) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        console.error(`verify-release: ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    }
}
