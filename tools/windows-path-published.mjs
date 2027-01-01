#!/usr/bin/env node
/*
 * A player's whole path with the published releases (docs/specs/windows.md, WINDOWS-29), on a
 * Windows machine GitHub throws away: the published 2.5.0 is installed, set up and used, updates
 * are switched on, and it must become the newest published release by itself with everything kept;
 * then it is uninstalled. Publishes nothing and makes no key.
 *   node tools/windows-path-published.mjs <report folder>
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
    lookAround,
    nothingLost,
    onlyOnAnEmptyMachine,
    restart,
    say,
    uninstall,
    updateKeepsAll,
    setUpToUpdate,
} from './windows-path-steps.mjs';

const RELEASES = 'https://github.com/mabelguide/mabelguide/releases';
/* the oldest release that can update itself to today's: its product and keys are the same */
const FROM = {
    version: '2.5.0',
    sha256: '103c88b62bed749042516157d3d570adb47fd11532a953d658c8cad34359549d',
};

async function newestPublished() {
    const answer = await fetch(`${RELEASES}/latest`, { redirect: 'manual' });
    const version = /\/tag\/v(\d+\.\d+\.\d+)$/.exec(answer.headers.get('location') ?? '')?.[1];
    if (!version) throw new Error(`GitHub named no newest release (${answer.status})`);
    if (version === FROM.version) throw new Error(`${version} is the newest: nothing to update to`);
    return version;
}

async function downloadSetup(folder) {
    const name = `Mabel-${FROM.version}-Setup.exe`;
    const answer = await fetch(`${RELEASES}/download/v${FROM.version}/${name}`);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    const bytes = Buffer.from(await answer.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== FROM.sha256) throw new Error(`${name}'s sha256 is ${sha256}`);
    const file = path.join(folder, name);
    fs.writeFileSync(file, bytes);
    say(`downloaded the published ${name}, ${bytes.length} bytes, its sha256 as pinned`);
    return file;
}

async function main(report) {
    const places = onlyOnAnEmptyMachine();
    fs.mkdirSync(report, { recursive: true });
    const expected = await newestPublished();
    say(`the newest published release is ${expected}`);
    const used = await setUpToUpdate(places, report, await downloadSetup(report));
    await updateKeepsAll(places, used, { from: FROM.version, expected });
    await restart(places);
    const again = await lookAround(places, used.phone);
    if (again.installed !== expected) throw new Error(`started as ${again.installed}`);
    nothingLost(used.before, again, 'after a restart of the new version');
    await used.open.browser.close();
    await uninstall(places);
    say(`done: ${FROM.version} became ${expected} by itself and nothing was lost`);
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-published.mjs <report folder>');
await main(path.resolve(report));
/* the page, the live link and the browser may still hold handles: everything is checked by now */
process.exit(0);
