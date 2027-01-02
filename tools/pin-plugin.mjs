/*
 * Pins a plugin release in plugins.lock.json: downloads the release's zip and its .sha256 with
 * `gh`, checks they agree, and writes the pin, plus the copy of the release's manifest that
 * `tests/plugin-manifests.test.ts` holds the pinned releases to, the index of known plugins
 * (the README names no version, so a pin touches no README.md). Refuses an empty or malformed hash, a release with
 * no zip or more than one, a .sha256 that disagrees, and a zip without the plugin's licence. Why: on 2026-12-12 a hand-run check
 * matched two zips in a folder, compared two empty strings, "passed", and wrote an empty sha256.
 *
 * Several pins go in one call as `<id>@<version>` words, so a shell loop over "id version"
 * pairs isn't needed: on 2026-12-16 such a loop under zsh passed a pair as one word. They go in any
 * order, a plugin's first pin included, and one bad release stops them all (RELPLUG-11).
 *
 *   node tools/pin-plugin.mjs <id> <version>          e.g. node tools/pin-plugin.mjs n64 0.158.1
 *   node tools/pin-plugin.mjs <id>@<version>...       e.g. node tools/pin-plugin.mjs n64@0.158.1 ps1@0.4.2
 *
 * A plugin the lock doesn't hold yet is pinned with `--first <id>=<owner>/<repo>`: its entry is added
 * to the lock, in id order, and its manifest copy comes from the zip (RELPLUG-14).
 *
 *   node tools/pin-plugin.mjs --first twilight-princess=mabelguide/mabelguide-twilight-princess twilight-princess@0.1.0
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEX_FILE, indexText } from './known-plugins-index.mjs';
import { pluginNameOf } from './plugin-repo-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(ROOT, 'plugins.lock.json');
const MANIFEST_COPIES = path.join(ROOT, 'tests', 'fixtures', 'plugin-manifests');
const SHA256_HEX = /^[0-9a-f]{64}$/;
const PLUGIN_ID = /^[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const FIRST_FORM = /^([a-z0-9][a-z0-9-]*)=([\w.-]+\/[\w.-]+)$/;
const USAGE =
    'usage: node tools/pin-plugin.mjs [--first <id>=<owner>/<repo>]... <id> <version> | <id>@<version>...';

/** What a refusal adds where a plugin's first release is possible (RELPLUG-13, RELPLUG-14). */
export const FIRST_HINT = "; a plugin's first release names its repo: --first <id>=<owner>/<repo>";

/**
 * The lock's entry for `id`; throws listing the known ids, and naming the id when `id` is a
 * repo's name without its prefix (`plugin-repo-names.mjs`). Why: on 2026-12-16 `perfectdark=…` was refused with no hint
 * that the id is `perfect-dark` (repo mabelguide-perfectdark).
 */
export function lockEntry(lock, id, hintFirst = '') {
    const entry = lock.plugins.find(p => p.id === id);
    if (entry) return entry;
    const byRepo = lock.plugins.find(p => pluginNameOf(p.repo.split('/')[1] ?? '') === id);
    const hint = byRepo ? `; did you mean "${byRepo.id}" (repo ${byRepo.repo.split('/')[1]})?` : '';
    const known = lock.plugins.map(p => p.id).join(', ');
    throw new Error(
        `plugins.lock.json has no plugin "${id}"${hint} (known ids: ${known})${hintFirst}`,
    );
}

/** `[id, repo]` from a `--first` value; throws, with `usage`, when it isn't `<id>=<owner>/<repo>`. */
export function parseFirst(given, usage) {
    const found = FIRST_FORM.exec(given);
    const dotted = found?.[2]?.split('/').some(part => part === '.' || part === '..');
    if (!found || dotted) throw new Error(`"${given}" is not <id>=<owner>/<repo>. ${usage}`);
    return [found[1] ?? '', found[2] ?? ''];
}

/* the `--first <id>=<owner>/<repo>` words of `argv`, by id, and the words left over */
function splitFirsts(argv) {
    const firsts = new Map();
    const words = [];
    for (let at = 0; at < argv.length; at++) {
        if (argv[at] !== '--first') {
            words.push(argv[at]);
            continue;
        }
        const [id, repo] = parseFirst(argv[++at] ?? '', USAGE);
        if (firsts.has(id)) throw new Error(`"${id}" is named twice`);
        firsts.set(id, repo);
    }
    return { firsts, words };
}

