import type { JobStatus, PluginView } from '@mabelguide/sdk';
import { busyOf, busyWords } from '../settings/busy.js';
import { BusyBar } from './BusyRow.js';
import { jobSummary } from './PluginGameMaps.js';

/* The job under the plugin's name and state (NOTICE-08): what it is building, how far, a bar: words, no
 * button (SETTINGS-590; a build is stopped on the game's page, SETTINGS-376). It is where the old lower bar, "Building…" button and
 * its live line were. */

/** The build running for one of this plugin's games, or null. */
export const jobOf = (plugin: PluginView, job: JobStatus | null): JobStatus | null =>
    job?.state === 'running' && plugin.games.some(g => g.id === job.gameId) ? job : null;

export function PluginJob(props: { plugin: PluginView; job: JobStatus | null }) {
    const running = jobOf(props.plugin, props.job);
    const busy = running && busyOf(running, [props.plugin]);
    if (!busy) return null;
    const { title, detail } = busyWords(busy);
    return (
        <div className="plugin-busy" aria-live="off">
            <p className="plugin-busy-line">
                <span className="settings-row-title">{title}</span>
                <span className="plugin-row-line">{detail}</span>
                {/* the part being built, or that it rests (MAP-320, 321) */}
                <span className="plugin-row-line">{jobSummary(running)}</span>
            </p>
            <BusyBar busy={busy} label={title} detail={detail} />
        </div>
    );
}
