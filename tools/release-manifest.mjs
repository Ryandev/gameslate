#!/usr/bin/env node
/*
 * The tester release's signed manifest (docs/specs/updates.md, UPDATES-04..06), in the release
 * workflow:
 *   build --tag <vX.Y.Z>   after `yarn package:windows`: writes release/update-manifest.json for
 *                          the zip and release/linux-manifest.json for the tarball (its own
 *                          entry), with the tag's annotation as the release notes, which must
 *                          be what release-notes/<X.Y.Z>.md says (RELPAGE-11)
 *   build --rehearsal      the same with no tag (a rehearsal run of the workflow, UPDATES-28):
 *                          package.json's version and REHEARSAL_NOTES, which the signer refuses
 *   sign <dir>             in the signing job: checks the committed release-key statement against
 *                          the built-in root key and the GAMESLATE_RELEASE_KEY secret, signs
 *                          <dir>/update-manifest.json and <dir>/linux-manifest.json (the build
 *                          job's files, outside the checkout), and puts the statement beside them
 * Node built-ins only: the signing job installs nothing.
 */
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNotes, plainText } from './release-notes.mjs';
import { readNodePin } from './package-windows-tester.mjs';
import {
    LINUX_PRODUCT,
    linuxManifestText,
    manifestText,
    parseStatement,
    PRODUCT,
    privateKeyFrom,
    publicKeyText,
    readRootKey,
    RELEASE_DOWNLOADS,
    signFile,
    statementEndMs,
    verifyFile,
} from './update-signing.mjs';

export const SECRET = 'GAMESLATE_RELEASE_KEY';
export const MANIFEST = 'update-manifest.json';
/** The Linux install's own entry, beside the Windows manifest (LINUXINSTALL-20). */
export const LINUX_MANIFEST = 'linux-manifest.json';
export const STATEMENT = 'release-key.json';
const KEYS_DIR = 'deploy/update-keys';
export const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
/* a release under a statement about to expire would leave laptops unable to check */
export const MIN_STATEMENT_DAYS_LEFT = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/* a rehearsal's stand-in for the tag's notes; a manifest carrying them is never signed */
export const REHEARSAL_NOTES = 'Rehearsal build: not a release.';
const USAGE =
    'usage: release-manifest.mjs build --tag <vX.Y.Z> | build --rehearsal | sign <dir> --tag <vX.Y.Z>';

const read = (root, rel) => fs.readFileSync(path.join(root, rel));

/** The annotated tag's message, as release notes; throws for a lightweight tag. */
export function tagNotes(repoRoot, tag) {
    const git = args => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
    if (git(['cat-file', '-t', `refs/tags/${tag}`]).trim() !== 'tag')
        throw new Error(`${tag} is a lightweight tag: tag with git tag -a, saying what changed`);
    /* subject and body only: a signed tag's signature block isn't notes */
    return git([
        'for-each-ref',
        '--format=%(contents:subject)%0a%0a%(contents:body)',
        `refs/tags/${tag}`,
    ]);
}

const notesFile = tag => `release-notes/${tag.slice(1)}.md`;

/* the checked-out notes as plain text, which is all a tag or a manifest may say */
function notesText(repoRoot, tag) {
    const file = notesFile(tag);
    if (!fs.existsSync(path.join(repoRoot, file)))
        throw new Error(`${tag} has no ${file}: the notes go in before the tag`);
    return plainText(parseNotes(read(repoRoot, file).toString('utf8'))).trim();
}

/* the page's source says what the tag says: `release-page.mjs tag-message` makes the one from the other */
function checkTagSaysTheNotes(repoRoot, tag, message) {
    if (message.trim() !== notesText(repoRoot, tag))
        throw new Error(
            `${tag}'s message isn't what ${notesFile(tag)} says: tag with the text ` +
                `node tools/release-page.mjs tag-message ${tag.slice(1)} prints`,
        );
}

/** The notes `build`'s arguments name: the tag's (`--tag <vX.Y.Z>`) or a rehearsal's (`--rehearsal`). */
export function manifestNotes(repoRoot, args) {
    const [flag, tag] = args;
    if (args.length === 2 && flag === '--tag' && tag) {
        const notes = tagNotes(repoRoot, tag);
        checkTagSaysTheNotes(repoRoot, tag, notes);
        return notes;
    }
    if (args.length === 1 && flag === '--rehearsal') return REHEARSAL_NOTES;
    throw new Error(USAGE);
}

