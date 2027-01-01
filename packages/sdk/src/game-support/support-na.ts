import { FULL_FEATURE_LIST, isHeldToFullList } from './full-list/full-list.js';
import type { FullFeatureDef } from './full-list/feature-def.js';
import { findReason, NOT_IN_GAME, type NotInGameReason } from './full-list/not-in-game.js';
import type { Features } from './support-features-schema.js';

/* When "not in this game" holds (docs/specs/game-support.md, SUPPORT-47). */

export interface NotInGameAnswers {
    features: Features;
    reasons: Readonly<Record<string, string>>;
    list: 2 | undefined;
}

/** A path into the record, and what is wrong there. */
export type Problem = [string[], string];

/* a puzzle game has no places to draw: its record marks the whole Map `na`, but for what the app
 * gives, which is always `yes` */
const hasNoMap = (features: Features): boolean =>
    FULL_FEATURE_LIST.every(
        f => f.group !== 'map' || f.count.kind === 'app' || features[f.id]?.state === 'na',
    );

/* a part of a feature the game does have, whichever list the record answers */
function partProblem(def: FullFeatureDef, features: Features): string | undefined {
    const whole = def.comesWith;
    if (whole === undefined || features[whole]?.state === 'na') return undefined;
    return `is part of ${whole}, so it is "na" only when ${whole} is`;
}

const takes = (def: FullFeatureDef, words: string): boolean =>
    def.notInGame.some(key => NOT_IN_GAME[key].says === words);

/* a reason is about the game, so every feature that takes it has to agree: no pictures of the bosses
 * "for the game has no bosses" beside a page of bosses */
function disagreeing(words: string, features: Features): string[] {
    return FULL_FEATURE_LIST.filter((f: FullFeatureDef) => {
        const state = features[f.id]?.state;
        return state !== undefined && state !== 'na' && takes(f, words);
    }).map(f => `${f.id} is "${features[f.id]?.state}"`);
}

function heldProblem(
    def: FullFeatureDef,
    { features, reasons }: NotInGameAnswers,
): Problem | undefined {
    const at = ['features', def.id];
    const fits: readonly NotInGameReason[] =
        def.group === 'map' && hasNoMap(features) ? ['noMap', ...def.notInGame] : def.notInGame;
    if (fits.length === 0) return [at, 'is never "na": every game could have it, so it is "no"'];
    const words = reasons[def.id];
    const reason = findReason(words);
    if (words === undefined || !reason || !fits.some(key => NOT_IN_GAME[key].says === words)) {
        const list = fits.map(key => `"${NOT_IN_GAME[key].says}"`).join(' or ');
        return [['notInGameReasons', def.id], `is na: the reason is one of a fixed list, ${list}`];
    }
    if ((reason.isLacking || reason.isNeverOnMap) && features[def.id]?.proof === undefined)
        return [[...at, 'proof'], `"${words}" is a reason no count can show: it needs a proof`];
    if (reason.isLacking) return undefined;
    const others = disagreeing(words, features);
    return others.length === 0
        ? undefined
        : [at, `is "na" for "${words}", but ${others.join(', ')}`];
}

/** What is wrong with one feature's `na`. An older record's `na` on the 66 keeps its own words. */
export function notInGameProblems(def: FullFeatureDef, answers: NotInGameAnswers): Problem[] {
    const { features, list } = answers;
    if (features[def.id]?.state !== 'na') return [];
    const isMapless = def.group === 'map' && hasNoMap(features);
    const part = isMapless ? undefined : partProblem(def, features);
    if (part !== undefined) return [[['features', def.id], part]];
    const held = isHeldToFullList(def.id, list) ? heldProblem(def, answers) : undefined;
    return held === undefined ? [] : [held];
}
