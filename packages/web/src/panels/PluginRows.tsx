import type { ReactNode } from 'react';
import type { KnownPlugin, PluginView } from '@mabelguide/sdk';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import type { PluginPlace } from '../settings/settings-route.js';
import { authorLine, stateOf } from '../settings/plugin-state.js';
import { SettingsIcon } from './SettingsIcons.js';

/* The Plugins list's rows (SETTINGS-310, 311): a name, a line under it, a state as a mark and a
 * word, and one tap to the plugin's page. Rows are links to the page's own address. */

/** The plugin of the game being played: a mark and the word (SETTINGS-322). */
export function PlayingTag() {
    return (
        <span className="plugin-playing">
            <span aria-hidden="true">▶ </span>Playing
        </span>
    );
}

function Row(props: {
    place: PluginPlace;
    name: string;
    line: string;
    state?: { word: string; waiting: boolean };
    playing?: boolean;
    onGo: (place: PluginPlace) => void;
}) {
    const { state } = props;
    return (
        <li>
            <a
                className="settings-row plugin-row"
                href={hashOfPluginPlace(props.place)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo(props.place);
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{props.name}</span>
                    <span className="plugin-row-line">{props.line}</span>
                </span>
                {(props.playing || state) && (
                    <span className="plugin-row-marks">
                        {props.playing && <PlayingTag />}
                        {state && (
                            <span className={`settings-state${state.waiting ? ' is-waiting' : ''}`}>
                                <span aria-hidden="true">● </span>
                                {state.word}
                            </span>
                        )}
                    </span>
                )}
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

/** A titled card of rows. */
export function RowGroup(props: { title: string; children: ReactNode }) {
    return (
        <section className="settings-group">
            <h3 className="settings-group-title">{props.title}</h3>
            <ul className="settings-list">{props.children}</ul>
        </section>
    );
}

export function InstalledRow(props: {
    plugin: PluginView;
    playing: boolean;
    /** the word Settings → Updates draws in place of the list's (UPDATES-45) */
    state?: { word: string; waiting: boolean };
    onGo: (place: PluginPlace) => void;
}) {
    const { plugin } = props;
    return (
        <Row
            playing={props.playing}
            place={{ id: plugin.id, credits: false }}
            name={plugin.name}
            line={`${authorLine(plugin)} · ${plugin.version}`}
            state={props.state ?? stateOf(plugin)}
            onGo={props.onGo}
        />
    );
}

/* the index sends no author for a plugin that isn't installed: none is said */
export function KnownRow(props: { known: KnownPlugin; onGo: (place: PluginPlace) => void }) {
    const { known } = props;
    return (
        <Row
            place={{ id: known.id, credits: false }}
            name={known.name}
            line={`${known.version} · ${known.games.map(g => g.title).join(', ')}`}
            onGo={props.onGo}
        />
    );
}

/** A row that opens a plugin's own sub-page (its credits). */
export function PageRow(props: {
    place: PluginPlace;
    name: string;
    line: string;
    onGo: (place: PluginPlace) => void;
}) {
    return <Row {...props} />;
}
