#!/usr/bin/env node
/**
 * The Pages site's front page (docs/specs/site.md), beside the live demo in its own folder:
 * packages/web/dist-demo/index.html, its sheet (the app's stock theme from
 * packages/web/src/styles.css, then tools/site/site.css), the app's fonts and icon. Run by
 * `yarn build:demo` after the demo is built into dist-demo/demo/. The pictures of the app are
 * taken from the built demo by tools/site-shots.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSitePage, stockThemeBlock } from './site/page.mjs';
import { SOH_PATH } from './site/sections.mjs';
import { renderSohPage } from './site/soh.mjs';
import { readSupport } from './site/support.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo');
const DEMO = 'demo';
const PUBLIC = path.join(ROOT, 'packages/web/public');

if (!fs.existsSync(path.join(OUT, DEMO, 'index.html'))) {
    throw new Error(`no demo in ${path.join(OUT, DEMO)}: build it first (yarn build:demo)`);
}
/* the front page's own files only: what an earlier build left beside the demo goes */
for (const entry of fs.readdirSync(OUT)) {
    if (entry !== DEMO) fs.rmSync(path.join(OUT, entry), { recursive: true, force: true });
}
const styles = fs.readFileSync(path.join(ROOT, 'packages/web/src/styles.css'), 'utf8');
fs.writeFileSync(
    path.join(OUT, 'site.css'),
    `${stockThemeBlock(styles)}\n${fs.readFileSync(path.join(ROOT, 'tools/site/site.css'), 'utf8')}`,
);
fs.cpSync(path.join(PUBLIC, 'fonts'), path.join(OUT, 'fonts'), { recursive: true });
fs.copyFileSync(path.join(PUBLIC, 'icon.svg'), path.join(OUT, 'icon.svg'));
const support = readSupport();
fs.writeFileSync(path.join(OUT, 'index.html'), renderSitePage(support));
fs.mkdirSync(path.join(OUT, SOH_PATH), { recursive: true });
fs.writeFileSync(path.join(OUT, SOH_PATH, 'index.html'), renderSohPage(support));
console.log(`site -> ${OUT}/index.html`);
