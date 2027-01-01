/* Which pages beside the front page the demo page's check opens (docs/specs/site.md). */
import fs from 'node:fs';
import path from 'node:path';
import { MADE_FROM, SOH_PATH } from './site/shell.mjs';
import { SOH_PLUGIN } from './site/soh.mjs';

/** The pages of the site built in `folder`: Ship of Harkinian's two stand for every game's, unless the site
 * lists no release of its plugin (SITE-52). */
export function besidePages(folder) {
    const { plugins } = JSON.parse(fs.readFileSync(path.join(folder, MADE_FROM), 'utf8'));
    if (plugins[SOH_PLUGIN]) return ['faq/', 'warning.html', SOH_PATH, 'games/ship-of-harkinian/'];
    console.warn('NOT CHECKED: the pages of Ship of Harkinian, which this site does not list');
    return ['faq/', 'warning.html'];
}
