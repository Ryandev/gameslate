/*
 * The plugins' support data the site is made from, tools/site/support.json (docs/specs/site.md, SITE-12).
 */
import fs from 'node:fs';
import path from 'node:path';

export const SUPPORT_JSON = path.join(import.meta.dirname, 'support.json');

/* What each `verification` says was seen, in the player's words (.claude/rules/memory-offsets.md,
 * "What each verification label means"). attract_only and unit_only are not seen working. */
export const SEEN_HOW = {
    live_played: 'Played live',
    live_route: 'A live run of a route, checked against the screen',
    tas_verified: 'A recorded replay, checked against the screen',
    shared_save: 'A saved game shared online was loaded',
};

/** The support data; `GAMESLATE_SITE_SUPPORT` names another file, for a look on this machine only:
 * tools/site/ready.mjs refuses to publish while it is set. */
export function readSupport(env = process.env) {
    return JSON.parse(fs.readFileSync(env.GAMESLATE_SITE_SUPPORT || SUPPORT_JSON, 'utf8'));
}
