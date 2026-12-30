/*
 * The sdk's own support functions, for the site's tools (docs/specs/site.md, SITE-10): the stars
 * and the feature groups are worked out by the code the plugins' own check uses, never by a copy.
 */
import { loadTs } from './bundle.mjs';

const FROM = './packages/sdk/src/game-support';

export const {
    parseGameSupportReadme,
    parseSupportFile,
    statesFromFlags,
    FEATURE_LIST,
    GROUP_LABEL,
    MAP_SUBGROUPS,
    MAP_SUBGROUP_LABEL,
    supportGroups,
    supportStars,
} = await loadTs(
    [
        `export { parseGameSupportReadme } from '${FROM}/game-support.ts';`,
        `export { parseSupportFile } from '${FROM}/support-file.ts';`,
        `export { statesFromFlags } from '${FROM}/support-legacy.ts';`,
        `export { FEATURE_LIST, GROUP_LABEL, MAP_SUBGROUPS, MAP_SUBGROUP_LABEL } from '${FROM}/support-features.ts';`,
        `export { supportGroups, supportStars } from '${FROM}/support-stars.ts';`,
    ].join('\n'),
);