/** The pins named on the command line, each checked; throws naming a malformed one. */
export function parsePins(argv) {
    const { firsts, words: given } = splitFirsts(argv);
    if (!given.length) throw new Error(USAGE);
    const words =
        given.length === 2 && !given.some(word => word.includes('@'))
            ? [`${given[0]}@${given[1]}`]
            : given;
    const pins = words.map(word => {
        const [id = '', version = '', ...rest] = word.split('@');
        if (!PLUGIN_ID.test(id) || !VERSION.test(version) || rest.length)
            throw new Error(`"${word}" is not <id>@<version> (e.g. n64@0.158.1). ${USAGE}`);
        const first = firsts.get(id);
        return first === undefined ? { id, version } : { id, version, first };
    });
    for (const id of firsts.keys())
        if (!pins.some(pin => pin.id === id))
            throw new Error(`--first names "${id}", which is not pinned here. ${USAGE}`);
    const ids = pins.map(p => p.id);
    const twice = ids.find((id, i) => ids.indexOf(id) !== i);
    if (twice) throw new Error(`"${twice}" is named twice`);
    return pins;
}

/**
 * The lock with an entry for each plugin pinned with `first` (its repo), in id order, its version,
 * url and hash still to be pinned; throws for one the lock already holds (RELPLUG-14).
 */
export function withFirstEntries(lock, pins) {
    let next = lock;
    for (const { id, first } of pins) {
        if (first === undefined) continue;
        if (next.plugins.some(pin => pin.id === id))
            throw new Error(`"${id}" is already in plugins.lock.json: pin it without --first`);
        const entry = { id, repo: first, version: '', url: '', sha256: '' };
        const plugins = [...next.plugins, entry].sort((x, y) => (x.id < y.id ? -1 : 1));
        next = { ...next, plugins };
    }
    return next;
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

/** Throws unless the release's zip holds the plugin's manifest, which the core keeps a copy of. */
export function requireManifest(entryNames, { id, version }) {
    if (!entryNames.includes(`${id}/manifest.json`))
        throw new Error(
            `the zip of ${id} ${version} holds no ${id}/manifest.json, and the core keeps a copy of it: release ${id} again with it in the zip`,
        );
}

/**
 * What pinning these releases writes: the lock, each one's manifest copy by id, and the index of
 * known plugins (RELPLUG-11). The index is made once, from every new copy at once, so the order of
 * the pins doesn't matter: a plugin pinned for the first time has no copy until it is pinned.
 * `copyOf(id)` is the text of the copy a plugin has today, or undefined.
 */
export function pinnedFiles(lock, releases, copyOf) {
    let next = lock;
    const copies = {};
    for (const release of releases) {
        next = pinnedLock(next, release);
        requireLicence(release.entryNames, release);
        requireManifest(release.entryNames, release);
        copies[release.id] = manifestCopy(release.manifestText, release);
    }
    const index = indexText(next, id => {
        const text = copies[id] ?? copyOf(id);
        if (text === undefined)
            throw new Error(`"${id}" was never pinned, so it has no manifest copy: name it too`);
        return JSON.parse(text);
    });
    return { lock: next, copies, index };
}

/* The release's zip and .sha256 as GitHub has them, and what the zip holds. */
function downloadRelease(repo, { id, version }) {
    const release = args =>
        execFileSync('gh', ['release', ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'inherit'],
        });
    const assets = ['view', `v${version}`, '--repo', repo, '--json', 'assets'];
    const names = release([...assets, '-q', '.assets[].name'])
        .split('\n')
        .filter(Boolean);
    const zip = releaseZip(names, id, version);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-plugin-'));
    try {
        for (const pattern of [zip, `${zip}.sha256`])
            release([
                ...['download', `v${version}`, '--repo', repo],
                ...['--pattern', pattern, '--dir', dir],
            ]);
        const file = path.join(dir, zip);
        const unzip = args => execFileSync('unzip', args, { encoding: 'utf8' });
        const entryNames = unzip(['-Z1', file]).split('\n');
        const manifest = entryNames.includes(`${id}/manifest.json`);
        return {
            id,
            version,
            zipBytes: fs.readFileSync(file),
            shaFileText: fs.readFileSync(`${file}.sha256`, 'utf8'),
            entryNames,
            /* a zip without one is refused by `requireManifest`, saying why */
            manifestText: manifest ? unzip(['-p', file, `${id}/manifest.json`]) : '',
        };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

const ON_DISK = {
    download: downloadRelease,
    read: file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined),
    write: (file, text) => fs.writeFileSync(file, text),
};

/** Pins what `argv` names. Every release is downloaded and checked before the first file is written. */
export function pinAll(argv, { download, read, write } = ON_DISK) {
    const pins = parsePins(argv);
    const lock = withFirstEntries(JSON.parse(read(LOCK)), pins);
    const copyFile = id => path.join(MANIFEST_COPIES, `${id}.json`);
    const releases = pins.map(pin => download(lockEntry(lock, pin.id, FIRST_HINT).repo, pin));
    const files = pinnedFiles(lock, releases, id => read(copyFile(id)));
    write(LOCK, `${JSON.stringify(files.lock, null, 2)}\n`);
    for (const [id, copy] of Object.entries(files.copies)) write(copyFile(id), copy);
    write(INDEX_FILE, files.index);
    return pins.map(
        ({ id, version }) => `pinned ${id} ${version} ${lockEntry(files.lock, id).sha256}`,
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    console.log(pinAll(process.argv.slice(2)).join('\n'));
