import { useContext } from 'react';
import type { JobStatus, MapsBuilder, MapsBuilt, PluginView } from '@gameslate/sdk';
import { NotFoundNote } from './NotFoundNote.js';
import { GameNotes, InputHints, lastBuildFailed } from './GameMapsNotes.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { usePcOs } from '../hooks/usePcOs.js';
import { mapsAreOlder, olderMapsNote } from '../map/mapsCode.js';
import { FoundFolder, isRow, SourceRow, type BuildStarts } from './PluginBuilds.js';
import { MayChange } from './PluginFiles.js';
import { buildFailureWhy, failureAfterWhy } from '../banners/buildFailure.js';

/*
 * A game's maps on its plugin's page (SETTINGS-316): whether they are built, the folders found on
 * the PC, and the running job.
 */

const FINISHED_LABEL = { done: 'Done', failed: 'Failed', cancelled: 'Cancelled' } as const;

/** One line for a job: progress while running, then what it built (or that all was up to date). */
export function jobSummary(job: JobStatus): string {
    if (job.state === 'running') {
        /* MAP-321: a rest names no part, not even the one that finished last */
        const now = job.resting
            ? 'resting'
            : job.building?.length
              ? job.building.join(', ')
              : job.current;
        if (job.gentle) {
            const slow = `Building slowly while you play: ${job.done} of ${job.total || '…'}`;
            return now ? `${slow} · ${now}` : slow;
        }
        return `Building ${job.done} of ${job.total || '…'}${now ? `: ${now}` : ''}`;
    }
    if (job.state === 'done' && job.built === 0 && job.failed === 0 && job.upToDate > 0) {
        return 'Up to date';
    }
    const upToDate = job.upToDate > 0 ? `, ${job.upToDate} up to date` : '';
    return `${FINISHED_LABEL[job.state]}: ${job.built} built${upToDate}, ${job.failed} failed`;
}

function JobProgress(props: { job: JobStatus; onCancel: () => void }) {
    const mayChange = useContext(MayChange);
    const { job } = props;
    const pct = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;
    const finished = job.state !== 'running';
    return (
        <div className="plugin-job" aria-live="polite">
            <div className="plugin-job-line">
                <span>{jobSummary(job)}</span>
                {!finished && mayChange && (
                    <button type="button" className="text-link-btn" onClick={props.onCancel}>
                        Cancel
                    </button>
                )}
            </div>
            {!finished && (
                <div
                    className="plugin-job-bar"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                >
                    <span style={{ width: `${pct}%` }} />
                </div>
            )}
            {job.state === 'failed' && (
                <p className="plugin-job-note is-error">
                    The last build failed: {buildFailureWhy(job)}
                    {failureAfterWhy(job)}
                </p>
            )}
            {job.error && job.state !== 'failed' && (
                <p className="plugin-job-note is-error">{job.error}</p>
            )}
            {[...job.notes, ...job.failures.map(f => `${f.label}: ${f.error}`)].map(note => (
                <p key={note} className="plugin-job-note">
                    {note}
                </p>
            ))}
        </div>
    );
}

type Game = PluginView['games'][number];

/** Formats with the device's locale and time zone; tests pin both. */
export function mapsStatus(
    maps: MapsBuilt,
    zone: { locale?: string; timeZone?: string } = {},
): string {
    switch (maps.state) {
        case 'built': {
            const format = new Intl.DateTimeFormat(zone.locale, {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: zone.timeZone,
            });
            return `Maps built ${format.format(new Date(maps.at))}`;
        }
        case 'none':
            return 'No maps built yet';
        case 'unknown':
            return `Can't tell whether maps are built: ${maps.reason}`;
    }
}

/* the games with a row: a folder to build from, a running build, or maps to say something about
 * with no folder found (older, or unreadable: SETTINGS-45), whose row then says how to build */
