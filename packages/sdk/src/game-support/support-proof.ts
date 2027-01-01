import { guard } from '../guard.js';
import { FEATURE_LIST, type FeatureValue } from './support-features.js';
import { COUNTED_FROM_PACK } from './full-count/counted-ids.js';
import { findFullFeature } from './full-list/full-list.js';
import type { FeatureEntryRecord } from './support-features-schema.js';
import type { SupportFile } from './support-file-schema.js';
import type { Proof } from './support-proof-schema.js';
import { pictureProblem, playerTextProblem } from './support-text.js';

/*
 * The mark a feature reads once its proof is looked at (docs/specs/game-support.md, SUPPORT-33
 * to SUPPORT-37). Pure: what the repo's tests say comes in through `ProofChecks.readTest`.
 * The score does not call this (SUPPORT-34); `applyProofs` is for the caller that has the check on.
 */

/** What the repo's tests say of one named test. */
export interface TestLookup {
    exists: boolean;
    skipped: boolean;
    /** the game the test belongs to; undefined when it belongs to none */
    game: string | undefined;
    /** it runs only with the player's own disc, so its last pass is recorded in the proof */
    needsPlayersDisc: boolean;
}

export interface ProofChecks {
    gameId: string;
    /** today, YYYY-MM-DD: a proof dated after it holds nothing */
    today: string;
    readTest(file: string, name: string): TestLookup;
    /** the plugin version in which what the feature rests on last changed; undefined: never since the first release */
    lastChangeVersion(id: string): string | undefined;
}

export interface MarkedFeature {
    state: FeatureValue;
    /** why a `yes` or `partial` reads `no` */
    why?: string;
}

const parseVersion = (text: string): number[] => {
    const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
    guard(parts, `"${text}" is not a version written x.y.z`);
    return parts.slice(1).map(Number);
};

/** True when `version` is older than `than`, comparing each number in turn. */
function isOlder(version: string, than: string): boolean {
    const [a, b] = [parseVersion(version), parseVersion(than)];
    for (let i = 0; i < 3; i++) {
        const [x, y] = [a[i] ?? 0, b[i] ?? 0];
        if (x !== y) return x < y;
    }
    return false;
}

const no = (why: string): MarkedFeature => ({ state: 'no', why });
const kept = (state: FeatureValue): MarkedFeature => ({ state });

function markTest(
    id: string,
    proof: Extract<Proof, { kind: 'test' }>,
    checks: ProofChecks,
): string | undefined {
    const test = checks.readTest(proof.file, proof.name);
    if (!test.exists) return `the test "${proof.name}" is not found in ${proof.file}`;
    if (test.skipped) return `the test "${proof.name}" is skipped`;
    if (test.game !== checks.gameId) return `the test "${proof.name}" belongs to another game`;
    if (!test.needsPlayersDisc) return undefined;
    const ran = proof.ranWithPlayersDisc;
    if (ran === undefined) return "the test needs the player's disc and has no recorded pass";
    if (ran.date > checks.today) return 'the recorded disc pass is dated after today';
    const changed = checks.lastChangeVersion(id);
    return changed !== undefined && isOlder(ran.pluginVersion, changed)
        ? `the disc pass was on ${ran.pluginVersion}, older than the change in ${changed}`
        : undefined;
}

function markLook(
    id: string,
    proof: Extract<Proof, { kind: 'look' }>,
    checks: ProofChecks,
): string | undefined {
    if (proof.date > checks.today) return 'the look is dated after today';
    for (const text of [proof.on.point, proof.on.device, proof.by]) {
        const problem = playerTextProblem(text) ?? pictureProblem(text);
        if (problem !== undefined) return `the look's words are read by players: ${problem}`;
    }
    const changed = checks.lastChangeVersion(id);
    return changed !== undefined && isOlder(proof.pluginVersion, changed)
        ? `the look was on ${proof.pluginVersion}, older than the change in ${changed}`
        : undefined;
}

/* what the pack alone shows, by the 66's own word or by the full list's count */
const SHOWN_BY_PACK: ReadonlySet<string> = new Set([
    ...FEATURE_LIST.filter(f => f.readFromPack).map(f => f.id),
    ...COUNTED_FROM_PACK.filter(id => !FEATURE_LIST.some(f => f.id === id)),
]);

/** The mark a feature reads with its proof looked at: a `yes` or `partial` that code can't count
 * and has no holding proof reads `no`, and so does a `na` whose proof doesn't hold. What the app gives every game, and what the pack shows, need none. */
export function markWithProof(
    id: string,
    entry: FeatureEntryRecord,
    checks: ProofChecks,
): MarkedFeature {
    const def = findFullFeature(id);
    guard(def !== undefined, `"${id}" is not a feature of the list`);
    const proof = entry.proof;
    if (entry.state === 'no' || (entry.state === 'na' && proof === undefined))
        return kept(entry.state);
    if (def.count.kind === 'app' || SHOWN_BY_PACK.has(id)) return kept(entry.state);
    if (proof === undefined) return no('no proof');
    const problem =
        proof.kind === 'test' ? markTest(id, proof, checks) : markLook(id, proof, checks);
    return problem === undefined ? kept(entry.state) : no(problem);
}

/** The record with every mark as `markWithProof` gives it, for the stars of a repo that has the check on. */
export function applyProofs(file: SupportFile, checks: ProofChecks): SupportFile {
    return {
        ...file,
        features: Object.fromEntries(
            Object.entries(file.features).map(([id, entry]) => [
                id,
                { ...entry, state: markWithProof(id, entry, checks).state },
            ]),
        ),
    };
}
