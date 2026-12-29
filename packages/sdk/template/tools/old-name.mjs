#!/usr/bin/env node
/*
 * Finds what is left of the project's old name, in any case, in the text and the names of tracked
 * files and the new ones git doesn't ignore: BRAND-06 to BRAND-08, docs/specs/display-name.md
 * (in the core repo).
 * What may stay is listed in `tools/old-name-allowed.json`, each with its file, its count and why;
 * an entry whose count no longer fits fails too, so the list can't outlive what it excuses.
 *
 *     node tools/old-name.mjs [<repo folder>]           the check, whether or not it is switched on
 *     node tools/old-name.mjs --built <file or folder>  a built app, where the count must be zero
 *
 * The name is put together from two halves, so this file and its test never need an entry.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const OLD_NAME = ['game', 'slate'].join('');
export const ALLOWED_FILE = 'tools/old-name-allowed.json';

/* made by `yarn install` from the package.json files, which are read; naming it adds nothing */
const GENERATED = new Set(['yarn.lock']);

/** Every tracked file, and every new one git doesn't ignore, that is on disk. */
export function repoFiles(root, env = process.env) {
    return execFileSync(
        'git',
        ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
        { encoding: 'utf8', env, maxBuffer: 1 << 28 },
    )
        .split('\0')
        .filter(f => f && !GENERATED.has(f))
        .filter(f => fs.lstatSync(path.join(root, f), { throwIfNoEntry: false })?.isFile());
}

/** Where the old name starts in `text`, in any case. */
export function placesIn(text) {
    return [...text.matchAll(new RegExp(OLD_NAME, 'gi'))].map(m => m.index);
}

/** The spans of `text` that say `words`, however they are wrapped, indented or commented. */
export function spansOf(text, words) {
    const escaped = words
        .trim()
        .split(/\s+/)
        .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const between = String.raw`\s+(?:(?:\*|#|//|>)\s+)?`;
    return [...text.matchAll(new RegExp(escaped.join(between), 'g'))].map(m => ({
        start: m.index,
        end: m.index + m[0].length,
    }));
}

/** The list in `root`, or an empty one switched off when the repo has none. */
export function readAllowed(root) {
    const file = path.join(root, ALLOWED_FILE);
    /* expected: a plugin repo that hasn't taken the check from the template yet */
    if (!fs.existsSync(file)) return { on: false, stays: [] };
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof list.on !== 'boolean' || !Array.isArray(list.stays))
        throw new Error(`${ALLOWED_FILE} needs "on" (true or false) and "stays" (a list)`);
    for (const s of list.stays) {
        const words = s.words ?? [];
        if (typeof s.file !== 'string' || typeof s.reason !== 'string' || !s.reason)
            throw new Error(`${ALLOWED_FILE}: an entry has no file or no reason`);
        if (!Number.isInteger(s.count) || s.count < 1)
            throw new Error(`${ALLOWED_FILE}: ${s.file} needs a count of 1 or more`);
        if (!Array.isArray(words) || words.some(w => typeof w !== 'string' || !w.trim()))
            throw new Error(`${ALLOWED_FILE}: ${s.file}'s words are a list of quotes`);
    }
    const files = list.stays.map(s => s.file);
    const twice = files.find((f, i) => files.indexOf(f) !== i);
    if (twice) throw new Error(`${ALLOWED_FILE} lists ${twice} twice`);
    return list;
}

/** The places in `text` the entry excuses: all of them, or those inside its quoted words. */
export function excusedPlaces(text, entry) {
    const places = placesIn(text);
    if (!entry.words) return places;
    const spans = entry.words.flatMap(w => spansOf(text, w));
    return places.filter(p => spans.some(s => p >= s.start && p < s.end));
}

const lineAt = (text, place) => text.slice(0, place).split('\n').length;

