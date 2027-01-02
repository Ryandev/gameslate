import type { InspectedPlugin } from '@mabelguide/sdk/host';
import type { Candidate, LoadOptions } from './loader.js';
import { releasePinned } from './release-pin.js';

/* the note `inspectPlugin` makes when `testedWith` doesn't list the core (packages/sdk host/inspect.ts) */
const NOT_TESTED_WITH = / wasn't tested with core /;

/** Says what an open warned of, in the log, for a plugin opened here or on a thread. PLUGINS-50: a plugin this release
 * pins was shipped with this core, so "wasn't tested with core" says nothing the player or the maintainer can act on;
 * any other warning stays. */
export function withWarnings(
    inspected: InspectedPlugin,
    candidate: Candidate,
    opts: Pick<LoadOptions, 'log' | 'known'>,
): InspectedPlugin {
    const shipped = releasePinned(candidate.manifest, opts.known);
    for (const warning of inspected.warnings.filter(
        warning => !(shipped && NOT_TESTED_WITH.test(warning)),
    ))
        opts.log(`[plugins] ${warning}`);
    return inspected;
}
