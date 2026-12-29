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

export function readSupport() {
    return JSON.parse(fs.readFileSync(SUPPORT_JSON, 'utf8'));
}
