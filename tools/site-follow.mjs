#!/usr/bin/env node
/*
 * Whether one of our plugins has a newest release the published site was not made from (docs/specs/site.md,
 * SITE-54), asked every hour by .github/workflows/site-follow.yml, which then has the site made again. The
 * site says what it was made from in `made-from.json`.
 *
 *   node tools/site-follow.mjs
 *
 * It needs no install, and reads nothing of a release but its version and the names of its files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newestPins, oneLine } from './site/github.mjs';
import { RETRY_MS, readMadeFrom } from './site/made-from.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

/* why the site should be made again for a plugin, or '' */
function behindBy(pin, { plugins, refused, now }) {
    const out = pin.misfit
        ? `its newest release can't be had (${pin.misfit})`
        : `${pin.version} is out`;
    const tried = refused.get(pin.id);
    if (tried?.version === pin.version)
        return now - tried.at < RETRY_MS ? '' : `${out}, and was refused over a day ago`;
    /* a refusal of another release is out of date, whatever the site lists */
    if (!tried && !pin.misfit && plugins.get(pin.id) === pin.version) return '';
    return `${out}, and the site has ${plugins.get(pin.id) || 'none'}`;
}

/** The plugins' newest releases against what the published site was made from: `behind`, a line for each it
 * should be made again for, and `refused`, the releases it tried and can't list (SITE-55). */
export async function look({ fetch, token, pins, now = () => Date.now() }) {
    const newest = await newestPins({ fetch, token, pins });
    const made = await readMadeFrom({ fetch, now });
    const ours = new Set(pins.map(p => p.id));
    const gone = [...made.plugins.keys(), ...made.refused.keys()].some(id => !ours.has(id));
    const lines = newest.flatMap(pin => {
        const line = behindBy(pin, { ...made, now: now() });
        return line ? [`${pin.id}: ${line}`] : [];
    });
    return {
        behind: [...lines, ...(gone ? ['the site has a plugin that is no longer ours'] : [])],
        refused: pins.flatMap(({ id }) => {
            const tried = made.refused.get(id);
            return tried ? [`${id} ${tried.version || '(no release to have)'}`] : [];
        }),
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const { behind, refused } = await look({
            fetch: globalThis.fetch,
            token: process.env.GITHUB_TOKEN,
            pins: JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8')).plugins,
        });
        for (const line of behind) console.log(oneLine(line));
        if (behind.length === 0) console.log('the site need not be made again');
        for (const release of refused) console.log(`refused by the site: ${release}`);
        if (process.env.GITHUB_OUTPUT)
            fs.appendFileSync(
                process.env.GITHUB_OUTPUT,
                `behind=${behind.length > 0}\nrefused=${refused.join(', ')}\n`,
            );
    } catch (e) {
        /* Reported: the run fails, and its last job opens the issue that says so. */
        console.error(`couldn't look: ${oneLine(e)}`);
        process.exit(1);
    }
}
