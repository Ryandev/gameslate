#!/usr/bin/env node
/*
 * Packs a built tree (`yarn build`) into release/gameslate-<version>.tar.gz and its .sha256: the
 * daemon, the web app, the preset plugins, the gameslate command and the console launch wrappers, the user
 * service, the Linux installer (deploy/linux), and the licences of everything bundled. The release workflow runs it after `yarn verify`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packReproducibleTarGz } from './reproducible-tar.mjs';

/** What goes in the archive: repo-relative source → path inside `gameslate-<version>/`. */
export const RELEASE_FILES = [
    ['dist/gameslate.mjs', 'gameslate.mjs'],
    ['dist/quickjs.wasm', 'quickjs.wasm'],
    ['dist/webp_enc.wasm', 'webp_enc.wasm'],
    ['dist/webp_enc.LICENSE', 'webp_enc.LICENSE'],
    ['dist/THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_LICENSES.txt'],
    ['dist/plugins', 'plugins'],
    ['packages/web/dist', 'web'],
    ['deploy/gameslate', 'bin/gameslate'],
    ['deploy/n64-gameslate', 'bin/n64-gameslate'],
    ['deploy/ps1-gameslate', 'bin/ps1-gameslate'],
    ['deploy/ngc-gameslate', 'bin/ngc-gameslate'],
    ['deploy/dreamcast-gameslate', 'bin/dreamcast-gameslate'],
    ['deploy/ps3-gameslate', 'bin/ps3-gameslate'],
    ['deploy/xbox360-gameslate', 'bin/xbox360-gameslate'],
    ['deploy/gameslate.service', 'gameslate.service'],
    /* the installer install.sh runs after checking the release, and the QR it ends with
     * (docs/specs/linux-install.md): deploy/linux/verify-release.mjs checks both against the tag */
    ['deploy/linux/install-release.sh', 'install-release.sh'],
    ['deploy/linux/print-address.mjs', 'print-address.mjs'],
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
    const name = `gameslate-${version}`;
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
