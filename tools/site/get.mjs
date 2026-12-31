/*
 * The "Get Mabel" popup (docs/specs/site.md, SITE-50, 51): how to install the release, and what is new in
 * it. It is made from that release's own notes, `release-notes/<version>.md`, as its page on GitHub is, and
 * waits in the front page as a <template>, which get.js shows in the games' window.
 */
import fs from 'node:fs';
import path from 'node:path';
import { installWays, parseNotes } from '../release-notes.mjs';
import { NEVER_RELEASED, notesFile } from '../release-page.mjs';
import { icon } from './icons.mjs';
import { NAME, REPO_URL, esc, to } from './shell.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const SLUG = new URL(REPO_URL).pathname.slice(1);

/** The version offered: the release the support data names. Between releases that is `main`, which the site
 * is never published with (SITE-28), so a look at such a build offers package.json's. */
export function offeredVersion(release, root = ROOT) {
    const version =
        release === 'main'
            ? JSON.parse(read(root, 'package.json')).version
            : /^v(\d+\.\d+\.\d+)$/.exec(release)?.[1];
    if (!version) throw new Error(`the support data names no release: "${release}"`);
    if (Object.hasOwn(JSON.parse(read(root, NEVER_RELEASED)), `v${version}`))
        throw new Error(`v${version} was never released, so the site can't offer it`);
    return version;
}

/** Where a version is got: its Setup program and its Linux line. */
export const waysOf = version => installWays({ slug: SLUG, version });

const ul = bullets => `<ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>`;
const whatsNew = ({ doFirst, sections, nothing }) =>
    [
        doFirst && `<p><b>Do this first:</b> ${esc(doFirst)}</p>`,
        ...sections.map(({ name, bullets }) => `<h3>${esc(name)}</h3>${ul(bullets)}`),
        nothing && `<p>Nothing you’ll notice: ${esc(nothing)}</p>`,
    ]
        .filter(Boolean)
        .join('\n');

/** The popup of `release`, as the page holds it. */
export function getPopup(release, root = ROOT) {
    const version = offeredVersion(release, root);
    const { setupUrl, linuxLine } = waysOf(version);
    const notes = parseNotes(read(root, notesFile(version)));
    return `<template id="get-popup"><article class="get"><h1 id="game-title">Get ${esc(NAME)} ${esc(version)}</h1>
<h2>Install</h2>
<h3>Windows <small>in testing</small></h3>
<a class="btn" ${to(setupUrl)}>${icon('windows', 'os')}Download for Windows</a>
<p class="soft">Windows says “unknown publisher”: click <b>More info</b>, then <b>Run anyway</b>.</p>
<h3>Linux</h3>
<div class="line"><code tabindex="0">${esc(linuxLine)}</code><button type="button" class="btn" aria-live="polite">Copy</button></div>
<p class="soft">Paste it into a terminal on your gaming PC.</p>
<h2 class="new">What’s new</h2>
${whatsNew(notes)}
<a class="see" ${to(`${REPO_URL}/releases/tag/v${version}`)}>See it on GitHub</a></article></template>`;
}
