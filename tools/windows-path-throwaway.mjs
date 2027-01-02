/*
 * Mabels no player can get, for the Windows path run (docs/specs/windows.md, WINDOWS-30): built
 * from a checkout with a root key made in this process, as versions no release will ever have, and
 * signed in the folder a release server on this machine serves. The private keys are never written,
 * and nothing here is uploaded.
 */
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readNodePin, sha256Of } from './package-windows-tester.mjs';
import {
    manifestText,
    notAfterDate,
    publicKeyText,
    rootKeyFile,
    signFile,
    statementText,
} from './update-signing.mjs';

/** No release is numbered so: what Settings, the Apps list and a file's name show says it is a test. */
export const TEST_MAJOR = 999;
export const TEST_NOTES =
    'TEST BUILD, NOT A RELEASE. Made by a check on a machine that is thrown away.';
export const BROKEN_SAYS = 'a test build made not to start';
const STATEMENT_SERIAL = 1;
const STATEMENT_DAYS = 2;
const BUILD_MS = 900_000;

/** A root key, a release key and the statement that names it, for this process only. */
export function makeThrowawayKeys(nowMs) {
    const root = generateKeyPairSync('ed25519').privateKey;
    const release = generateKeyPairSync('ed25519').privateKey;
    const statement = Buffer.from(
        statementText(
            STATEMENT_SERIAL,
            publicKeyText(release),
            notAfterDate(nowMs, STATEMENT_DAYS),
        ),
    );
    return { root, release, statement };
}

const testVersion = version => {
    if (!new RegExp(`^${TEST_MAJOR}\\.\\d+\\.\\d+$`).test(version))
        throw new Error(`a test build is numbered ${TEST_MAJOR}.x.y, not ${version}`);
    return version;
};

/** Makes a checkout build Mabels that trust only these keys: its root key, its statement floor
 * where it has one, and its version. Nothing in Mabel's code changes. */
export function stampCheckout(checkout, keys, version) {
    const packageFile = path.join(checkout, 'package.json');
    const described = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    described.version = testVersion(version);
    fs.writeFileSync(packageFile, `${JSON.stringify(described, null, 2)}\n`);
    fs.writeFileSync(
        path.join(checkout, 'deploy/update-keys/root.json'),
        rootKeyFile(publicKeyText(keys.root)),
    );
    const floorFile = path.join(checkout, 'packages/daemon/src/updates/statement-floor.json');
    /* 2.6.0 has no floor yet */
    if (fs.existsSync(floorFile))
        fs.writeFileSync(
            floorFile,
            `${JSON.stringify({ serial: STATEMENT_SERIAL, sha256: sha256Of(keys.statement) })}\n`,
        );
}

/** The one plugin 999.0.1 lists an older version of: 0.3.6 adds no permission and no file to it, and
 * the run never allows its files, so it shows what becomes of an update that asks nothing new. */
export const OLDER_PLUGIN = {
    id: 'dreamcast',
    version: '0.3.5',
    sha256: '3c16b7c4e3ab6984fca3a00d486212dd02746a00b356bab83b17b996f3443679',
};

/** Puts it in a checkout's own plugin list, as the published release describes itself: beside the key
 * and the statement floor, the only thing in which a test build differs from a release's. */
export async function listOlderPlugin(checkout, fetchJson = publishedJson) {
    const { id, version, sha256 } = OLDER_PLUGIN;
    const file = path.join(checkout, 'packages/daemon/src/install/known-plugins.json');
    const index = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entry = index.plugins.find(plugin => plugin.id === id);
    const release = `https://github.com/${entry.repo}/releases/download/v${version}`;
    const { bundle, ...manifest } = await fetchJson(`${release}/manifest.json`);
    if (manifest.version !== version || bundle.sha256 !== sha256)
        throw new Error(`${id} ${version} is not the release this run was written for`);
    Object.assign(entry, { version, sha256, url: `${release}/${bundle.url}`, manifest });
    fs.writeFileSync(file, `${JSON.stringify(index, null, 2)}\n`);
}

async function publishedJson(url) {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    return answer.json();
}

function run(checkout, command) {
    /* `yarn` is a .cmd on Windows, which only a shell starts; every command is written here */
    const ended = spawnSync(command, {
        cwd: checkout,
        shell: true,
        stdio: 'inherit',
        timeout: BUILD_MS,
    });
    if (ended.status !== 0)
        throw new Error(`${command} ended with ${ended.status ?? ended.signal}`);
}

/** The web app and the daemon; the plugins a developer's build fetches are not in a package. */
export function buildMabel(checkout) {
    run(checkout, 'yarn build:web');
    run(checkout, 'node scripts/bundle-daemon.mjs');
}

/** The zip of what is built, as a release's. */
export const packageZip = checkout => run(checkout, 'yarn package:windows');

/** The zip, and Setup from it; where Setup is. */
export function packageSetup(checkout, version) {
    packageZip(checkout);
    run(checkout, 'node tools/package-windows-installer.mjs');
    return path.join(checkout, 'release', `Mabel-${testVersion(version)}-Setup.exe`);
}

/** A version whose first start ends at once: the built daemon is replaced, all else is as built. */
export function breakBuild(checkout, keys, version) {
    stampCheckout(checkout, keys, version);
    fs.writeFileSync(path.join(checkout, 'dist/mabel.mjs'), `throw new Error('${BROKEN_SAYS}');\n`);
    packageZip(checkout);
}

/** Signs the zip a checkout packaged, as the release workflow's signer does, into the folder the
 * release server serves for that version. */
export function publishHere(checkout, keys, { version, releases }) {
    const zipName = `Mabel-${testVersion(version)}-windows.zip`;
    const zip = fs.readFileSync(path.join(checkout, 'release', zipName));
    const manifest = Buffer.from(
        manifestText({
            version,
            zipName,
            zip,
            nodePin: readNodePin(
                fs.readFileSync(path.join(checkout, 'deploy/windows/node.json'), 'utf8'),
            ),
            notes: TEST_NOTES,
        }),
    );
    const folder = path.join(releases, version);
    fs.mkdirSync(folder, { recursive: true });
    const files = {
        [zipName]: zip,
        'release-key.json': keys.statement,
        'release-key.json.sig': signFile('statement', keys.statement, keys.root),
        'update-manifest.json': manifest,
        'update-manifest.json.sig': signFile('manifest', manifest, keys.release),
    };
    for (const [name, bytes] of Object.entries(files))
        fs.writeFileSync(path.join(folder, name), bytes);
}
