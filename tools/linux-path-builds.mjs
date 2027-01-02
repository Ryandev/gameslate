/*
 * The Mabels of the Linux path run (docs/specs/linux-install.md, LINUXINSTALL-76): today's code as
 * versions no release will ever have, packed as the release workflow packs them and signed with keys
 * made in this process. The private keys are never written, and nothing built is uploaded.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stageRelease } from './package-release.mjs';
import { readNodePin, zipEntries } from './package-windows-tester.mjs';
import { packReproducibleTarGz } from './reproducible-tar.mjs';
import { linuxManifestText, manifestText, signFile } from './update-signing.mjs';
import { stampCheckout, TEST_NOTES } from './windows-path-throwaway.mjs';

const STATEMENT_SERIAL = 1;
/** Past the 30 s one round of the installer's wait may take, and well inside its 180 s. */
export const SLOW_SECONDS = 100;
const DAEMON = "__pathMain && process.argv[2] === 'daemon'";

/** What a version's daemon does before anything of Mabel's: nothing, or what the run needs to see. */
export const BEHAVIOURS = {
    plain: '',
    crashes: `if (${DAEMON}) process.exit(1);\n`,
    /* counted a second at a time, as Mabel's own start is work and not one wait: a PC that stands still takes one
     * tick off it, and the rest is still to come when it goes on */
    slow: `if (${DAEMON}) for (let second = 0; second < ${SLOW_SECONDS}; second += 1) await new Promise(done => setTimeout(done, 1000));\n`,
    silent: `if (${DAEMON}) await new Promise(() => setInterval(() => {}, 60_000));\n`,
};

/**
 * The bundle with its first words: the certificate this run's github.com has is trusted beside the
 * usual ones. It is in the build because mabel-update.service, which runs here as released, rightly
 * lets no variable add one.
 */
export function withFirstWords(bundle, authority, behaviour) {
    const firstLine = bundle.indexOf('\n') + 1;
    if (!bundle.startsWith('#!')) throw new Error('the bundle has no first line to keep');
    const words = [
        "import { isMainThread as __pathMain } from 'node:worker_threads';",
        "import { getCACertificates as __pathHas, setDefaultCACertificates as __pathTrusts } from 'node:tls';",
        `__pathTrusts([...__pathHas('default'), ${JSON.stringify(authority)}]);`,
        BEHAVIOURS[behaviour],
    ].join('\n');
    return bundle.slice(0, firstLine) + words + bundle.slice(firstLine);
}

/** Signs one version's tarball into the folder the run's github.com serves, with the notes where a
 * release has them: in the Windows manifest of the same version (LINUXINSTALL-74). */
export function publishLinux(checkout, keys, { version, tar, releases }) {
    const manifest = Buffer.from(
        linuxManifestText({
            version,
            tarName: `mabel-${version}.tar.gz`,
            tar,
            serial: STATEMENT_SERIAL,
            notes: TEST_NOTES,
        }),
    );
    const windows = Buffer.from(
        manifestText({
            version,
            zipName: `Mabel-${version}-windows.zip`,
            zip: zipEntries([{ name: `Mabel-${version}/none`, data: Buffer.from('a Linux run') }]),
            nodePin: readNodePin(
                fs.readFileSync(path.join(checkout, 'deploy/windows/node.json'), 'utf8'),
            ),
            notes: TEST_NOTES,
        }),
    );
    const folder = path.join(releases, version);
    fs.mkdirSync(folder, { recursive: true });
    const files = {
        [`mabel-${version}.tar.gz`]: tar,
        'release-key.json': keys.statement,
        'release-key.json.sig': signFile('statement', keys.statement, keys.root),
        'linux-manifest.json': manifest,
        'linux-manifest.json.sig': signFile('linuxManifest', manifest, keys.release),
        'update-manifest.json': windows,
        'update-manifest.json.sig': signFile('manifest', windows, keys.release),
    };
    for (const [name, bytes] of Object.entries(files))
        fs.writeFileSync(path.join(folder, name), bytes);
}

/** Builds and publishes each version; the web app is built already, and is the same in all. */
export function makeVersions(checkout, keys, { versions, authority, releases, work }) {
    for (const [version, behaviour] of Object.entries(versions)) {
        stampCheckout(checkout, keys, version);
        execFileSync(process.execPath, ['scripts/bundle-daemon.mjs'], {
            cwd: checkout,
            stdio: 'inherit',
        });
        const name = `mabel-${version}`;
        stageRelease(checkout, path.join(work, name));
        const bundle = path.join(work, name, 'mabel.mjs');
        const text = fs.readFileSync(bundle, 'utf8');
        fs.writeFileSync(bundle, withFirstWords(text, authority, behaviour));
        execFileSync(process.execPath, ['--check', bundle]);
        publishLinux(checkout, keys, { version, tar: packReproducibleTarGz(work, name), releases });
    }
}
