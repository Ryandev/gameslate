import { useContext, useState } from 'react';
import type { JobStatus } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { mapsHeadline, systemLineOf, type GameEntry } from '../settings/games-list.js';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import { FilesAsk, MayChange } from './PluginFiles.js';
import { GamePermissionRow } from './GamePermissionRow.js';
import { GameFilesNote } from './GameFilesNote.js';
import { GameMapNotes } from './GameMapNotes.js';
import { PlayingTag } from './PluginRows.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';

/* A game's page in Settings → Games (SETTINGS-374 to 378): its maps, and the plugin that provides
 * it. Build and Stop send what the Plugins page sends. */

/** The Maps block: how maps are made now, its one button, and what the button would change. */
function MapsBlock(props: {
    entry: GameEntry;
    job: JobStatus | null;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob' | 'acceptFiles'>;
    foldersError: string | null;
}) {
    const { entry, job, api } = props;
    const mayChange = useContext(MayChange);
    const [reviewing, setReviewing] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const { headline, button, folder, now, buttonWords } = mapsHeadline(entry.game, job);
    const files = entry.plugin.files;
    const start = async () => {
        if (folder !== null) await api.startJob(entry.game.id, folder);
    };
    const press = () => {
        setProblem(null);
        if (button === 'Stop') {
            api.cancelJob().catch((e: unknown) => setProblem(reasonOf(e)));
        } else if (!files.accepted) {
            setReviewing(true);
        } else {
            start().catch((e: unknown) => setProblem(reasonOf(e)));
        }
    };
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
                    {mayChange && button !== null && (
                        <SettingsButtons>
                            <SettingsButton kind="plain" onClick={press}>
                                {reviews ? 'Review files' : button}
                            </SettingsButton>
                        </SettingsButtons>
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
                        lines={files.lines}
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

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function GamePage(props: {
    entry: GameEntry;
    playing: boolean;
    job: JobStatus | null;
    api: Pick<PluginsApi, 'startJob' | 'cancelJob' | 'acceptFiles'>;
    foldersError: string | null;
}) {
    const { entry } = props;
    const { plugin } = entry;
    const system = systemLineOf(entry);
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
            <MapsBlock
                entry={entry}
                job={props.job}
                api={props.api}
                foldersError={props.foldersError}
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
