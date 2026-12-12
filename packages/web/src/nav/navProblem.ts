import { NavGraphsUnfit } from './navMap.js';

/*
 * What the player hears when a place's walk graphs can't be used (MAP-14), in the UI's words and
 * naming floors as the floor buttons do; the ids and link numbers go to the log.
 */

/** Why one floor's walk graph didn't load: not built, not a graph, or the PC didn't answer. */
export class NavFetchFailed extends Error {
    constructor(
        readonly layer: string,
        readonly reason: 'missing' | 'unreadable' | 'unreachable',
        detail: string,
    ) {
        super(`floor "${layer}"'s walk graph: ${detail}`);
        this.name = 'NavFetchFailed';
    }
}

export interface NavProblem {
    text: string;
    /** the PC didn't answer: trying again may work, rebuilding wouldn't help */
    retryable: boolean;
}

const rebuild = (detail: string): NavProblem => ({
    text: `Walking routes are off on this map: ${detail}. Rebuild the maps in the cog (⚙).`,
    retryable: false,
});

/** The problem a failed load means to the player; throws an error that isn't one of these. */
export function navProblemOf(e: unknown, floorName: (layerId: string) => string): NavProblem {
    if (e instanceof NavGraphsUnfit) {
        const [first] = e.faults;
        if (!first) throw e;
        const where = first.kind === 'no-floor' ? 'a floor' : 'a room';
        return rebuild(
            `the walk data for ${floorName(first.layer)} leads to ${where} that isn't there`,
        );
    }
    if (!(e instanceof NavFetchFailed)) throw e;
    const of = `the walk data for ${floorName(e.layer)}`;
    switch (e.reason) {
        case 'missing':
            return rebuild(`${of} is missing`);
        case 'unreadable':
            return rebuild(`${of} can't be read`);
        case 'unreachable':
            return {
                text: `Walking routes are off on this map until the PC answers: ${of} couldn't be loaded.`,
                retryable: true,
            };
    }
}
