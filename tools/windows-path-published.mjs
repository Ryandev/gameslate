#!/usr/bin/env node
/*
 * A player's whole path with the published releases (docs/specs/windows.md, WINDOWS-29), on a
 * Windows machine GitHub throws away: a published Mabel is installed, set up and used, updates
 * are switched on, and it must become the newest published release by itself with everything kept;
 * then it is uninstalled. Publishes nothing and makes no key.
 *   node tools/windows-path-published.mjs <report folder> <the version to start from>
 */
import fs from 'node:fs';
import path from 'node:path';
import { downloadSetup, newestPublished } from './windows-path-releases.mjs';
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

async function main(report, from) {
    const places = onlyOnAnEmptyMachine();
    fs.mkdirSync(report, { recursive: true });
    const expected = await newestPublished();
    say(`the newest published release is ${expected}`);
    if (expected === from) {
        console.log(
            `::warning title=Windows path::${from} is the newest release, so nothing was installed: its update was NOT seen`,
        );
        return;
    }
    const used = await setUpToUpdate(places, report, await downloadSetup(from, report));
    await updateKeepsAll(places, used, { from, expected });
    await restart(places);
    const again = await lookAround(places, used.phone);
    if (again.installed !== expected) throw new Error(`started as ${again.installed}`);
    nothingLost(used.before, again, 'after a restart of the new version');
    await used.open.browser.close();
    await uninstall(places);
    say(`done: ${from} became ${expected} by itself and nothing was lost`);
}

const [report, from] = process.argv.slice(2);
if (!report || !from)
    throw new Error('usage: windows-path-published.mjs <report folder> <version>');
await main(path.resolve(report), from);
/* the page, the live link and the browser may still hold handles: everything is checked by now */
process.exit(0);
