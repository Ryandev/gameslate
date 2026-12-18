import { createContext, useContext, useEffect, useState } from 'react';
import type { JobStatus, MapsBuilder, MapsBuilt, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { mapsAreOlder, olderMapsNote } from '../mapsCode.js';
import { OptionToggle } from './PanelChrome.js';
import { CreditsDropdown } from './PluginCredits.js';
import { AddPlugin, InstalledControls } from './PluginInstall.js';
import { UNPAIRED_NOTE } from './PairingSection.js';

/*
 * Settings' Plugins section: a card per installed plugin, one open at a time, with its feature switches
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

/* Whether this page may change plugins and build maps (PAIRING-16, 17): a page that may not is
 * offered no button the PC would refuse. */
const MayChange = createContext(false);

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
    /** the row whose start request is waiting for the daemon: feedback at once */
    starting: Row | null;
    failed: (Row & { error: string }) | null;
    build: (gameId: string, folder: string) => void;
}

function useBuildStarts(api: PluginsApi): BuildStarts {
    const [starting, setStarting] = useState<Row | null>(null);
    const [failed, setFailed] = useState<BuildStarts['failed']>(null);
    const job = api.data?.job;
    const jobKey = job ? `${job.id}:${job.state}` : null;
    /* a refusal is stale once the job it ran into changes */
    useEffect(() => setFailed(null), [jobKey]);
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
    return { starting, failed, build };
}

function BuildButton(props: {
    game: Game;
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
            disabled={props.blocked}
            onClick={props.onBuild}
        >
            {BUILD_LABEL[props.game.maps.state]}
        </button>
    );
}

/* the games with a row: a folder to build from, a running build, or maps to say something about
 * with no folder found (older, or unreadable: SETTINGS-45), whose row then says how to build */
const shownGames = (plugin: PluginView, job: JobStatus | null) =>
    plugin.games
        .filter(
            g =>
                g.sources.length > 0 ||
                g.unoffered.length > 0 ||
                job?.gameId === g.id ||
                g.maps.state === 'unknown' ||
                mapsAreOlder(g.maps),
        )
        .sort((a, b) => a.title.localeCompare(b.title));

const installedOf = (p: PluginView): MapsBuilder => ({
    pluginId: p.id,
    name: p.name,
    version: p.version,
});

