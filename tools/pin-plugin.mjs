/*
 * Pins a plugin release in plugins.lock.json: downloads the release's zip and its .sha256 with
 * `gh`, checks they agree, and writes the pin, plus the copy of the release's manifest that
 * `tests/plugin-manifests.test.ts` holds the pinned releases to, the index of known plugins
 * (the README names no version, so a pin touches no README.md). Refuses an empty or malformed hash, a release with
 * no zip or more than one, a .sha256 that disagrees, and a zip without the plugin's licence. Why: on 2026-12-12 a hand-run check
 * matched two zips in a folder, compared two empty strings, "passed", and wrote an empty sha256.
 *
 * Several pins go in one call as `<id>@<version>` words, so a shell loop over "id version"
 * pairs isn't needed: on 2026-12-16 such a loop under zsh passed a pair as one word.
 *
 *   node tools/pin-plugin.mjs <id> <version>          e.g. node tools/pin-plugin.mjs n64 0.158.1
 *   node tools/pin-plugin.mjs <id>@<version>...       e.g. node tools/pin-plugin.mjs n64@0.158.1 ps1@0.4.2
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeIndex } from './known-plugins-index.mjs';
import { pluginNameOf } from './plugin-repo-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(ROOT, 'plugins.lock.json');
const MANIFEST_COPIES = path.join(ROOT, 'tests', 'fixtures', 'plugin-manifests');
const SHA256_HEX = /^[0-9a-f]{64}$/;
const PLUGIN_ID = /^[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const USAGE = 'usage: node tools/pin-plugin.mjs <id> <version> | <id>@<version>...';

/**
 * The lock's entry for `id`; throws listing the known ids, and naming the id when `id` is a
 * repo's name without its prefix (`plugin-repo-names.mjs`). Why: on 2026-12-16 `perfectdark=…` was refused with no hint
 * that the id is `perfect-dark` (repo mabelguide-perfectdark).
 */
export function lockEntry(lock, id) {
    const entry = lock.plugins.find(p => p.id === id);
    if (entry) return entry;
    const byRepo = lock.plugins.find(p => pluginNameOf(p.repo.split('/')[1] ?? '') === id);
    const hint = byRepo ? `; did you mean "${byRepo.id}" (repo ${byRepo.repo.split('/')[1]})?` : '';
    const known = lock.plugins.map(p => p.id).join(', ');
    throw new Error(`plugins.lock.json has no plugin "${id}"${hint} (known ids: ${known})`);
}

/** The pins named on the command line, each checked; throws naming a malformed one. */
export function parsePins(argv) {
    if (!argv.length) throw new Error(USAGE);
    const words =
        argv.length === 2 && !argv.some(a => a.includes('@')) ? [`${argv[0]}@${argv[1]}`] : argv;
    const pins = words.map(word => {
        const [id = '', version = '', ...rest] = word.split('@');
        if (!PLUGIN_ID.test(id) || !VERSION.test(version) || rest.length)
            throw new Error(`"${word}" is not <id>@<version> (e.g. n64@0.158.1). ${USAGE}`);
        return { id, version };
    });
    const ids = pins.map(p => p.id);
    const twice = ids.find((id, i) => ids.indexOf(id) !== i);
    if (twice) throw new Error(`"${twice}" is named twice`);
    return pins;
}

/** The one zip among a release's asset names, or a thrown reason. */
export function releaseZip(assetNames, id, version) {
    const want = `${id}-${version}.zip`;
    const zips = assetNames.filter(n => n.endsWith('.zip'));
    if (!zips.includes(want)) {
        throw new Error(`release v${version} has no ${want} (zips: ${zips.join(', ') || 'none'})`);
    }
    if (!assetNames.includes(`${want}.sha256`))
        throw new Error(`release v${version} has no ${want}.sha256`);
    return want;
}

