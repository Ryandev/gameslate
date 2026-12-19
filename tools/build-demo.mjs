#!/usr/bin/env node
/**
 * Finishes the browser demo in packages/web/dist-demo (`yarn build:demo`, after the web app's
 * demo build): index.html, and demo-data.json recorded from the real daemon (tools/demo-snapshot.mjs).
 * Needs `yarn build` first. docs/specs/demo-page.md.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo');

/* GitHub Pages serves index.html */
fs.renameSync(path.join(OUT, 'demo.html'), path.join(OUT, 'index.html'));
const r = spawnSync(
    process.execPath,
    [path.join(ROOT, 'tools/demo-snapshot.mjs'), path.join(OUT, 'demo-data.json')],
    { cwd: ROOT, stdio: 'inherit' },
);
if (r.status !== 0) throw new Error('the demo snapshot failed');