function GameMaps(props: {
    game: Game;
    /** the game's plugin as installed, to name beside the version that built its maps */
    installed: MapsBuilder;
    job: JobStatus | null;
    builds: BuildStarts;
    api: PluginsApi;
}) {
    const { game, job, builds, api } = props;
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
            {hints.map(hint => (
                <p key={hint} className="plugin-job-note plugin-input-hint">
                    {hint}
                </p>
            ))}
            <p className={`plugin-job-note${game.maps.state === 'unknown' ? ' is-error' : ''}`}>
                {mapsStatus(game.maps)}
            </p>
            {/* SETTINGS-45: other asset code built them */}
            {older && <p className="plugin-job-note is-error">{older}</p>}
            {game.unoffered.map(u => (
                /* SETTINGS-43: found, but it leads outside the game folders */
                <p key={u.folder} className="plugin-job-note is-error">
                    Not offered: {u.reason}
                </p>
            ))}
            {game.sources.length === 0 && (
                <p className="plugin-job-note">
                    {/* a command, in the body font (THEME-06: monospace is for versions and paths), unquoted so it copies whole */}
                    No game files found in the usual places. Build them on the PC with: gameslate
                    extract-assets {game.id} --input-dir &lt;folder&gt;
                </p>
            )}
            {game.sources.map(({ folder }) => (
                <div key={folder} className="plugin-source-row">
                    <div className="plugin-source">
                        {/* a folder is named only when there are several to tell apart */}
                        {game.sources.length > 1 && (
                            <span className="plugin-source-folder">{folder}</span>
                        )}
                        {mayChange && (
                            <BuildButton
                                game={game}
                                working={
                                    isRow(builds.starting, game.id, folder) ||
                                    (running && ours?.folder === folder)
                                }
                                blocked={builds.starting !== null || running}
                                onBuild={() => builds.build(game.id, folder)}
                            />
                        )}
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

function PluginSummary({ plugin, playing }: { plugin: PluginView; playing: boolean }) {
    return (
        <summary>
            <span className="plugin-name">{plugin.name}</span>
            {playing && <span className="plugin-playing">Playing</span>}
            <span className="plugin-version">
                {plugin.version}
                {plugin.untested ? ' · not tested with this version' : ''}
                {plugin.updateNotices.length > 0 ? ' · needs an update' : ''}
                {plugin.installed?.update ? ' · update available' : ''}
            </span>
        </summary>
    );
}

function PluginBlock(props: {
    plugin: PluginView;
    job: JobStatus | null;
    api: PluginsApi;
    installError: string | null;
    builds: BuildStarts;
    playing: boolean;
    open: boolean;
    onOpen: (open: boolean) => void;
}) {
    const { plugin, job, api, installError } = props;
    const mayChange = useContext(MayChange);
    const { live, assets } = plugin.features;
    const ref = useScrolledIntoView<HTMLDetailsElement>(props.open);
    const games = assets.on ? shownGames(plugin, job) : [];
    return (
        <details
            ref={ref}
            className="plugin-block"
            open={props.open}
            onToggle={e => {
                if (e.currentTarget.open !== props.open) props.onOpen(e.currentTarget.open);
            }}
        >
            <PluginSummary plugin={plugin} playing={props.playing} />
            <div className="plugin-body">
                {plugin.updateNotices.map(w => (
                    <p key={w} className="plugin-job-note is-error">
                        {w}
                    </p>
                ))}
                {live.available && (
                    <OptionToggle
                        label="Read the live game (position, items, progress)"
                        checked={live.on}
                        disabled={!mayChange}
                        onToggle={() => void api.setFeature(plugin.id, 'live', !live.on)}
                    />
                )}
                {assets.available && (
                    <OptionToggle
                        label="Build maps from your game files"
                        checked={assets.on}
                        disabled={!mayChange}
                        onToggle={() => void api.setFeature(plugin.id, 'assets', !assets.on)}
                    />
                )}
                {live.available && !live.on && (
                    <p className="plugin-job-note">Takes effect the next time the game starts.</p>
                )}
                {games.map(game => (
                    <GameMaps
                        key={game.id}
                        game={game}
                        installed={installedOf(plugin)}
                        job={job}
                        builds={props.builds}
                        api={api}
                    />
                ))}
                <CreditsDropdown plugin={plugin} />
                {/* with the install record damaged, whether this is a preset is unknown */}
                {installError || !mayChange ? null : plugin.installed ? (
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

const plays = (p: PluginView, gameId: string | null | undefined) =>
    gameId != null && p.games.some(g => g.id === gameId);

/* the game being played first; the rest as the daemon lists them */
const playingFirst = (plugins: readonly PluginView[], gameId: string | null | undefined) =>
    [...plugins].sort((a, b) => Number(plays(b, gameId)) - Number(plays(a, gameId)));

/* one plugin open at a time: the one for the game being played, then whichever starts a job */
function useOpenPlugin(data: PluginsApi['data'], gameId: string | null | undefined) {
    const [openId, setOpenId] = useState<string | null>(null);
    const playingId = data?.plugins.find(p => plays(p, gameId))?.id ?? null;
    useEffect(() => {
        if (playingId) setOpenId(playingId);
    }, [playingId]);
    const job = data?.job;
    const runningId =
        job?.state === 'running'
            ? (data?.plugins.find(p => p.games.some(g => g.id === job.gameId))?.id ?? null)
            : null;
    useEffect(() => {
        if (runningId) setOpenId(runningId);
    }, [runningId]);
    return { openId, setOpenId };
}

/** What the section says before its list: loading, a problem, nothing installed. */
function SectionNotes({ data, error }: Pick<PluginsApi, 'data' | 'error'>) {
    return (
        <>
            {error && <p className="plugin-job-note is-error">{error}</p>}
            {!data && !error && <p className="plugin-job-note">Loading…</p>}
            {data?.plugins.length === 0 && <p className="plugin-job-note">No plugins installed.</p>}
            {data?.installError && <p className="plugin-job-note is-error">{data.installError}</p>}
        </>
    );
}

export function PluginsSection(props: {
    api: PluginsApi;
    gameId?: string | null;
    /** the PC or a paired device (PAIRING-16); undefined while the PC hasn't said */
    mayChange: boolean | undefined;
}) {
    const { data, error } = props.api;
    const builds = useBuildStarts(props.api);
    const { openId, setOpenId } = useOpenPlugin(data, props.gameId);
    const plugins = playingFirst(data?.plugins ?? [], props.gameId);
    const mayChange = props.mayChange === true;
    return (
        <MayChange.Provider value={mayChange}>
            <div className="settings-section">
                {props.mayChange === false && <p className="plugin-job-note">{UNPAIRED_NOTE}</p>}
                <SectionNotes data={data} error={error} />
                {plugins.map(p => (
                    <PluginBlock
                        key={p.id}
                        playing={plays(p, props.gameId)}
                        open={openId === p.id}
                        onOpen={o => setOpenId(o ? p.id : null)}
                        plugin={p}
                        job={data?.job ?? null}
                        api={props.api}
                        installError={data?.installError ?? null}
                        builds={builds}
                    />
                ))}
                {data?.hidden.map(h => (
                    <div key={h.id} className="plugin-job-line">
                        <span className="plugin-job-note">
                            Hidden: {h.name} {h.version}
                        </span>
                        {mayChange && (
                            <button
                                type="button"
                                className="text-link-btn"
                                onClick={() => void props.api.setHidden(h.id, false)}
                            >
                                Show
                            </button>
                        )}
                    </div>
                ))}
                {data?.refused.map((r, i) => (
                    /* two folders may share a name: the list has no other key */
                    <p key={i} className="plugin-job-note is-error">
                        Not loaded: {r.name}
                        {r.version ? ` ${r.version}` : ''}: {r.reason}
                    </p>
                ))}
                {data && !data.installError && mayChange && <AddPlugin api={props.api} />}
            </div>
        </MayChange.Provider>
    );
}
