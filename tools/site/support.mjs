/*
 * The plugins' support data the site is made from (docs/specs/site.md): tools/site/support.json (SITE-12), or
 * for the published site what released.mjs made of the newest releases (SITE-52).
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

/** Whether a string is a release's version, X.Y.Z, and nothing else. */
export const isVersion = text => /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(text);

/** The support data. A build for publishing (`MABEL_SITE_PUBLISH`) must be handed the release that is out
 * and its data (`MABEL_SITE_RELEASE`, `MABEL_SITE_SUPPORT`, both from released.mjs: SITE-52); any other
 * takes the file kept here, or the one named, for a look. */
export function readSupport(env = process.env) {
    const support = JSON.parse(fs.readFileSync(env.MABEL_SITE_SUPPORT || SUPPORT_JSON, 'utf8'));
    if (!env.MABEL_SITE_PUBLISH) return support;
    const released = env.MABEL_SITE_RELEASE ?? '';
    if (!isVersion(released))
        throw new Error(
            'a site to publish must be told which release is out: MABEL_SITE_RELEASE (node tools/site/released.mjs)',
        );
    if (support.release !== `v${released}`)
        throw new Error(`the support data is ${support.release}'s, and ${released} is what is out`);
    if (!support.brings)
        throw new Error(
            `the support data is ${support.release}'s own, and a site to publish lists each plugin's newest release`,
        );
    return support;
}
