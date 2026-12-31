/*
 * What the demo's checks met, by the part that met it (DEMO-72, REMOTE-38). A check that never met its
 * subject in any game fails the run, so each check says here what it met. It is kept per part because a
 * part cut off by a lost connection counts for nothing: a resumed run judges "met" over the parts it
 * kept and the ones it ran.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const part = new AsyncLocalStorage();
/* what was met outside every part: it counts for this run and is never carried to another */
const NO_PART = undefined;
const met = new Map();

/** Runs `work` as part `name`: what its checks meet, and what fails, is that part's. */
export const inPart = (name, work) => part.run(name, work);

/** The part now running, or undefined outside every part. */
export const currentPart = () => part.getStore() ?? NO_PART;

function add(name, pair) {
    const known = met.get(name) ?? new Set();
    known.add(JSON.stringify(pair));
    met.set(name, known);
}

/** Says that `check` met `what` (a game, an engine at a size; nothing when it met anything at all). */
export const reach = (check, what = '') => add(currentPart(), [check, what]);

/** What part `name` met, as `[check, what]` pairs, for the run's record. */
export const reachOf = name => [...(met.get(name) ?? [])].map(pair => JSON.parse(pair));

/** Takes in what a kept part met in the run before. */
export function keepReach(name, pairs) {
    for (const pair of pairs) add(name, pair);
}

/** Everything `check` met, over every part of this run and those kept. */
export function reachedBy(check) {
    const whats = [...met.keys()].flatMap(reachOf).filter(([by]) => by === check);
    return new Set(whats.map(([, what]) => what));
}
