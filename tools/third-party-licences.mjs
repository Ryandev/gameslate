/*
 * The licence texts of the packages a bundle includes. The daemon and web bundles inline npm
 * packages, and MIT, ISC and BSD all require their notice to travel with the copy, so each bundle
 * ships a THIRD_PARTY_LICENSES.txt built from the modules the bundler actually used.
 */
import fs from 'node:fs';
import path from 'node:path';

const NODE_MODULES = `${path.sep}node_modules${path.sep}`;
const LICENCE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

/** The package a bundled module came from, or undefined for our own code. */
export function packageOf(modulePath) {
    const file = modulePath.replace(/^\0/, '').replace(/\?.*$/, '');
    const at = file.lastIndexOf(NODE_MODULES);
    if (at < 0) return undefined;
    const rest = file.slice(at + NODE_MODULES.length).split(path.sep);
    const nameParts = rest[0]?.startsWith('@') ? rest.slice(0, 2) : rest.slice(0, 1);
    const dir = file.slice(0, at + NODE_MODULES.length) + nameParts.join(path.sep);
    return { name: nameParts.join('/'), dir };
}

/** One package's licence text: from its licence file, which must exist. */
export function licenceOf(pkg) {
    const file = fs.readdirSync(pkg.dir).find(name => LICENCE_FILE.test(name));
    if (!file) {
        throw new Error(
            `${pkg.name} (${pkg.dir}) has no LICENSE file, so its notice can't ship with the bundle`,
        );
    }
    const { version } = JSON.parse(fs.readFileSync(path.join(pkg.dir, 'package.json'), 'utf8'));
    return { name: pkg.name, version, text: fs.readFileSync(path.join(pkg.dir, file), 'utf8') };
}

/** THIRD_PARTY_LICENSES.txt for a bundle made of `modulePaths`, one entry per package by name. */
export function renderLicences(title, modulePaths) {
    const packages = new Map();
    for (const modulePath of modulePaths) {
        const pkg = packageOf(modulePath);
        if (pkg) packages.set(pkg.name, pkg);
    }
    const entries = [...packages.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(licenceOf)
        .map(
            l =>
                `${'='.repeat(72)}\n${l.name} ${l.version}\n${'='.repeat(72)}\n\n${l.text.trim()}\n`,
        );
    return `${title}\n\n${entries.join('\n')}`;
}

/* the package's own Apache-2.0, and the BSD licence of Google's libwebp, compiled into its module */
const WEBP_LICENCES = ['LICENSE', 'codec/LICENSE.codec.md'];

/** webp_enc.LICENSE: what goes beside webp_enc.wasm, from the @jsquash/webp yarn installed. */
export function webpLicence(repoRoot) {
    const dir = path.join(repoRoot, 'node_modules', '@jsquash', 'webp');
    return WEBP_LICENCES.map(
        f => `== @jsquash/webp/${f} ==\n\n${fs.readFileSync(path.join(dir, f), 'utf8').trim()}\n`,
    ).join('\n');
}
