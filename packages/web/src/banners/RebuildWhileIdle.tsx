import type { AppModel } from '../hooks/useAppModel.js';
import { useMapsJob } from '../hooks/useMapsJob.js';
import { RebuildStripSlot } from './RebuildStrip.js';

/** The rebuild strip, except while a build of this game runs: that is the cog's bar and Settings'
 * first row now (NOTICE-01, 07), and the strip waits (SHELL-54). */
export function RebuildWhileIdle({
    m,
    mayChange,
}: {
    m: Pick<AppModel, 'gameId' | 'pack' | 'mapsOlderBy' | 'mapsOlderVersion' | 'shell'>;
    mayChange: boolean;
}) {
    const job = useMapsJob(m.gameId, m.pack?.buildsAssets === true);
    /* only a RUNNING build: a failed one has no bar and the strip's offer is still true (Needs you
     * says why it failed) */
    if (job?.state === 'running') return null;
    return <RebuildStripSlot m={m} mayChange={mayChange} />;
}