/** Writes release/update-manifest.json for the built zip; returns its path. */
export function buildManifest(repoRoot, notes) {
    const { version } = JSON.parse(read(repoRoot, 'package.json').toString('utf8'));
    const zipName = `GameSlate-${version}-windows.zip`;
    const text = manifestText({
        version,
        zipName,
        zip: read(repoRoot, `release/${zipName}`),
        nodePin: readNodePin(read(repoRoot, 'deploy/windows/node.json').toString('utf8')),
        notes,
    });
    const out = path.join(repoRoot, 'release', MANIFEST);
    fs.writeFileSync(out, text);
    return out;
}

/** Writes release/linux-manifest.json for the built tarball, with the serial of the committed
 * release-key statement; returns its path. */
export function buildLinuxManifest(repoRoot, notes) {
    const { version } = JSON.parse(read(repoRoot, 'package.json').toString('utf8'));
    const tarName = `gameslate-${version}.tar.gz`;
    const { serial } = parseStatement(read(repoRoot, `${KEYS_DIR}/${STATEMENT}`).toString('utf8'));
    const text = linuxManifestText({
        version,
        tarName,
        tar: read(repoRoot, `release/${tarName}`),
        serial,
        notes,
    });
    const out = path.join(repoRoot, 'release', LINUX_MANIFEST);
    fs.writeFileSync(out, text);
    return out;
}

/** Writes both manifests, the Windows zip's and the Linux tarball's; returns their paths. */
export function buildBoth(repoRoot, notes) {
    return [buildManifest(repoRoot, notes), buildLinuxManifest(repoRoot, notes)];
}

/** Refuses a Linux entry that isn't this checkout's release of `tag`: its product, version,
 * tarball name and address, and the committed statement's serial (the tarball's bytes are the
 * entry's own word, which the vouch job compares with the tarball). */
export function checkLinuxManifestIsOurs(repoRoot, manifestBytes, tag) {
    let m;
    try {
        m = JSON.parse(manifestBytes.toString('utf8'));
    } catch {
        throw new Error(`${LINUX_MANIFEST} isn't JSON`);
    }
    const { version } = JSON.parse(read(repoRoot, 'package.json').toString('utf8'));
    if (tag !== `v${version}`) throw new Error(`the tag ${tag} isn't package.json's v${version}`);
    if (typeof m?.notes === 'string' && m.notes.trim() === REHEARSAL_NOTES)
        throw new Error(`${LINUX_MANIFEST} is a rehearsal's (its notes): not signing it`);
    const { serial } = parseStatement(read(repoRoot, `${KEYS_DIR}/${STATEMENT}`).toString('utf8'));
    const expected = {
        format: 1,
        product: LINUX_PRODUCT,
        version,
        serial,
    };
    for (const [field, want] of Object.entries(expected))
        if (!isDeepStrictEqual(m?.[field], want))
            throw new Error(`${LINUX_MANIFEST}'s ${field} isn't this checkout's: not signing it`);
    if (!isOurTarball(m?.tarball, version, tag))
        throw new Error(`${LINUX_MANIFEST}'s tarball isn't this release's: not signing it`);
}

/* the tarball's own name and address for this release, and a size and sha256 in the right shape */
function isOurTarball(tarball, version, tag) {
    const name = `gameslate-${version}.tar.gz`;
    return (
        tarball?.name === name &&
        tarball?.url === `${RELEASE_DOWNLOADS}/${tag}/${name}` &&
        Number.isSafeInteger(tarball?.size) &&
        /^[0-9a-f]{64}$/.test(tarball?.sha256 ?? '')
    );
}

/** Refuses a manifest that isn't this checkout's release of `tag`: its product, version and Node
 * must be the committed ones, and it names no plugin (PLUGINS-71). The build job ran every dependency, so what it wrote
 * is checked against the tree before the key vouches for it (UPDATES-04). */
export function checkManifestIsOurs(repoRoot, manifestBytes, tag) {
    let m;
    try {
        m = JSON.parse(manifestBytes.toString('utf8'));
    } catch {
        throw new Error(`${MANIFEST} isn't JSON`);
    }
    const { version } = JSON.parse(read(repoRoot, 'package.json').toString('utf8'));
    if (tag !== `v${version}`) throw new Error(`the tag ${tag} isn't package.json's v${version}`);
    if (typeof m?.notes === 'string' && m.notes.trim() === REHEARSAL_NOTES)
        throw new Error(`${MANIFEST} is a rehearsal's (its notes): not signing it`);
    const nodePin = readNodePin(read(repoRoot, 'deploy/windows/node.json').toString('utf8'));
    const expected = {
        format: 1,
        product: PRODUCT,
        version,
        /* a manifest names no plugin (PLUGINS-71): one that does is another's */
        plugins: undefined,
        node: { version: nodePin.version, sha256: nodePin.sha256 },
    };
    for (const [field, want] of Object.entries(expected))
        if (!isDeepStrictEqual(m?.[field], want))
            throw new Error(`${MANIFEST}'s ${field} isn't this checkout's: not signing it`);
}