export const shownGames = (plugin: PluginView, job: JobStatus | null) =>
    plugin.games
        .filter(
            g =>
                g.sources.length > 0 ||
                g.unoffered.length > 0 ||
                g.found != null ||
                (g.lookedFor?.length ?? 0) > 0 ||
                job?.gameId === g.id ||
                g.maps.state === 'unknown' ||
                lastBuildFailed(g.maps) ||
                mapsAreOlder(g.maps),
        )
        .sort((a, b) => a.title.localeCompare(b.title));

export const installedOf = (p: PluginView): MapsBuilder => ({
    pluginId: p.id,
    name: p.name,
    version: p.version,
});

/* FIRSTRUN-33: a Windows install has no `gameslate` command to offer */
function ExtractCommand({ gameId }: { gameId: string }) {
    if (usePcOs(true)?.pcOs === 'windows') return null;
    return (
        <p className="plugin-job-note">
            {/* a command, in the body font (THEME-06: monospace is for versions and paths), unquoted so it copies whole */}
            Or build them on the PC with: gameslate extract-assets {gameId} --input-dir
            &lt;folder&gt;
        </p>
    );
}

export function GameMaps(props: {
    game: Game;
    /** the game's plugin as installed, to name beside the version that built its maps */
    installed: MapsBuilder;
    job: JobStatus | null;
    builds: BuildStarts;
    api: PluginsApi;
    /** the plugin's files, asked about before a build while any isn't accepted (FILES-09) */
    files: PluginView['files'];
    pluginId: string;
}) {
    const { game, job, builds, api, files } = props;
    const mayChange = useContext(MayChange);
    const older = olderMapsNote(game.maps, props.installed);
    const ours = job?.gameId === game.id ? job : null;
    const running = job?.state === 'running';
    /* what each folder should hold, once per input rather than on every folder row */
    const hints = [...new Set(game.sources.map(s => s.label))];
    return (
        <div className="plugin-game">
            <div className="sec-kicker">
                <span>{game.title}</span>
            </div>
            <InputHints hints={hints} />
            <p className={`plugin-job-note${game.maps.state === 'unknown' ? ' is-error' : ''}`}>
                {mapsStatus(game.maps)}
            </p>
            {/* SETTINGS-45: other asset code built them */}
            {older && <p className="plugin-job-note is-error">{older}</p>}
            {/* SETTINGS-141: the record's word, so it outlives a restart; this game's failed job
             * on screen says it with its reason (another game's doesn't count: `ours`) */}
            <GameNotes game={game} job={ours} pluginId={props.pluginId} api={api} />
            {game.unoffered.map(u => (
                /* SETTINGS-43: found, but it leads outside the game folders */
                <p key={u.folder} className="plugin-job-note is-error">
                    Not offered: {u.reason}
                </p>
            ))}
            {/* while no folder is offered to any game (FILES-19) the section says why, once */}
            {game.sources.length === 0 && !api.data?.foldersError && !(mayChange && game.found) && (
                <>
                    <NotFoundNote lookedFor={game.lookedFor ?? []} />
                    <ExtractCommand gameId={game.id} />
                </>
            )}
            {mayChange && game.found && (
                <FoundFolder
                    game={game}
                    found={game.found}
                    files={files}
                    answer={(id, use) => api.answerFolder(game.id, id, use)}
                />
            )}
            {game.sources.map(({ folder, shown, blocked }) => (
                <SourceRow
                    key={folder}
                    folder={folder}
                    shown={shown}
                    blocked={blocked}
                    onBlock={b => void api.blockFolder(folder, b)}
                    game={game}
                    several={game.sources.length > 1}
                    working={
                        isRow(builds.starting, game.id, folder) ||
                        (running && ours?.folder === folder)
                    }
                    builds={builds}
                    running={running}
                    files={files}
                    accept={grants => api.acceptFiles(props.pluginId, grants)}
                />
            ))}
            {ours && <JobProgress job={ours} onCancel={() => void api.cancelJob()} />}
        </div>
    );
}
