#!/usr/bin/env node
/*
 * Packs a built tree (`yarn build`) into release/mabel-<version>.tar.gz and its .sha256: the
 * daemon, the web app (no plugin, PLUGINS-69), the mabel command and the console launch wrappers, the user
 * service, the Linux installer (deploy/linux), and the licences of everything bundled. The release workflow runs it after `yarn verify`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packReproducibleTarGz } from './reproducible-tar.mjs';

/** What goes in the archive: repo-relative source → path inside `mabel-<version>/`. */
export const RELEASE_FILES = [
    ['dist/mabel.mjs', 'mabel.mjs'],
    ['dist/quickjs.wasm', 'quickjs.wasm'],
    ['dist/webp_enc.wasm', 'webp_enc.wasm'],
    ['dist/webp_enc.LICENSE', 'webp_enc.LICENSE'],
    ['dist/THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_LICENSES.txt'],
    ['packages/web/dist', 'web'],
    ['deploy/mabel', 'bin/mabel'],
    ['deploy/n64-mabel', 'bin/n64-mabel'],
    ['deploy/ps1-mabel', 'bin/ps1-mabel'],
    ['deploy/ngc-mabel', 'bin/ngc-mabel'],
    ['deploy/dreamcast-mabel', 'bin/dreamcast-mabel'],
    ['deploy/ps3-mabel', 'bin/ps3-mabel'],
    ['deploy/xbox360-mabel', 'bin/xbox360-mabel'],
    ['deploy/mabel.service', 'mabel.service'],
    /* the installer install.sh runs after checking the release, and the QR it ends with
     * (docs/specs/linux-install.md): deploy/linux/verify-release.mjs checks both against the tag */
    ['deploy/linux/install-release.sh', 'install-release.sh'],
    ['deploy/linux/print-address.mjs', 'print-address.mjs'],
    /* what installs an update Mabel asked for (LINUXINSTALL-66 to 70) */
    ['deploy/linux/mabel-update.service', 'mabel-update.service'],
    ['deploy/linux/mabel-update.path', 'mabel-update.path'],
    /* the Node it is installed with, so the tarball's signature covers it (LINUXINSTALL-59) */
    ['deploy/linux/node-pin', 'node-pin'],
    /* the entry in Steam (docs/specs/steam-entry.md) */
    ['deploy/gs-steam-entry', 'gs-steam-entry'],
    ['deploy/gs-steam-entry.mjs', 'gs-steam-entry.mjs'],
    ['LICENSE', 'LICENSE'],
    ['PLUGIN-EXCEPTION.md', 'PLUGIN-EXCEPTION.md'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
    ['README.md', 'README.md'],
];

/** Copies the release files into `stageDir`; throws naming every file the build didn't make. */
export function stageRelease(repoRoot, stageDir) {
    const missing = RELEASE_FILES.filter(([from]) => !fs.existsSync(path.join(repoRoot, from)));
    if (missing.length > 0) {
        throw new Error(
            `not built: ${missing.map(([from]) => from).join(', ')} (run yarn build first)`,
        );
    }
    for (const [from, to] of RELEASE_FILES) {
        const target = path.join(stageDir, to);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.cpSync(path.join(repoRoot, from), target, { recursive: true });
    }
}

function main() {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const { version } = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const name = `mabel-${version}`;
    const outDir = path.join(repoRoot, 'release');
    fs.rmSync(outDir, { recursive: true, force: true });
    stageRelease(repoRoot, path.join(outDir, name));
    const archive = `${name}.tar.gz`;
    /* the same bytes on any machine that runs the same Node (LINUXINSTALL-39) */
    const bytes = packReproducibleTarGz(outDir, name);
    fs.writeFileSync(path.join(outDir, archive), bytes);
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    fs.writeFileSync(path.join(outDir, `${archive}.sha256`), `${sha}  ${archive}\n`);
    console.log(`release/${archive} ${sha}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
