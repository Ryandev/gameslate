#!/usr/bin/env node
/**
 * Finishes the browser demo in packages/web/dist-demo (`yarn build:demo`, after the web app's
 * demo build): demo-data.json and the notices recorded from the real daemon (tools/demo-snapshot.mjs).
 * Needs `yarn build` first. docs/specs/demo-page.md.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo');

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
