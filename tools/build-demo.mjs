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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo');

/* the plugin's asset code, as `yarn build` fetched it (its release is checked against
 * plugins.lock.json's sha256 there): the page runs it in a Worker to build the map (DEMO-07) */
fs.mkdirSync(path.join(OUT, 'plugin'), { recursive: true });
fs.copyFileSync(
    path.join(ROOT, 'dist/plugins/idtech1/assets.js'),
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
fs.writeFileSync(path.join(scratch, 'freedoom.zip'), zip);
fs.mkdirSync(path.join(OUT, 'game'), { recursive: true });
fs.writeFileSync(
    path.join(OUT, 'game/freedoom1.wad'),
    execFileSync(
        'unzip',
        ['-p', path.join(scratch, 'freedoom.zip'), 'freedoom-0.13.0/freedoom1.wad'],
        {
            maxBuffer: 64 * 1024 * 1024,
        },
    ),
);
fs.rmSync(scratch, { recursive: true });

/* the notices the page links (DEMO-10): Freedoom's BSD licence, the GPL-2 and the source offer */
const LICENCES = path.join(OUT, 'licences');
fs.mkdirSync(LICENCES, { recursive: true });
fs.copyFileSync(
    path.join(ROOT, 'tools/fixtures/doom-freedoom/COPYING-freedoom.txt'),
    path.join(LICENCES, 'COPYING-freedoom.txt'),
);
/* served as GPL-2.0.txt and SOURCE-OFFER.txt: the repo's names carry COPYING, which the
 * tracked-documents check allows for licence texts */
const NOTICES = {
    'COPYING-gpl-2.0.txt': 'GPL-2.0.txt',
    'COPYING-engine-source-offer.txt': 'SOURCE-OFFER.txt',
};
for (const [from, to] of Object.entries(NOTICES)) {
    fs.copyFileSync(path.join(ROOT, 'tools/demo-notices', from), path.join(LICENCES, to));
}
const r = spawnSync(
    process.execPath,
    [path.join(ROOT, 'tools/demo-snapshot.mjs'), path.join(OUT, 'demo-data.json')],
    { cwd: ROOT, stdio: 'inherit' },
);
if (r.status !== 0) throw new Error('the demo snapshot failed');
