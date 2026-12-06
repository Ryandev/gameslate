import { useEffect, useState } from 'react';
import type { JobStatus, MapsBuilt, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { OptionToggle } from './PanelChrome.js';
import { AddPlugin, InstalledControls } from './PluginInstall.js';

/*
 * The cog's Plugins section: one collapsible block per installed plugin, with its feature switches
 * and, for games it can build maps for, the folders found on the PC and the running job. Plugins
 * added by URL show their source, updates and removal; presets can be hidden (PluginInstall.tsx).
 */

const FINISHED_LABEL = { done: 'Done', failed: 'Failed', cancelled: 'Cancelled' } as const;

/** One line for a job: progress while running, then what it built (or that all was up to date). */
export function jobSummary(job: JobStatus): string {
    if (job.state === 'running') {
        const now = job.building?.length ? job.building.join(', ') : job.current;
        return `Building ${job.done} of ${job.total || '…'}${now ? `: ${now}` : ''}`;
    }
    if (job.state === 'done' && job.built === 0 && job.failed === 0 && job.upToDate > 0) {
        return 'Up to date';
    }
    const upToDate = job.upToDate > 0 ? `, ${job.upToDate} up to date` : '';
    return `${FINISHED_LABEL[job.state]}: ${job.built} built${upToDate}, ${job.failed} failed`;
}

function JobProgress(props: { job: JobStatus; onCancel: () => void }) {
    const { job } = props;
    const pct = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;
    const finished = job.state !== 'running';
    return (
        <div className="plugin-job" aria-live="polite">
            <div className="plugin-job-line">
                <span>{jobSummary(job)}</span>
                {!finished && (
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
            {job.error && <p className="plugin-job-note is-error">{job.error}</p>}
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

/* unknown is neither built nor not: its button claims neither */
const BUILD_LABEL = {
    built: 'Rebuild maps',
    none: 'Build maps',
    unknown: 'Build maps now',
} as const;

/** One folder's row of one game: folders can be shared between games. */
type Row = { gameId: string; folder: string };
const isRow = (r: Row | null, gameId: string, folder: string) =>
    r !== null && r.gameId === gameId && r.folder === folder;

/** Build taps across the whole section: one start at a time, its refusal shown at its row. */
interface BuildStarts {
    paired: boolean;
    /** the row whose start request is waiting for the daemon: feedback at once */
    starting: Row | null;
    failed: (Row & { error: string }) | null;
    build: (gameId: string, folder: string) => void;
}

function useBuildStarts(api: PluginsApi): BuildStarts {
    const [starting, setStarting] = useState<Row | null>(null);
    const [failed, setFailed] = useState<BuildStarts['failed']>(null);
    const paired = api.data?.paired ?? false;
    const job = api.data?.job;
    const jobKey = job ? `${job.id}:${job.state}` : null;
    /* a refusal is stale once the screen is paired or the job it ran into changes */
    useEffect(() => setFailed(null), [paired, jobKey]);
    const build = (gameId: string, folder: string) => {
        setStarting({ gameId, folder });
        setFailed(null);
        api.startJob(gameId, folder).then(
            () => setStarting(null),
            (e: unknown) => {
                setStarting(null);
                setFailed({ gameId, folder, error: e instanceof Error ? e.message : String(e) });
            },
        );
    };
    return { paired, starting, failed, build };
}

function BuildButton(props: {
    game: Game;
    paired: boolean;
    /** this row's build is starting or running */
    working: boolean;
    /** a build is starting or running elsewhere */
    blocked: boolean;
    onBuild: () => void;
}) {
    if (props.working) {
        return (
            <button type="button" className="spot-action-btn primary" disabled aria-busy="true">
                <span className="btn-spinner" aria-hidden="true" />
                Building…
            </button>
        );
    }
    return (
        <button
            type="button"
            className="spot-action-btn primary"
            disabled={props.blocked || !props.paired}
            onClick={props.onBuild}
        >
            {props.paired ? BUILD_LABEL[props.game.maps.state] : 'Pair this screen to build'}
        </button>
    );
}

function GameMaps(props: {
    game: Game;
    job: JobStatus | null;
    builds: BuildStarts;
    api: PluginsApi;
}) {
    const { game, job, builds, api } = props;
    const ours = job?.gameId === game.id ? job : null;
    const running = job?.state === 'running';
    /* what each folder should hold, once per input rather than on every folder row */
    const hints = [...new Set(game.sources.map(s => s.label))];
    return (
        <div className="plugin-game">
            <div className="sec-kicker">
                <span>{game.title}</span>
            </div>
            {hints.map(hint => (
                <p key={hint} className="plugin-job-note plugin-input-hint">
                    {hint}
                </p>
            ))}
            <p className={`plugin-job-note${game.maps.state === 'unknown' ? ' is-error' : ''}`}>
                {mapsStatus(game.maps)}
            </p>
            {game.sources.length === 0 && (
                <p className="plugin-job-note">
                    No game files found in the usual places. Build them on the PC with{' '}
                    <code>gameslate extract-assets {game.id} --input-dir &lt;folder&gt;</code>.
                </p>
            )}
            {game.sources.map(({ folder }) => (
                <div key={folder} className="plugin-source-row">
                    <div className="plugin-source">
                        <span className="plugin-source-folder">{folder}</span>
                        <BuildButton
                            game={game}
                            paired={builds.paired}
                            working={
                                isRow(builds.starting, game.id, folder) ||
                                (running && ours?.folder === folder)
                            }
                            blocked={builds.starting !== null || running}
                            onBuild={() => builds.build(game.id, folder)}
                        />
                    </div>
                    {builds.failed && isRow(builds.failed, game.id, folder) && (
                        <p className="plugin-job-note is-error" role="alert">
                            {builds.failed.error}
                        </p>
                    )}
                </div>
            ))}
            {ours && <JobProgress job={ours} onCancel={() => void api.cancelJob()} />}
        </div>
    );
}

/** The pairing steps, shown up front: each address (IP or .local name) is paired on its own. */
function NotPaired() {
    return (
        <p className="plugin-job-note is-error" role="status">
            This screen isn&apos;t paired, so it can&apos;t build maps or change plugins. On the PC,
            run <code>gameslate pair</code> and open the link it prints on this screen. Each address
            is paired separately: this page is {window.location.host}.
        </p>
    );
}

function PluginBlock(props: {
    plugin: PluginView;
    job: JobStatus | null;
    api: PluginsApi;
    installError: string | null;
    builds: BuildStarts;
}) {
    const { plugin, job, api, installError } = props;
    const { live, assets } = plugin.features;
    /* opens when one of its games starts a job; only the player closes it (the result stays) */
    const [open, setOpen] = useState(false);
    const running = job?.state === 'running' && plugin.games.some(g => g.id === job.gameId);
    useEffect(() => {
        if (running) setOpen(true);
    }, [running]);
    const games = assets.on
        ? plugin.games
              .filter(g => g.sources.length > 0 || job?.gameId === g.id)
              .sort((a, b) => a.title.localeCompare(b.title))
        : [];
    return (
        <details className="plugin-block" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
            <summary>
                <span className="plugin-name">{plugin.name}</span>
                <span className="plugin-version">
                    {plugin.version}
                    {plugin.untested ? ' · not tested with this version' : ''}
                    {plugin.installed?.update ? ' · update available' : ''}
                </span>
            </summary>
            <div className="plugin-body">
                {live.available && (
                    <OptionToggle
                        label="Read the live game (position, items, progress)"
                        checked={live.on}
                        onToggle={() => void api.setFeature(plugin.id, 'live', !live.on)}
                    />
                )}
                {assets.available && (
                    <OptionToggle
                        label="Build maps from your game files"
                        checked={assets.on}
                        onToggle={() => void api.setFeature(plugin.id, 'assets', !assets.on)}
                    />
                )}
                {live.available && !live.on && (
                    <p className="plugin-job-note">Takes effect the next time the game starts.</p>
                )}
                {games.map(game => (
                    <GameMaps key={game.id} game={game} job={job} builds={props.builds} api={api} />
                ))}
                {/* with the install record damaged, whether this is a preset is unknown */}
                {installError ? null : plugin.installed ? (
                    <InstalledControls id={plugin.id} info={plugin.installed} api={api} />
                ) : (
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => void api.setHidden(plugin.id, true)}
                    >
                        Hide (built in)
                    </button>
                )}
            </div>
        </details>
    );
}

export function PluginsSection(props: { api: PluginsApi }) {
    const { data, error } = props.api;
    const builds = useBuildStarts(props.api);
    return (
        <div className="settings-section">
            <div className="sec-kicker">
                <span>Plugins</span>
            </div>
            {error && <p className="plugin-job-note is-error">{error}</p>}
            {!data && !error && <p className="plugin-job-note">Loading…</p>}
            {data?.plugins.length === 0 && <p className="plugin-job-note">No plugins installed.</p>}
            {data?.installError && <p className="plugin-job-note is-error">{data.installError}</p>}
            {data && !data.paired && <NotPaired />}
            {data?.plugins.map(p => (
                <PluginBlock
                    key={p.id}
                    plugin={p}
                    job={data.job}
                    api={props.api}
                    installError={data.installError}
                    builds={builds}
                />
            ))}
            {data?.hidden.map(h => (
                <div key={h.id} className="plugin-job-line">
                    <span className="plugin-job-note">
                        Hidden: {h.name} {h.version}
                    </span>
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => void props.api.setHidden(h.id, false)}
                    >
                        Show
                    </button>
                </div>
            ))}
            {data?.refused.map((r, i) => (
                /* two folders may share a name: the list has no other key */
                <p key={i} className="plugin-job-note is-error">
                    Not loaded: {r.name}
                    {r.version ? ` ${r.version}` : ''}: {r.reason}
                </p>
            ))}
            {data && !data.installError && <AddPlugin api={props.api} />}
        </div>
    );
}
