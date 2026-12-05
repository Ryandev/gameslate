import { useEffect, useState } from 'react';
import type { JobStatus, PluginView } from '@gameslate/sdk';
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

function GameMaps(props: {
    game: PluginView['games'][number];
    job: JobStatus | null;
    api: PluginsApi;
}) {
    const { game, job, api } = props;
    const busy = job?.state === 'running';
    const ours = job?.gameId === game.id ? job : null;
    const buildingThis = busy && ours !== null;
    return (
        <div className="plugin-game">
            <div className="sec-kicker">
                <span>{game.title}: maps from your game files</span>
            </div>
            {game.sources.length === 0 && (
                <p className="plugin-job-note">
                    No game files found in the usual places. Build them on the PC with{' '}
                    <code>gameslate extract-assets {game.id} --input-dir &lt;folder&gt;</code>.
                </p>
            )}
            {game.sources.map(source => (
                <div key={source.folder} className="plugin-source">
                    <div className="plugin-source-text">
                        <span>{source.label}</span>
                        <span className="plugin-source-folder">{source.folder}</span>
                    </div>
                    {!buildingThis && (
                        <button
                            type="button"
                            className="spot-action-btn primary"
                            disabled={busy}
                            onClick={() => void api.startJob(game.id, source.folder)}
                        >
                            {ours?.state === 'done' ? 'Rebuild' : 'Build maps'}
                        </button>
                    )}
                </div>
            ))}
            {ours && <JobProgress job={ours} onCancel={() => void api.cancelJob()} />}
        </div>
    );
}

function PluginBlock(props: {
    plugin: PluginView;
    job: JobStatus | null;
    api: PluginsApi;
    installError: string | null;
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
        ? plugin.games.filter(g => g.sources.length > 0 || job?.gameId === g.id)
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
                    <GameMaps key={game.id} game={game} job={job} api={api} />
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
    return (
        <div className="settings-section">
            <div className="sec-kicker">
                <span>Plugins</span>
            </div>
            {error && <p className="plugin-job-note is-error">{error}</p>}
            {!data && !error && <p className="plugin-job-note">Loading…</p>}
            {data?.plugins.length === 0 && <p className="plugin-job-note">No plugins installed.</p>}
            {data?.installError && <p className="plugin-job-note is-error">{data.installError}</p>}
            {data?.plugins.map(p => (
                <PluginBlock
                    key={p.id}
                    plugin={p}
                    job={data.job}
                    api={props.api}
                    installError={data.installError}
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
