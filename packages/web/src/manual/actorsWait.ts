import type { JobStatus, ServedPackData } from '@mabelguide/sdk';
import type { Extraction } from '../session/registryData.js';
import type { ActorNotes } from '../notes/actorNotes.js';
import { busyWords } from '../settings/busy.js';

/** What a pack's Enemies list waits on when the maps are not built (REFMAN-53, REFMAN-54): the
 * sentence of REFMAN-52, or the cog's own words for the build that runs now. */
export type ActorsWait =
    { kind: 'not-built' } | { kind: 'building'; title: string; detail: string };

/** Whether an actor list is waiting on the maps, and for what. Null for a pack with no such list,
 * a game whose maps the PC does not build, a built file (even one with nobody in it: "No enemies
 * yet." stays) and a state not known (`unknown` is not "not built"). `job` is this game's running
 * build, if any. */
export function actorsWaitOf(facts: {
    pack: Pick<ServedPackData, 'buildsAssets' | 'title' | 'catalogue'>;
    actorNotes: ActorNotes | null;
    extraction: Extraction;
    job: JobStatus | null;
}): ActorsWait | null {
    const { pack, job } = facts;
    if (!pack.catalogue.actorNotes?.reference || !pack.buildsAssets || facts.actorNotes !== null)
        return null;
    if (job?.state === 'running') {
        const words = busyWords({ job, gameTitle: pack.title, pluginId: null, fraction: null });
        return { kind: 'building', ...words };
    }
    return facts.extraction === 'not-built' ? { kind: 'not-built' } : null;
}
