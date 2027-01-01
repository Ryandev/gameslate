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
import { ask, newestPins, oneLine } from './site/github.mjs';
import { MADE_FROM, SITE_URL } from './site/shell.mjs';
import { isVersion } from './site/support.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const shown = version => (typeof version === 'string' && isVersion(version) ? version : 'none');

/** What differs between the plugins' newest releases and what the site was made from, a line each. */
export async function behind({ fetch, token, pins, now = () => Date.now() }) {
    const newest = await newestPins({ fetch, token, pins });
    /* asked with the time, or a copy kept on the way could be up to ten minutes old; a site published
     * before this file was has none */
    const made = await ask({
        fetch,
        what: 'what the site was made from',
        url: `${SITE_URL}${MADE_FROM}?at=${now()}`,
        accept: 'application/json',
        mayLack: true,
    });
    const had = new Map(Object.entries(made?.plugins ?? {}));
    return [
        ...newest
            .filter(p => had.get(p.id) !== p.version)
            .map(p => `${p.id}: ${p.version} is out, and the site has ${shown(had.get(p.id))}`),
        ...(had.size > newest.length ? ['the site has a plugin that is no longer ours'] : []),
    ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const lines = await behind({
            fetch: globalThis.fetch,
            token: process.env.GITHUB_TOKEN,
            pins: JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8')).plugins,
        });
        console.log(lines.join('\n') || "the site has every plugin's newest release");
        if (process.env.GITHUB_OUTPUT)
            fs.appendFileSync(process.env.GITHUB_OUTPUT, `behind=${lines.length > 0}\n`);
    } catch (e) {
        /* Reported: the run fails, and its last job opens the issue that says so. */
        console.error(`couldn't look: ${oneLine(e)}`);
        process.exit(1);
    }
}