/** One line per leftover and per entry that no longer fits; empty when the repo is clean. */
export function leftoversIn(root, stays, env = process.env) {
    const problems = [];
    const seen = new Set();
    /* the list itself quotes what stays */
    for (const file of repoFiles(root, env).filter(f => f !== ALLOWED_FILE)) {
        if (placesIn(file).length) problems.push(`${file}: the file's own name`);
        /* a picture is read as text too: the name's letters come through whatever is around them */
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        const entry = stays.find(s => s.file === file);
        const excused = entry ? excusedPlaces(text, entry) : [];
        if (entry) seen.add(file);
        if (entry && excused.length !== entry.count)
            problems.push(
                `${file}: ${ALLOWED_FILE} says ${entry.count} (${entry.reason}), found ${excused.length}`,
            );
        for (const p of placesIn(text).filter(place => !excused.includes(place)))
            problems.push(`${file}:${lineAt(text, p)}`);
    }
    for (const s of stays.filter(entry => !seen.has(entry.file)))
        problems.push(`${s.file}: ${ALLOWED_FILE} lists it, and there is no such file`);
    return problems;
}

/* what hides its text from a byte-by-byte read: how such a file starts, or is called */
const PACKED_STARTS = [
    'PK\x03\x04',
    '\x1f\x8b',
    'BZh',
    '\xfd7zXZ\0',
    '7z\xbc\xaf',
    '\x28\xb5\x2f\xfd',
];
const PACKED_NAMES =
    /\.(?:zip|t?gz|t?xz|bz2|zst|br|7z|rar|cab|msi|deb|rpm|AppImage)$|setup[^/\\]*\.exe$/i;

/* Inno Setup's uninstaller in an installed folder: made by it too, with nothing packed inside */
const OWN_UNINSTALLER = /^unins\d{3}\.exe$/i;

function isPacked(file, text) {
    if (PACKED_NAMES.test(file) || PACKED_STARTS.some(s => text.startsWith(s))) return true;
    /* an installer under another name says what made it, two bytes a letter */
    return (
        text.startsWith('MZ') &&
        !OWN_UNINSTALLER.test(path.basename(file)) &&
        /Inno Setup|Nullsoft/.test(text.replaceAll('\0', ''))
    );
}

/** Every file under `target` (or `target` itself) holding the old name in its bytes or its name, and
 * every one it can't see into, as a compressed file would read as clean. */
export function leftoversInBuilt(target) {
    if (!fs.existsSync(target)) throw new Error(`${target} isn't there: build first`);
    const files = fs.statSync(target).isDirectory()
        ? fs
              .readdirSync(target, { recursive: true, withFileTypes: true })
              .filter(e => e.isFile())
              .map(e => path.join(e.parentPath, e.name))
        : [target];
    if (!files.length) throw new Error(`${target} is empty: build first`);
    return files.sort().flatMap(file => {
        const text = fs.readFileSync(file, 'latin1');
        /* a Windows program's own texts are two bytes a letter, the second zero */
        const narrow = placesIn(text.replaceAll('\0', '')).length;
        const count = Math.max(placesIn(text).length, narrow);
        const inName = placesIn(path.relative(path.dirname(target), file)).length;
        return [
            ...(inName ? [`${file}: the file's own name`] : []),
            ...(count ? [`${file}: ${count} in its text`] : []),
            ...(isPacked(file, text)
                ? [`${file}: compressed: unpack it and check the folder`]
                : []),
        ];
    });
}

function main(argv) {
    const built = argv[0] === '--built';
    const targets = built ? argv.slice(1) : argv;
    if ((built && !targets.length) || (!built && targets.length > 1))
        throw new Error('usage: node tools/old-name.mjs [<repo folder>] | --built <path>...');
    const root = path.resolve(targets[0] ?? '.');
    const problems = built
        ? targets.flatMap(leftoversInBuilt)
        : leftoversIn(root, readAllowed(root).stays);
    for (const p of problems) console.log(p);
    console.log(problems.length ? `${problems.length} left` : 'none left');
    process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    main(process.argv.slice(2));
