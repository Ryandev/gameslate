#!/usr/bin/env node
/**
 * Finishes the browser demo in packages/web/dist-demo (`yarn build:demo`, after the web app's
 * demo build): demo-data.json and the notices recorded from the real daemon (tools/demo-snapshot.mjs).
 * Needs `yarn build` first. docs/specs/demo-page.md.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_INPUTS, DEMO_PLUGIN } from './demo-snapshot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo');

/* the plugin's asset code, as `yarn build` fetched it (its release is checked against
 * plugins.lock.json's sha256 there): the page runs it in a Worker to build the map (DEMO-07) */
fs.mkdirSync(path.join(OUT, 'plugin'), { recursive: true });
fs.copyFileSync(
    path.join(ROOT, `dist/plugins/${DEMO_PLUGIN}/assets.js`),
    path.join(OUT, 'plugin/assets.js'),
);

/* Freedoom 0.13.0 (BSD, notice below), pinned by the sha256 of its release archive, the same pin
 * the plugin's repo uses. Never committed; `GAMESLATE_FREEDOOM_ZIP` names a copy already
 * downloaded (still checked). */
const FREEDOOM_URL =
    'https://github.com/freedoom/freedoom/releases/download/v0.13.0/freedoom-0.13.0.zip';
const FREEDOOM_SHA256 = '3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59';
const zipFile = process.env.GAMESLATE_FREEDOOM_ZIP;
const zip = zipFile
    ? fs.readFileSync(zipFile)
    : Buffer.from(await (await fetch(FREEDOOM_URL)).arrayBuffer());
const zipSha = createHash('sha256').update(zip).digest('hex');
if (zipSha !== FREEDOOM_SHA256) {
    throw new Error(`the Freedoom archive's sha256 is ${zipSha}, expected ${FREEDOOM_SHA256}`);
}
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-freedoom-'));
const FREEDOOM_FOLDER = 'freedoom-0.13.0';
/* a file of the archive, by its path in it */
const fromZip = name =>
    execFileSync(
        'unzip',
        ['-p', path.join(scratch, 'freedoom.zip'), `${FREEDOOM_FOLDER}/${name}`],
        {
            maxBuffer: 64 * 1024 * 1024,
        },
    );
const CREDITS = ['CREDITS.txt', 'CREDITS-MUSIC.txt'];
const credits = {};
try {
    fs.writeFileSync(path.join(scratch, 'freedoom.zip'), zip);
    for (const input of DEMO_INPUTS) {
        fs.mkdirSync(path.dirname(path.join(OUT, input.path)), { recursive: true });
        fs.writeFileSync(path.join(OUT, input.path), fromZip(input.name));
    }
    /* the BSD notice refers to these for the contributors: served beside it */
    for (const name of CREDITS) credits[name] = fromZip(name);
} finally {
    fs.rmSync(scratch, { recursive: true, force: true });
}

/* the notices the page links (DEMO-10): Freedoom's BSD licence, the GPL-2 and the source offer */
const LICENCES = path.join(OUT, 'licences');
fs.mkdirSync(LICENCES, { recursive: true });
fs.copyFileSync(
    path.join(ROOT, 'tools/fixtures/doom-freedoom/COPYING-freedoom.txt'),
    path.join(LICENCES, 'COPYING-freedoom.txt'),
);
for (const [name, bytes] of Object.entries(credits)) {
    fs.writeFileSync(path.join(LICENCES, `freedoom-${name}`), bytes);
}
/* the plugin's asset code (assets.js, served above) is MIT, and carries code ported from other
 * projects: the plugin's own third-party licences and notices, as its release ships them */
for (const name of ['THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_NOTICES.md']) {
    fs.copyFileSync(
        path.join(ROOT, `dist/plugins/${DEMO_PLUGIN}/${name}`),
        path.join(LICENCES, `${DEMO_PLUGIN}-plugin-${name}`),
    );
}
/* served as GPL-2.0.txt and SOURCE-OFFER.txt: the repo's names carry COPYING, which the
 * tracked-documents check allows for licence texts */
const NOTICES = {
    'COPYING-gpl-2.0.txt': 'GPL-2.0.txt',
    'COPYING-engine-source-offer.txt': 'SOURCE-OFFER.txt',
};
for (const [from, to] of Object.entries(NOTICES)) {
    fs.copyFileSync(path.join(ROOT, 'tools/demo-notices', from), path.join(LICENCES, to));
}
/* the engine, when one was built (tools/demo-engine/build.sh <checkout> <folder>): its folder is
 * `GAMESLATE_ENGINE_DIR`. Without it the page says the engine is not part of this build. */
const engineDir = process.env.GAMESLATE_ENGINE_DIR;
if (engineDir) {
    fs.cpSync(path.join(engineDir, 'engine'), path.join(OUT, 'engine'), { recursive: true });
    console.log(`engine -> ${path.join(OUT, 'engine')}`);
}
const r = spawnSync(
    process.execPath,
    [path.join(ROOT, 'tools/demo-snapshot.mjs'), path.join(OUT, 'demo-data.json')],
    { cwd: ROOT, stdio: 'inherit' },
);
if (r.status !== 0) throw new Error('the demo snapshot failed');
