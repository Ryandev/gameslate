import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { JobStatus, MapsBuilder, MapsBuilt, PluginView } from '@gameslate/sdk';
import { NotFoundNote } from './NotFoundNote.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { mapsAreOlder, olderMapsNote } from '../map/mapsCode.js';
import { OptionToggle } from './PanelChrome.js';
import { CreditsDropdown } from './PluginCredits.js';
import { FoundFolder, isRow, SourceRow, useBuildStarts, type BuildStarts } from './PluginBuilds.js';
import { AssetsSwitch, HiddenRow, MayChange } from './PluginFiles.js';
import { UNPAIRED_NOTE } from './PairingSection.js';
import { KnownPlugins } from './KnownPlugins.js';
import { AddPlugin, InstalledControls } from './PluginInstall.js';
import { ConsentDialogs, promptsOf } from './ConsentDialog.js';
import type { ConsentAnswer, ConsentState } from '../session/consent-messages.js';
import { buildFailureWhy, failureAfterWhy } from '../banners/buildFailure.js';
import { BlocksNotOffered, GameReading, MayRead, NeverRead, ReadingNow } from './PluginReading.js';

/*
 * Settings' Plugins section: a card per installed plugin, one open at a time, with its feature switches
 * and, for games it can build maps for, the folders found on the PC and the running job. Plugins
 * added by URL show their source, updates and removal; presets can be hidden (PluginInstall.tsx).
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

/* only a `built` or `none` record can say its last run failed; `unknown` has no record to ask */
const lastBuildFailed = (maps: MapsBuilt): boolean =>
    maps.state !== 'unknown' && maps.lastBuildFailed === true;

/* the games with a row: a folder to build from, a running build, or maps to say something about
 * with no folder found (older, or unreadable: SETTINGS-45), whose row then says how to build */
const shownGames = (plugin: PluginView, job: JobStatus | null) =>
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

const installedOf = (p: PluginView): MapsBuilder => ({
    pluginId: p.id,
    name: p.name,
    version: p.version,
});

function RecordedFailure(props: { maps: MapsBuilt; job: JobStatus | null }) {
    if (!lastBuildFailed(props.maps) || props.job?.state === 'failed') return null;
    return <p className="plugin-job-note is-error">The last build failed.</p>;
}

function GameMaps(props: {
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
            {/* SETTINGS-141: the record's word, so it outlives a restart; this game's failed job
             * on screen says it with its reason (another game's doesn't count: `ours`) */}
            <RecordedFailure maps={game.maps} job={ours} />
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
                    <p className="plugin-job-note">
                        {/* a command, in the body font (THEME-06: monospace is for versions and paths), unquoted so it copies whole */}
                        Or build them on the PC with: gameslate extract-assets {game.id} --input-dir
                        &lt;folder&gt;
                    </p>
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
    /** a question is showing above the cards: opening a card leaves it in view (SETTINGS-174) */
    asked: boolean;
}) {
    const { plugin, job, api, installError } = props;
    const mayChange = useContext(MayChange);
    const { live, assets } = plugin.features;
    const ref = useScrolledIntoView<HTMLDetailsElement>(props.open, false, props.asked);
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
                {assets.available && <AssetsSwitch plugin={plugin} api={api} />}
                {live.available && !live.on && (
                    <p className="plugin-job-note">Takes effect the next time the game starts.</p>
                )}
                <GameReading plugin={plugin} api={api} />
                <MayRead plugin={plugin} />
                {games.map(game => (
                    <GameMaps
                        key={game.id}
                        game={game}
                        installed={installedOf(plugin)}
                        job={job}
                        builds={props.builds}
                        api={api}
                        files={plugin.files}
                        pluginId={plugin.id}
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
function useOpenPlugin(
    data: PluginsApi['data'],
    gameId: string | null | undefined,
    focus: { pluginId: string | null; seq: number | undefined },
) {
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
    /* SETTINGS-115: a pause's link opens that plugin's card, each tap */
    useEffect(() => {
        if (focus.pluginId !== null) setOpenId(focus.pluginId);
    }, [focus.pluginId, focus.seq, playingId, runningId]);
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
            {data?.foldersError && <p className="plugin-job-note is-error">{data.foldersError}</p>}
        </>
    );
}

export function PluginsSection(props: {
    api: PluginsApi;
    gameId?: string | null;
    /** the PC or a paired device (PAIRING-16); undefined while the PC hasn't said */
    mayChange: boolean | undefined;
    consent?: ConsentState | null;
    onAnswerConsent?: (promptId: string, answer: ConsentAnswer) => Promise<void>;
    /** the plugin a pause's link opened Settings at, and the tap's number */
    focusPluginId?: string | null;
    focusSeq?: number;
    /** what the player answered, with Forget (SETTINGS-119): drawn only for a screen that may change settings */
    answers?: ReactNode;
}) {
    const { data, error } = props.api;
    const builds = useBuildStarts(props.api);
    const { openId, setOpenId } = useOpenPlugin(data, props.gameId, {
        pluginId: props.focusPluginId ?? null,
        seq: props.focusSeq,
    });
    const plugins = playingFirst(data?.plugins ?? [], props.gameId);
    const mayChange = props.mayChange === true;
    const section = useRef<HTMLDivElement>(null);
    /* SETTINGS-174: each press of a banner's link brings that plugin's question into view, also
     * with this page already open and scrolled; nothing else scrolls it by itself */
    useEffect(() => {
        if (props.focusPluginId == null) return;
        [...(section.current?.querySelectorAll('[data-consent-plugin]') ?? [])]
            .find(el => el.getAttribute('data-consent-plugin') === props.focusPluginId)
            ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, [props.focusPluginId, props.focusSeq]);
    return (
        <MayChange.Provider value={mayChange}>
            <div className="settings-section" ref={section}>
                {props.mayChange === false && <p className="plugin-job-note">{UNPAIRED_NOTE}</p>}
                {/* SETTINGS-174: the questions are the first thing, not inside a card to find */}
                <ConsentDialogs
                    prompts={promptsOf(props.consent)}
                    onAnswer={props.onAnswerConsent}
                />
                <SectionNotes data={data} error={error} />
                {data && <ReadingNow reading={data.reading} />}
                {plugins.map(p => (
                    <PluginBlock
                        key={p.id}
                        playing={plays(p, props.gameId)}
                        open={openId === p.id}
                        asked={promptsOf(props.consent).length > 0}
                        onOpen={o => setOpenId(o ? p.id : null)}
                        plugin={p}
                        job={data?.job ?? null}
                        api={props.api}
                        installError={data?.installError ?? null}
                        builds={builds}
                    />
                ))}
                {data && <BlocksNotOffered blocks={data.blocks} api={props.api} />}
                {mayChange && props.answers}
                <NeverRead />
                {data?.hidden.map(h => (
                    <HiddenRow key={h.id} hidden={h} api={props.api} />
                ))}
                {data?.refused.map((r, i) => (
                    /* two folders may share a name: the list has no other key */
                    <p key={i} className="plugin-job-note is-error">
                        Not loaded: {r.name}
                        {r.version ? ` ${r.version}` : ''}: {r.reason}
                    </p>
                ))}
                {data && !data.installError && <KnownPlugins known={data.known} api={props.api} />}
                {data && !data.installError && mayChange && <AddPlugin api={props.api} />}
            </div>
        </MayChange.Provider>
    );
}
