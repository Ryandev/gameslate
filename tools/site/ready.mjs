#!/usr/bin/env node
/*
 * Whether the site may be published (docs/specs/site.md, SITE-28), run by pages.yml on main only: the
 * page speaks of the release a player downloads, so it must have been told which is out (SITE-52), and
 * the approved words say Windows reads PlayStation games, so the app must. The tabs' pictures are not in
 * the repository, so the build must have been given them.
 *
 *   node tools/site/ready.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { picturesFolder } from './pictures.mjs';
import { readSupport } from './support.mjs';
import { missingTabPictures } from './tab-pictures.mjs';
import { readsEmulatorsOnWindows } from './windows-reads.mjs';

/** What stands in the way, each a sentence; none means publish. */
export function notReady({ readsEmulators, missingPictures }) {
    const problems = [];
    if (!readsEmulators)
        problems.push(
            'the app reads no PlayStation game on Windows yet (SETTINGS-120, #1027), and the approved words say it does',
        );
    if (missingPictures.length > 0)
        problems.push(
            `the front page's tabs have no pictures (SITE-07): MABEL_SITE_PICTURES must name a folder with ${missingPictures.join(', ')}`,
        );
    return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    /* throws when it isn't the data of the release handed over */
    const { release } = readSupport({ ...process.env, MABEL_SITE_PUBLISH: '1' });
    const problems = notReady({
        readsEmulators: await readsEmulatorsOnWindows(),
        missingPictures: missingTabPictures(picturesFolder()),
    });
    for (const p of problems) console.error(`not published: ${p}`);
    if (problems.length > 0) process.exit(1);
    console.log(`the site is ${release}'s`);
}