/** The hash a .sha256 file states (its first word), checked to be one. */
export function statedSha256(shaFileText) {
    const stated = shaFileText.trim().split(/\s+/)[0] ?? '';
    if (!SHA256_HEX.test(stated))
        throw new Error(`the .sha256 file holds no sha256: "${shaFileText.slice(0, 80)}"`);
    return stated;
}

/** The lock with `id` pinned to `version`, after the zip's own hash matches the stated one. */
export function pinnedLock(lock, { id, version, zipBytes, shaFileText }) {
    const computed = createHash('sha256').update(zipBytes).digest('hex');
    const stated = statedSha256(shaFileText);
    if (computed !== stated)
        throw new Error(
            `${id} ${version}: the zip hashes to ${computed}, its .sha256 says ${stated}`,
        );
    const entry = lockEntry(lock, id);
    const url = `https://github.com/${entry.repo}/releases/download/v${version}/${id}-${version}.zip`;
    return {
        ...lock,
        plugins: lock.plugins.map(p =>
            p.id === id ? { ...p, version, url, sha256: computed } : p,
        ),
    };
}

/** The text of the manifest copy for a pinned release, after it names that plugin and version. */
export function manifestCopy(manifestText, { id, version }) {
    const manifest = JSON.parse(manifestText);
    if (manifest.id !== id || manifest.version !== version)
        throw new Error(
            `the zip's manifest says ${manifest.id} ${manifest.version}, not ${id} ${version}`,
        );
    return `${JSON.stringify(manifest, null, 4)}\n`;
}

/**
 * Throws unless the release's zip holds the plugin's own licence (LICENCE-05). Why: on 2026-12-28
 * Blasphemous 0.3.1, four others and then Zelda 0.8.45 were released under the GPL without its
 * text, each built with an sdk from before 0.52.0, which is the first to copy it.
 */
export function requireLicence(entryNames, { id, version }) {
    if (!entryNames.includes(`${id}/LICENSE`))
        throw new Error(
            `the zip of ${id} ${version} holds no ${id}/LICENSE: move the plugin to @mabelguide/sdk 0.52.0 or later and release it again`,
        );
}

function pinOne({ id, version }) {
    const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
    const entry = lockEntry(lock, id);
    const names = execFileSync(
        'gh',
        [
            'release',
            'view',
            `v${version}`,
            '--repo',
            entry.repo,
            '--json',
            'assets',
            '-q',
            '.assets[].name',
        ],
        {
            encoding: 'utf8',
        },
    )
        .split('\n')
        .filter(Boolean);
    const zip = releaseZip(names, id, version);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-plugin-'));
    try {
        for (const pattern of [zip, `${zip}.sha256`]) {
            execFileSync(
                'gh',
                [
                    'release',
                    'download',
                    `v${version}`,
                    '--repo',
                    entry.repo,
                    '--pattern',
                    pattern,
                    '--dir',
                    dir,
                ],
                {
                    stdio: 'ignore',
                },
            );
        }
        const next = pinnedLock(lock, {
            id,
            version,
            zipBytes: fs.readFileSync(path.join(dir, zip)),
            shaFileText: fs.readFileSync(path.join(dir, `${zip}.sha256`), 'utf8'),
        });
        const entries = execFileSync('unzip', ['-Z1', path.join(dir, zip)], { encoding: 'utf8' });
        requireLicence(entries.split('\n'), { id, version });
        const copy = manifestCopy(
            execFileSync('unzip', ['-p', path.join(dir, zip), `${id}/manifest.json`], {
                encoding: 'utf8',
            }),
            { id, version },
        );
        fs.writeFileSync(LOCK, `${JSON.stringify(next, null, 2)}\n`);
        fs.writeFileSync(path.join(MANIFEST_COPIES, `${id}.json`), copy);
        writeIndex();
        const pinned = next.plugins.find(p => p.id === id);
        console.log(`pinned ${id} ${version} ${pinned?.sha256}`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function main(argv) {
    /* every pin is parsed before any is written, so a typo in the last stops them all */
    for (const pin of parsePins(argv)) pinOne(pin);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
