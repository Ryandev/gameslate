#!/usr/bin/env node
/**
 * The Pages site (docs/specs/site.md), beside the live demo in its own folder: the front page, a page
 * a game, `faq/`, `warning.html`, `shipofharkinian/` and the short addresses, with their sheet, scripts, font and
 * pictures, written into packages/web/dist-demo. Run by `yarn build:demo` after the demo is built
 * into dist-demo/demo/. The pictures of the app are taken from the built demo by
 * tools/site-shots.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gamePath, renderGamePage } from './site/game-page.mjs';
import { renderFaqPage } from './site/faq.mjs';
import { siteGames } from './site/games.mjs';
import { madeFromOf } from './site/made-from.mjs';
import { renderSitePage } from './site/page.mjs';
import { picturesFolder, readPictures } from './site/pictures.mjs';
import { missingTabPictures } from './site/tab-pictures.mjs';
import { FAQ_PATH, MADE_FROM, WARNING_PATH } from './site/shell.mjs';
import { SHORT, renderShortPage } from './site/short.mjs';
import { sohPages } from './site/soh.mjs';
import { readSupport } from './site/support.mjs';
import { renderWarningPage } from './site/warning.mjs';
import { readsEmulatorsOnWindows } from './site/windows-reads.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/web/dist-demo');
const SITE = path.join(ROOT, 'tools/site');
const DEMO = 'demo';

if (!fs.existsSync(path.join(OUT, DEMO, 'index.html'))) {
    throw new Error(`no demo in ${path.join(OUT, DEMO)}: build it first (yarn build:demo)`);
}
/* the site's own files only: what an earlier build left beside the demo goes */
for (const entry of fs.readdirSync(OUT)) {
    if (entry !== DEMO) fs.rmSync(path.join(OUT, entry), { recursive: true, force: true });
}
const write = (rel, text) => {
    const file = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
};
const support = readSupport();
console.log(
    process.env.MABEL_SITE_PUBLISH
        ? `the site offers ${support.release}, the newest release that is out, and lists each plugin's newest`
        : `the site offers ${support.release}, by the support data kept here: GitHub wasn't asked what is out. Not fit to publish.`,
);
const app = { readsEmulators: await readsEmulatorsOnWindows() };
const pictures = readPictures();

for (const folder of ['fonts', 'assets'])
    fs.cpSync(path.join(SITE, folder), path.join(OUT, folder), { recursive: true });
const taken = picturesFolder();
const missing = missingTabPictures(taken);
if (taken && missing.length > 0)
    throw new Error(`${taken} lacks the front page's tab pictures: ${missing.join(', ')}`);
if (missing.length > 0)
    console.warn(
        'NO PICTURES IN THE TABS: MABEL_SITE_PICTURES names no folder, so each shows words. Not fit to publish.',
    );
if (taken) fs.cpSync(taken, path.join(OUT, 'pictures'), { recursive: true });
for (const file of ['site.css', 'site.js', 'get.js', 'systems.js', 'play.js', 'faq.js'])
    fs.copyFileSync(path.join(SITE, 'browser', file), path.join(OUT, file));
fs.copyFileSync(path.join(ROOT, 'packages/web/public/icon.svg'), path.join(OUT, 'icon.svg'));

write('index.html', renderSitePage(support, app, missing));
for (const entry of siteGames(support, app).entries) {
    write(`${gamePath(entry)}index.html`, renderGamePage(entry, pictures[entry.gameId]));
}
write(`${FAQ_PATH}index.html`, renderFaqPage(support, app));
for (const [file, html] of Object.entries(sohPages(support))) write(file, html);
for (const short of SHORT) write(`${short.path}index.html`, renderShortPage(short));
write(WARNING_PATH, renderWarningPage());
/* read by the hourly look for a plugin's newer release (tools/site-follow.mjs, SITE-54) */
write(MADE_FROM, `${JSON.stringify(madeFromOf(support), null, 2)}\n`);
console.log(`site -> ${OUT}/index.html`);
