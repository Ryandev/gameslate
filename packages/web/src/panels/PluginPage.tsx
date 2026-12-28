import { useContext, useState, type ReactNode } from 'react';
import type { JobStatus, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { usePcOs } from '../hooks/usePcOs.js';
import type { PluginPlace } from '../settings/settings-route.js';
import { authorLine, stateOf } from '../settings/plugin-state.js';
import { GameMaps, installedOf, shownGames } from './PluginGameMaps.js';
import { OptionToggle } from './PanelChrome.js';
import { hasCredits, PluginCreditList } from './PluginCredits.js';
import { AssetsSwitch, MayChange } from './PluginFiles.js';
import type { BuildStarts } from './PluginBuilds.js';
import { InstalledControls } from './PluginInstall.js';
import { GameReading, MayRead } from './PluginReading.js';
import { PluginJob } from './PluginJob.js';
import { PageRow, PlayingTag, RowGroup } from './PluginRows.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';
import { SettingsPopup } from './SettingsPopup.js';

/* An installed plugin's page (SETTINGS-314 to 317): who and what it is, its state, what the old
 * card held, and Remove in a popup. The update screens wait for #547 and show as they did. */

function Fact(props: { name: string; children: ReactNode }) {
    return (
        <div className="plugin-fact">
            <dt>{props.name}</dt>
            <dd>{props.children}</dd>
        </div>
    );
}

/** The plugin's facts: version, who made it, where it came from (SETTINGS-314). */
function Facts({ plugin }: { plugin: PluginView }) {
    const mayChange = useContext(MayChange);
    return (
        <dl className="plugin-facts">
            <Fact name="Version">{plugin.version}</Fact>
            <Fact name="Made by">{authorLine(plugin)}</Fact>
            <Fact name="Added from">
                {/* the address is what its owner typed, and may carry a token: only a screen that may
                 * change plugins reads it (as the old card had it) */}
                {plugin.installed && mayChange && <bdi dir="ltr">{plugin.installed.url}</bdi>}
                {plugin.installed && !mayChange && 'Added by link'}
                {!plugin.installed && 'Built in with GameSlate'}
            </Fact>
        </dl>
    );
}

/** What Remove asks, as a popup (SETTINGS-317): what goes and what stays. */
function RemovePopup(props: { plugin: PluginView; onConfirm: () => void; onCancel: () => void }) {
    const { plugin } = props;
    const games = plugin.games.map(g => g.title).join(', ');
    return (
        <SettingsPopup
            title={`Remove ${plugin.name}?`}
            goes={`The plugin and its switches.${games ? ` ${games} can't be read or have maps built until it is added again.` : ''}`}
            stays="Your games and saves, and the maps already built."
            confirm="Remove"
            kind="danger"
            onConfirm={props.onConfirm}
            onCancel={props.onCancel}
        />
    );
}

/** Remove plugin for one added by URL; Hide for a built-in one; nothing while the install
 * record is damaged, when whether it is a preset is unknown. */
function Removal(props: {
    plugin: PluginView;
    api: PluginsApi;
    installError: string | null;
    /** a change from the update controls is being sent (SETTINGS-328) */
    busy: boolean;
    /** Remove is being sent: the controls above wait too */
    onBusy: (busy: boolean) => void;
}) {
    const mayChange = useContext(MayChange);
    const [asking, setAsking] = useState(false);
    const { plugin, api } = props;
    if (props.installError || !mayChange) return null;
    return (
        <>
            <SettingsButtons>
                {plugin.installed ? (
                    <SettingsButton
                        kind="danger"
                        disabled={props.busy}
                        onClick={() => setAsking(true)}
                    >
                        Remove plugin
                    </SettingsButton>
                ) : (
                    <SettingsButton
                        kind="plain"
                        /* the api shows a refusal as the page's error: nothing here to handle */
                        onClick={() => void api.setHidden(plugin.id, true)}
                    >
                        Hide (built in)
                    </SettingsButton>
                )}
            </SettingsButtons>
            {asking && (
                <RemovePopup
                    plugin={plugin}
                    onCancel={() => setAsking(false)}
                    onConfirm={() => {
                        setAsking(false);
                        /* the api shows a refusal as the page's error; the page goes back to the
                         * list when the PC stops listing the plugin (SETTINGS-325). Until it
                         * answers, nothing else on the page changes anything (SETTINGS-328). */
                        props.onBusy(true);
                        void api.remove(plugin.id).finally(() => props.onBusy(false));
                    }}
                />
            )}
        </>
    );
}

/** The switches and what the plugin may read, as the old card had them. */
function Switches({ plugin, api }: { plugin: PluginView; api: PluginsApi }) {
    const mayChange = useContext(MayChange);
    const { live, assets } = plugin.features;
    /* FIRSTRUN-32: the PC says the system and, per plugin, whether it reads anything there */
    const notOnWindows = usePcOs(true)?.pcOs === 'windows' && plugin.readsOnWindows === false;
    return (
        <section className="settings-group">
            {live.available && notOnWindows && (
                <p className="plugin-job-note">Not read on Windows yet.</p>
            )}
            {live.available && !notOnWindows && (
                <OptionToggle
                    label="Read the live game (position, items, progress)"
                    checked={live.on}
                    disabled={!mayChange}
                    /* the api shows a refusal as the page's error */
                    onToggle={() => void api.setFeature(plugin.id, 'live', !live.on)}
                />
            )}
            {assets.available && <AssetsSwitch plugin={plugin} api={api} />}
            {live.available && !notOnWindows && !live.on && (
                <p className="plugin-job-note">Takes effect the next time the game starts.</p>
            )}
            <GameReading plugin={plugin} api={api} />
            <MayRead plugin={plugin} />
        </section>
    );
}

/** Each game: its maps, folders and builds where it has them (SETTINGS-316), else its name. */
function Games(props: {
    plugin: PluginView;
    job: JobStatus | null;
    builds: BuildStarts;
    api: PluginsApi;
}) {
    const { plugin, job } = props;
    const withMaps = plugin.features.assets.on ? shownGames(plugin, job) : [];
    const plain = plugin.games.filter(g => !withMaps.some(m => m.id === g.id));
    if (plugin.games.length === 0) return null;
    return (
        <section className="settings-group">
            <h3 className="settings-group-title">
                {plugin.games.length === 1 ? 'Game' : `${plugin.games.length} games`}
            </h3>
            {plain.length > 0 && (
                <ul className="plugin-games">
                    {plain.map(g => (
                        <li key={g.id}>{g.title}</li>
                    ))}
                </ul>
            )}
            {withMaps.map(game => (
                <GameMaps
                    key={game.id}
                    game={game}
                    installed={installedOf(plugin)}
                    job={job}
                    builds={props.builds}
                    api={props.api}
                    files={plugin.files}
                    pluginId={plugin.id}
                />
            ))}
        </section>
    );
}

export function InstalledPluginPage(props: {
    plugin: PluginView;
    playing: boolean;
    api: PluginsApi;
    job: JobStatus | null;
    builds: BuildStarts;
    installError: string | null;
    onGo: (place: PluginPlace | null) => void;
}) {
    const { plugin, api } = props;
    const mayChange = useContext(MayChange);
    const [working, setWorking] = useState(false);
    const state = stateOf(plugin);
    return (
        <div className="plugin-page">
            <h2 className="plugin-page-title">{plugin.name}</h2>
            <p className={`plugin-page-state${state.waiting ? ' is-waiting' : ''}`}>
                <span aria-hidden="true">● </span>
                {state.word}
            </p>
            {props.playing && (
                <p className="plugin-page-state">
                    <PlayingTag />
                </p>
            )}
            <PluginJob plugin={plugin} job={props.job} api={api} />
            {plugin.updateNotices.map(w => (
                <p key={w} className="plugin-job-note is-error">
                    {w}
                </p>
            ))}
            <Facts plugin={plugin} />
            {plugin.installed && !props.installError && mayChange && (
                <InstalledControls
                    id={plugin.id}
                    info={plugin.installed}
                    api={api}
                    locked={working}
                    onBusy={setWorking}
                />
            )}
            <Switches plugin={plugin} api={api} />
            <Games plugin={plugin} job={props.job} builds={props.builds} api={api} />
            {hasCredits(plugin) && (
                <RowGroup title="Credits">
                    <PageRow
                        place={{ id: plugin.id, credits: true }}
                        name="Credits"
                        line={plugin.author ?? 'Who made what it is built on'}
                        onGo={props.onGo}
                    />
                </RowGroup>
            )}
            <Removal
                plugin={plugin}
                api={api}
                installError={props.installError}
                busy={working}
                onBusy={setWorking}
            />
        </div>
    );
}

/** A plugin's credits, opened directly from its page (SETTINGS-315). */
export function PluginCreditsPage({ plugin }: { plugin: PluginView }) {
    return (
        <div className="plugin-page">
            <h2 className="plugin-page-title">{plugin.name}</h2>
            {hasCredits(plugin) ? (
                <PluginCreditList plugin={plugin} />
            ) : (
                <p className="plugin-job-note">This plugin lists no credits.</p>
            )}
        </div>
    );
}
