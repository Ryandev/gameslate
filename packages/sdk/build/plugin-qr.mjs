import fs from 'node:fs';
import path from 'node:path';
import { qrMatrix, qrSvg } from './qr-code.mjs';

/*
 * The plugin's QR code (PLUGINS-105): its content is exactly the repository's address, read from
 * the `repository` field of the plugin's own package.json. Mabel turns that address into the
 * manifest's link (PLUGINS-104); a phone's camera opens the plugin's page, whose README says how
 * to add it. Nothing is fetched.
 */

/* GitHub's own limits: an owner is 1 to 39 letters, digits and single dashes; a repository 1 to 100 of [A-Za-z0-9._-] */
const ADDRESS =
    /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/[A-Za-z0-9._-]{1,100}$/;

export const REPOSITORY_REFUSED =
    'package.json "repository" must be exactly https://github.com/<owner>/<repo>, with no .git, slash, query or fragment';
export const QR_LABEL = 'Scan to add this plugin in Mabel';

/**
 * The repository's address from a parsed package.json, or a thrown fixed sentence for any other form.
 * @param {unknown} pkg
 * @returns {string}
 */
export function repositoryAddress(pkg) {
    const field = pkg && typeof pkg === 'object' ? pkg.repository : undefined;
    const address = typeof field === 'string' ? field : field?.url;
    if (typeof address !== 'string' || !ADDRESS.test(address)) throw new Error(REPOSITORY_REFUSED);
    const repo = address.slice(address.lastIndexOf('/') + 1);
    if (repo === '.' || repo === '..' || repo.endsWith('.git')) throw new Error(REPOSITORY_REFUSED);
    return address;
}

/**
 * The SVG of the code for the plugin in `dir` (its package.json's repository address).
 * @param {string} dir
 * @returns {string}
 */
export function pluginQrSvg(dir) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return qrSvg(qrMatrix(repositoryAddress(pkg)), QR_LABEL);
}

/**
 * Draws the code into `out` (default `docs/qr.svg` in the plugin), or with `check` only says
 * whether the file there is the code the address now gives.
 * @param {{ dir: string, out?: string, check?: boolean }} options
 * @returns {{ file: string, state: 'written' | 'current' | 'stale' }}
 */
export function writePluginQr({ dir, out, check = false }) {
    const file = path.resolve(out ?? path.join(dir, 'docs/qr.svg'));
    const svg = pluginQrSvg(dir);
    const held = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    if (held === svg) return { file, state: 'current' };
    if (check) return { file, state: 'stale' };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, svg);
    return { file, state: 'written' };
}
