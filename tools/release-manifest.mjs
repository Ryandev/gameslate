#!/usr/bin/env node
/*
 * The tester release's signed manifest (docs/specs/updates.md, UPDATES-04..06), in the release
 * workflow:
 *   build --tag <vX.Y.Z>   after `yarn package:windows`: writes release/update-manifest.json for
 *                          the zip, with the tag's annotation as the release notes
 *   build --rehearsal      the same with no tag (a rehearsal run of the workflow, UPDATES-28):
 *                          package.json's version and REHEARSAL_NOTES, which the signer refuses
 *   sign <dir>             in the signing job: checks the committed release-key statement against
 *                          the built-in root key and the GAMESLATE_RELEASE_KEY secret, signs
 *                          <dir>/update-manifest.json (the build job's files, outside the
 *                          checkout), and puts the statement beside it
 * Node built-ins only: the signing job installs nothing.
 */
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readNodePin } from './package-windows-tester.mjs';
import {
    manifestText,
    parseStatement,
    PRODUCT,
    privateKeyFrom,
    publicKeyText,
    readRootKey,
    signFile,
    statementEndMs,
    verifyFile,
} from './update-signing.mjs';

export const SECRET = 'GAMESLATE_RELEASE_KEY';
export const MANIFEST = 'update-manifest.json';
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

/** The notes `build`'s arguments name: the tag's (`--tag <vX.Y.Z>`) or a rehearsal's (`--rehearsal`). */
export function manifestNotes(repoRoot, args) {
    const [flag, tag] = args;
    if (args.length === 2 && flag === '--tag' && tag) return tagNotes(repoRoot, tag);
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
        lock: JSON.parse(read(repoRoot, 'plugins.lock.json').toString('utf8')),
        nodePin: readNodePin(read(repoRoot, 'deploy/windows/node.json').toString('utf8')),
        notes,
    });
    const out = path.join(repoRoot, 'release', MANIFEST);
    fs.writeFileSync(out, text);
    return out;
}

/** Refuses a manifest that isn't this checkout's release of `tag`: its product, version, plugin
 * lock and Node must be the committed ones. The build job ran every dependency, so what it wrote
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
    const lock = JSON.parse(read(repoRoot, 'plugins.lock.json').toString('utf8'));
    const nodePin = readNodePin(read(repoRoot, 'deploy/windows/node.json').toString('utf8'));
    const expected = {
        format: 1,
        product: PRODUCT,
        version,
        plugins: lock.plugins.map(p => ({ id: p.id, version: p.version, sha256: p.sha256 })),
        node: { version: nodePin.version, sha256: nodePin.sha256 },
    };
    for (const [field, want] of Object.entries(expected))
        if (!isDeepStrictEqual(m?.[field], want))
            throw new Error(`${MANIFEST}'s ${field} isn't this checkout's: not signing it`);
}

/** Signs `<dir>/update-manifest.json` with the secret in `env`, after checking it is this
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
    const manifestFile = path.join(dir, MANIFEST);
    if (fs.statSync(manifestFile).size > MAX_MANIFEST_BYTES)
        throw new Error(`${MANIFEST} is over ${MAX_MANIFEST_BYTES} bytes`);
    const manifest = fs.readFileSync(manifestFile);
    checkManifestIsOurs(repoRoot, manifest, tag);
    fs.writeFileSync(path.join(dir, `${MANIFEST}.sig`), signFile('manifest', manifest, key));
    fs.writeFileSync(path.join(dir, STATEMENT), statement);
    fs.writeFileSync(path.join(dir, `${STATEMENT}.sig`), statementSig);
}

function main(argv) {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const [command, a, b, c] = argv;
    if (command === 'build')
        console.log(buildManifest(repoRoot, manifestNotes(repoRoot, argv.slice(1))));
    else if (command === 'sign' && argv.length === 4 && a && b === '--tag' && c) {
        signRelease(repoRoot, a, { env: process.env, nowMs: Date.now(), tag: c });
        console.log(`signed ${MANIFEST}`);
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
