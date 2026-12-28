import type { JobStatus, PluginView } from '@gameslate/sdk';

/* What GameSlate is busy with, as the cog's bar and Settings' first row say it (NOTICE-01 to 10).
 * The PC lists one job, a map build of any game (GET /api/plugins). */

export interface Busy {
    /** the job as the PC sent it */
    job: JobStatus;
    gameTitle: string;
    /** the plugin whose page opens, or null when no loaded plugin offers the game */
    pluginId: string | null;
    /** how far on, 0 to 1; null while the parts are not counted yet (NOTICE-04) */
    fraction: number | null;
}

/** The job as busy: running, or done for the moment it fills; failed and cancelled are not. */
export function busyOf(
    job: JobStatus | null | undefined,
    plugins: readonly PluginView[] | undefined,
): Busy | null {
    if (!job || (job.state !== 'running' && job.state !== 'done')) return null;
    const owner = plugins?.find(p => p.games.some(g => g.id === job.gameId));
    const fraction =
        job.state === 'done' ? 1 : job.total > 0 ? Math.min(1, job.done / job.total) : null;
    return {
        job,
        gameTitle: owner?.games.find(g => g.id === job.gameId)?.title ?? job.gameId,
        pluginId: owner?.id ?? null,
        fraction,
    };
}

/** The row's two lines (NOTICE-07). */
export function busyWords(b: Busy): { title: string; detail: string } {
    const { job } = b;
    const title = `Building maps for ${b.gameTitle}`;
    if (job.total === 0) return { title, detail: 'Getting the files ready' };
    const count = `${job.done} of ${job.total}`;
    if (!job.gentle) return { title, detail: count };
    return { title, detail: `${count}, slowly while you play${job.resting ? ', resting' : ''}` };
}

/** The cog's name: busy beside how many wait (NOTICE-10). */
export function cogName(busy: boolean, waiting: number): string {
    const parts = [
        'Settings',
        ...(busy ? ['busy'] : []),
        ...(waiting > 0 ? [`${waiting} waiting on you`] : []),
    ];
    return parts.join(', ');
}
