#!/usr/bin/env node
/*
 * Brings the pictures of the front page's tabs and of the games' pages (docs/specs/site.md, SITE-38) from the
 * repository that holds nothing but them, at the one commit named here, into a new folder for
 * `MABEL_SITE_PICTURES`, with the list of the games' (game-pictures.json: their words, credits and hashes):
 *
 *   node tools/site/fetch-tab-pictures.mjs <folder>
 *
 * Each file is asked for by name and held to its sha256 before any is written: one that is missing or
 * differs stops the publishing. Nothing in that repository is run. To change a picture: push it there,
 * then change COMMIT and its hash (here, or a game's in game-pictures.json) together.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPOSITORY = 'mabelguide/site-pictures';
/** The commit of REPOSITORY the pictures are taken at. */
export const COMMIT = 'ea17bae147e302c3e80a75a21b7731487056aade';
const GAMES = path.join(import.meta.dirname, 'game-pictures.json');
const ofGames = Object.values(JSON.parse(fs.readFileSync(GAMES, 'utf8'))).flatMap(
    ({ game, map, items, missions, manual }) => [
        game,
        /* a game may have no picture of a view (the test names which) */
        ...[map, items, missions, manual].filter(Boolean).flatMap(v => [v.tablet, v.phone]),
    ],
);
export const SHA256 = {
    ...Object.fromEntries(ofGames.map(p => [p.file, p.sha256])),
    'tab-chat-phone.webp': '51251963f344f20911248b99c6ca4fde75d7a07ae0c07213a3e4cbaa96883610',
    'tab-chat.webp': 'a7fe6f23ab64bc9ca85ccab673d4d3c01cf1b765e201ba8c820b4a1363361233',
    'tab-guide-phone.webp': 'f52739e860afc8cb3f05aa2049eddbbdc06cce1db651ee47e4a09d424579654d',
    'tab-guide.webp': 'f0b3ec4878757a363bf232662790f45a83044930a342db2999429583a8094d09',
    'tab-items.webp': '93e67d718ed13820ac089a01c353b3b9efdf29a1b90d45174348b753e5e80cc9',
    'tab-manual.webp': 'b7b76570a174a14c85b0b8d1fce5dbe8a27967fb57a58f5e41587fd188549867',
    'tab-map.webp': '58bef1392b26d9ae88dc611c683f4e91f6ef65c155c2e668a75a77fb7f32af54',
    'tab-missions.webp': '79fd1ec03c8944e8136ea051d59cf86e7b2f8398092f39676eb6988bb0c61d99',
};

const TIMEOUT_MS = 60_000;

export const pictureUrl = name =>
    `https://raw.githubusercontent.com/${REPOSITORY}/${COMMIT}/${name}`;

async function download(name, fetchFile) {
    const answer = await fetchFile(pictureUrl(name), {
        signal: globalThis.AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!answer.ok) throw new Error(`${name}: ${pictureUrl(name)} answered ${answer.status}`);
    const bytes = Buffer.from(await answer.arrayBuffer());
    const got = createHash('sha256').update(bytes).digest('hex');
    if (got !== SHA256[name])
        throw new Error(`${name}: its sha256 is ${got}, and this repository keeps ${SHA256[name]}`);
    return bytes;
}

/** Fills `folder`, which must not be there yet, with every picture; with none of them on a failure. */
export async function fetchTabPictures(folder, fetchFile = fetch) {
    const names = Object.keys(SHA256);
    const files = await Promise.all(names.map(name => download(name, fetchFile)));
    fs.mkdirSync(path.dirname(folder), { recursive: true });
    fs.mkdirSync(folder);
    names.forEach((name, i) => fs.writeFileSync(path.join(folder, name), files[i]));
    fs.copyFileSync(GAMES, path.join(folder, 'pictures.json'));
    return names;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const folder = process.argv[2];
    if (!folder) {
        console.error('usage: node tools/site/fetch-tab-pictures.mjs <new folder>');
        process.exit(1);
    }
    const names = await fetchTabPictures(folder);
    console.log(`${names.length} pictures of ${REPOSITORY} at ${COMMIT.slice(0, 12)} -> ${folder}`);
}