/* the build job ran every dependency: the notes Settings will show are held to the repo's own */
function checkNotesAreOurs(repoRoot, name, manifestBytes, tag) {
    const { notes } = JSON.parse(manifestBytes.toString('utf8'));
    if (notes !== notesText(repoRoot, tag))
        throw new Error(`${name}'s notes aren't what ${notesFile(tag)} says: not signing it`);
}

function readCapped(file) {
    if (fs.statSync(file).size > MAX_MANIFEST_BYTES)
        throw new Error(`${path.basename(file)} is over ${MAX_MANIFEST_BYTES} bytes`);
    return fs.readFileSync(file);
}

/** Signs `<dir>/update-manifest.json` and `<dir>/linux-manifest.json` with the secret in `env`, after checking it is this
 * checkout's release of `tag` and the secret is the key the root-signed statement names; copies
 * the statement into `dir`. Never quotes the secret (UPDATES-04). */
export function signRelease(repoRoot, dir, { env, nowMs, tag }) {
    const secret = env[SECRET];
    if (typeof secret !== 'string' || secret.trim() === '')
        throw new Error(`${SECRET} is not set: run the job in the release environment`);
    const key = privateKeyFrom(secret);
    const root = readRootKey(read(repoRoot, `${KEYS_DIR}/root.json`).toString('utf8'));
    if (root === null)
        throw new Error(`${KEYS_DIR}/root.json names no root key: make one (docs/signing.md)`);
    const statement = read(repoRoot, `${KEYS_DIR}/${STATEMENT}`);
    const statementSig = read(repoRoot, `${KEYS_DIR}/${STATEMENT}.sig`).toString('utf8');
    try {
        verifyFile('statement', statement, statementSig, root);
    } catch (e) {
        throw new Error(`${KEYS_DIR}/${STATEMENT} isn't signed by the root key: ${e.message}`);
    }
    const { releaseKey, notAfter } = parseStatement(statement.toString('utf8'));
    if (releaseKey === null) throw new Error(`${KEYS_DIR}/${STATEMENT} names no release key`);
    if (releaseKey !== publicKeyText(key))
        throw new Error(`${SECRET} isn't the release key ${KEYS_DIR}/${STATEMENT} names`);
    if (statementEndMs(notAfter) - nowMs < MIN_STATEMENT_DAYS_LEFT * DAY_MS)
        throw new Error(
            `${KEYS_DIR}/${STATEMENT} ends ${notAfter}: sign a new one first (docs/signing.md)`,
        );
    const manifest = readCapped(path.join(dir, MANIFEST));
    checkManifestIsOurs(repoRoot, manifest, tag);
    checkNotesAreOurs(repoRoot, MANIFEST, manifest, tag);
    const linux = readCapped(path.join(dir, LINUX_MANIFEST));
    checkLinuxManifestIsOurs(repoRoot, linux, tag);
    checkNotesAreOurs(repoRoot, LINUX_MANIFEST, linux, tag);
    fs.writeFileSync(path.join(dir, `${MANIFEST}.sig`), signFile('manifest', manifest, key));
    fs.writeFileSync(
        path.join(dir, `${LINUX_MANIFEST}.sig`),
        signFile('linuxManifest', linux, key),
    );
    fs.writeFileSync(path.join(dir, STATEMENT), statement);
    fs.writeFileSync(path.join(dir, `${STATEMENT}.sig`), statementSig);
}

function main(argv) {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const [command, a, b, c] = argv;
    if (command === 'build') {
        for (const file of buildBoth(repoRoot, manifestNotes(repoRoot, argv.slice(1))))
            console.log(file);
    } else if (command === 'sign' && argv.length === 4 && a && b === '--tag' && c) {
        signRelease(repoRoot, a, { env: process.env, nowMs: Date.now(), tag: c });
        console.log(`signed ${MANIFEST} and ${LINUX_MANIFEST}`);
    } else throw new Error(USAGE);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        /* our own messages: none quotes the secret */
        console.error(`release-manifest: ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    }
}
