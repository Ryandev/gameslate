import { placesOf } from './readGroups.js';
import { useContext, useEffect, useState } from 'react';
import type { JobStatus } from '@mabelguide/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { mapsHeadline, systemLineOf, type GameEntry } from '../settings/games-list.js';
import { worksWithLine } from '../settings/game-where.js';
import { GameMapsButtons } from './GameMapsButtons.js';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import { FilesAsk, MayChange } from './PluginFiles.js';
import { GamePermissionRow } from './GamePermissionRow.js';
import { GameFilesNote } from './GameFilesNote.js';
import { GameMapNotes } from './GameMapNotes.js';
import { PlayingTag } from './PluginRows.js';
import { SettingsIcon } from './SettingsIcons.js';

/* A game's page in Settings → Games (SETTINGS-374 to 378): its maps, and the plugin that provides
 * it. Build and Stop send what the Plugins page sends. */

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* What the Maps button does: Stop cancels, Review files asks first, Build starts. It waits while a
 * start is pending or another game builds, and a refusal goes when that build does (SETTINGS-377). */
function useBuildPress(p: {
    entry: GameEntry;
    job: JobStatus | null;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob' | 'acceptFiles'>;
    button: string | null;
    folder: string | null;
}) {
    const { entry, job, api, button, folder } = p;
    const [reviewing, setReviewing] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);
    const otherBuilds = job?.state === 'running' && job.gameId !== entry.game.id;
    const runningId = job?.state === 'running' ? job.id : null;
    useEffect(() => setProblem(null), [runningId]);
    const start = async () => {
        if (folder === null) return;
        setStarting(true);
        try {
            await api.startJob(entry.game.id, folder);
        } finally {
            setStarting(false);
        }
    };
    const press = () => {
        setProblem(null);
        if (button === 'Stop') {
            api.cancelJob().catch((e: unknown) => setProblem(reasonOf(e)));
        } else if (!entry.plugin.files.accepted) {
            setReviewing(true);
        } else {
            start().catch((e: unknown) => setProblem(reasonOf(e)));
        }
    };
    return {
        reviewing,
        setReviewing,
        problem,
        press,
        start,
        canPress: button === 'Stop' || !(starting || otherBuilds),
    };
}

/** The Maps block: how maps are made now, its one button, and what the button would change. */
function MapsBlock(props: {
    entry: GameEntry;
    job: JobStatus | null;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob' | 'acceptFiles'>;
    foldersError: string | null;
    /** the PC's home folder, for a folder drawn in full (FILES-38) */
    home: string | undefined;
}) {
    const { entry, job, api } = props;
    const mayChange = useContext(MayChange);
    const { headline, button, folder, now, buttonWords } = mapsHeadline(entry.game, job);
    const files = entry.plugin.files;
    const { reviewing, setReviewing, problem, press, start, canPress } = useBuildPress({
        entry,
        job,
        api,
        button,
        folder,
    });
    const reviews = button !== 'Stop' && !files.accepted;
    return (
        <section className="settings-group" aria-labelledby="game-maps-title">
            <h3 className="settings-group-title" id="game-maps-title">
                Maps
            </h3>
            <div className="settings-list game-maps">
                <div className="game-maps-head">
                    <p
                        className={`game-maps-headline${entry.game.maps.state === 'unknown' ? ' is-error' : ''}`}
                    >
                        {headline}
                    </p>
                    {mayChange && (
                        <GameMapsButtons
                            entry={entry}
                            page={{ headline, button }}
                            onPress={press}
                            canPress={canPress}
                            reviews={reviews}
                        />
                    )}
                </div>
                <GameMapNotes
                    game={entry.game}
                    installed={{
                        pluginId: entry.plugin.id,
                        name: entry.plugin.name,
                        version: entry.plugin.version,
                    }}
                    job={job}
                />
                <GameFilesNote game={entry.game} foldersError={props.foldersError} />
                {problem && (
                    <p className="plugin-job-note is-error" role="alert">
                        {problem}
                    </p>
                )}
                {(now !== null || buttonWords !== null) && (
                    <dl className="game-maps-now">
                        {now !== null && (
                            <>
                                <dt>Now</dt>
                                <dd>{now}</dd>
                            </>
                        )}
                        {button !== null && buttonWords !== null && (
                            <>
                                <dt>{button}</dt>
                                <dd>{buttonWords}</dd>
                            </>
                        )}
                    </dl>
                )}
                {reviewing && (
                    <FilesAsk
                        places={placesOf(files)}
                        home={props.home}
                        grants={files.grants}
                        problem={files.problem}
                        allowLabel="Allow and build"
                        onAllow={async grants => {
                            await api.acceptFiles(entry.plugin.id, grants);
                            await start();
                            setReviewing(false);
                        }}
                        onCancel={() => setReviewing(false)}
                    />
                )}
            </div>
        </section>
    );
}

export function GamePage(props: {
    entry: GameEntry;
    playing: boolean;
    job: JobStatus | null;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob' | 'acceptFiles'>;
    foldersError: string | null;
    /** the PC's home folder, for a folder drawn in full (FILES-38) */
    home: string | undefined;
}) {
    const { entry } = props;
    const { plugin } = entry;
    const system = systemLineOf(entry);
    const works = worksWithLine(entry.game.where);
    return (
        <div className="game-page">
            {/* the page is titled once, by the game's name, in Settings' own heading (SETTINGS-443) */}
            {(system !== null || props.playing) && (
                <p className="plugin-row-line game-system">
                    {system}
                    {system !== null && props.playing && ' · '}
                    {props.playing && <PlayingTag />}
                </p>
            )}
            {works !== null && <p className="plugin-row-line game-works-with">{works}</p>}
            <MapsBlock
                entry={entry}
                job={props.job}
                api={props.api}
                foldersError={props.foldersError}
                home={props.home}
            />
            <ul className="settings-list">
                <GamePermissionRow gameId={entry.game.id} />
                <li>
                    <a
                        className="settings-row plugin-row"
                        href={hashOfPluginPlace({ id: plugin.id, credits: false })}
                    >
                        <span className="plugin-row-text">
                            <span className="settings-row-title">Provided by</span>
                            <span className="plugin-row-line">{plugin.name}</span>
                        </span>
                        <span className="settings-state">{plugin.version}</span>
                        <span className="settings-chevron">
                            <SettingsIcon name="chevron" size={16} />
                        </span>
                    </a>
                </li>
            </ul>
        </div>
    );
}
