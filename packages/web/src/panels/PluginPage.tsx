import { Fragment, useContext, useState, type ReactNode } from 'react';
import type { JobStatus, PluginView } from '@mabelguide/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { PluginPlace } from '../settings/settings-route.js';
import { authorLine, stateOf } from '../settings/plugin-state.js';
import { hashOfPermissionGame } from '../settings/permissions-state.js';
import { hasCredits, PluginCreditList } from './PluginCredits.js';
import { MayChange } from './PluginFiles.js';
import { InstalledControls } from './PluginInstall.js';
import { MayRead } from './PluginReading.js';
import { PluginJob } from './PluginJob.js';
import { PageRow, PlayingTag, RowGroup } from './PluginRows.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';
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

/* an address that breaks after a slash, never in the middle of a word; it stays on one line where it fits */
export function AddressText({ url }: { url: string }) {
    /* each piece ends at a slash; its start in the address is its key */
    const pieces = (url.match(/[^/]*\/|[^/]+$/g) ?? []).map((text, at, all) => ({
        text,
        start: all.slice(0, at).join('').length,
    }));
    return (
        <bdi dir="ltr" className="plugin-address">
            {pieces.map(({ text, start }) => (
                <Fragment key={start}>
                    {start > 0 && <wbr />}
                    {text}
                </Fragment>
            ))}
        </bdi>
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
                {plugin.installed && mayChange && <AddressText url={plugin.installed.url} />}
                {plugin.installed && !mayChange && 'Added by link'}
                {!plugin.installed && 'Built in with Mabel'}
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

/** What the plugin may read, in the core's lines (SETTINGS-72, 314): words only. The switches that
 * allow it are on each game's permissions page (SETTINGS-590). */
function MayReadGroup({ plugin }: { plugin: PluginView }) {
    return (
        <section className="settings-group">
            <MayRead plugin={plugin} />
        </section>
    );
}

/** Each game of the plugin: one row, a link to that game's permissions (SETTINGS-591). Nothing is
 * changed here: a permission is changed in one place, on that page. */
function GameLinks({ plugin }: { plugin: PluginView }) {
    if (plugin.games.length === 0) return null;
    return (
        <RowGroup title={plugin.games.length === 1 ? 'Game' : `${plugin.games.length} games`}>
            {plugin.games.map(g => (
                <li key={g.id}>
                    <a
                        className="settings-row plugin-row plugin-game-link"
                        href={hashOfPermissionGame(g.id)}
                    >
                        <span className="plugin-row-text">
                            <span className="settings-row-title">{g.title}</span>
                            <span className="plugin-row-line">Permissions</span>
                        </span>
                        <span className="settings-chevron">
                            <SettingsIcon name="chevron" size={16} />
                        </span>
                    </a>
                </li>
            ))}
        </RowGroup>
    );
}

export function InstalledPluginPage(props: {
    plugin: PluginView;
    playing: boolean;
    api: PluginsApi;
    job: JobStatus | null;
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
            <PluginJob plugin={plugin} job={props.job} />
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
            <GameLinks plugin={plugin} />
            <MayReadGroup plugin={plugin} />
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
