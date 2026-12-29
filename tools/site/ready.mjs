#!/usr/bin/env node
/*
 * Whether the site may be published (docs/specs/site.md, SITE-28), run by pages.yml on main only: the
 * page speaks of the release a player downloads, so its support data must be that release's, and
 * the approved words say Windows reads PlayStation games, so the app must. The tabs' pictures are not in
 * the repository, so the build must have been given them.
 *
 *   node tools/site/ready.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { picturesFolder } from './pictures.mjs';
import { readSupport } from './support.mjs';
import { missingTabPictures } from './tab-pictures.mjs';
import { readsEmulatorsOnWindows } from './windows-reads.mjs';

/** What stands in the way, each a sentence; none means publish. */
export function notReady({ release, version, readsEmulators, missingPictures }) {
    const problems = [];
    if (release !== `v${version}`)
        problems.push(
            `tools/site/support.json is ${release}'s, and package.json says ${version}: run node tools/site/support-refresh.mjs v${version}`,
        );
    if (!readsEmulators)
        problems.push(
            'the app reads no PlayStation game on Windows yet (SETTINGS-120, #1027), and the approved words say it does',
        );
    if (missingPictures.length > 0)
        problems.push(
            `the front page's tabs have no pictures (SITE-07): GAMESLATE_SITE_PICTURES must name a folder with ${missingPictures.join(', ')}`,
        );
    return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = path.resolve(import.meta.dirname, '../..');
    const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const problems = notReady({
        release: readSupport().release,
        version,
        readsEmulators: await readsEmulatorsOnWindows(),
        missingPictures: missingTabPictures(picturesFolder()),
    });
    if (process.env.GAMESLATE_SITE_SUPPORT)
        problems.push('GAMESLATE_SITE_SUPPORT is set: the support data is not the one kept here');
    for (const p of problems) console.error(`not published: ${p}`);
    if (problems.length > 0) process.exit(1);
    console.log(`the site is ${version}'s`);
}
