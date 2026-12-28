import { createContext, useContext, useState } from 'react';
import {
    FILE_LINES_INTRO,
    type FileGrant,
    type FileLine,
    type PluginsResponse,
    type PluginView,
} from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { OptionToggle } from './PanelChrome.js';

/*
 * The files a plugin reads, in GameSlate's words (docs/specs/plugin-files.md, FILES-06): one line
 * per folder, the folder in an element of its own so its text can't read as part of the words.
 * Shown on the plugin's card, before an install, and asked about before a build, map building
 * turned on, or a hidden plugin shown again, while any isn't accepted (FILES-09, 11).
 */

/** Whether this page may change plugins and build maps (PAIRING-16, 17): a page that may not
 * is offered no button the PC would refuse, the asks included. */
export const MayChange = createContext(false);

export function FileLines(props: {
    lines: readonly FileLine[];
    problem?: string | null;
    /** the sentence above the lines; left out where lines continue a list that has it */
    intro?: boolean;
}) {
    return (
        <div className="plugin-files">
            {/* FILES-07: the record of what was allowed can't be read: said, never asked again */}
            {props.problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {props.problem}
                </p>
            )}
            {props.intro !== false && <p className="plugin-job-note">{FILE_LINES_INTRO}</p>}
            <ul className="plugin-permissions">
                {props.lines.map(l => (
                    <li key={l.folder} className="plugin-job-note">
                        <span className="plugin-files-folder">{l.folder}</span>: {l.files}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The ask: the lines, then Allow (which sends back the grants shown, FILES-08) or Cancel. */
export function FilesAsk(props: {
    lines: readonly FileLine[];
    grants: readonly FileGrant[];
    /** the record can't be read: the ask says why and offers no Allow (FILES-07) */
    problem: string | null;
    allowLabel: string;
    /** sends the yes, then does what was asked; throws the daemon's reason */
    onAllow: (grants: readonly FileGrant[]) => Promise<void>;
    onCancel: () => void;
}) {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const allow = () => {
        setBusy(true);
        setProblem(null);
        props.onAllow(props.grants).then(
            () => setBusy(false),
            (e: unknown) => {
                setBusy(false);
                setProblem(e instanceof Error ? e.message : String(e));
            },
        );
    };
    return (
        <div className="plugin-preview" role="group" aria-label="Files this plugin reads">
            <FileLines lines={props.lines} problem={props.problem} />
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
            <div className="plugin-job-line">
                {!props.problem && (
                    <button
                        type="button"
                        className="spot-action-btn primary"
                        disabled={busy}
                        onClick={allow}
                    >
                        {props.allowLabel}
                    </button>
                )}
                <button type="button" className="text-link-btn" onClick={props.onCancel}>
                    Cancel
                </button>
            </div>
        </div>
    );
}

/** The card's "Build maps" switch with the plugin's lines under it; turning it on asks first
 * while any isn't accepted (FILES-11). */
export function AssetsSwitch(props: { plugin: PluginView; api: PluginsApi }) {
    const { plugin, api } = props;
    const { assets } = plugin.features;
    const [askingOn, setAskingOn] = useState(false);
    const mayChange = useContext(MayChange);
    return (
        <>
            <OptionToggle
                label="Build maps from your game files"
                checked={assets.on}
                disabled={!mayChange}
                onToggle={() =>
                    !assets.on && !plugin.files.accepted
                        ? setAskingOn(true)
                        : void api.setFeature(plugin.id, 'assets', !assets.on)
                }
            />
            {/* FILES-11: what it reads, under its switch, any time */}
            {askingOn && !assets.on ? (
                <FilesAsk
                    lines={plugin.files.lines}
                    grants={plugin.files.grants}
                    problem={plugin.files.problem}
                    allowLabel="Allow"
                    onAllow={async grants => {
                        await api.acceptFiles(plugin.id, grants);
                        setAskingOn(false);
                        await api.setFeature(plugin.id, 'assets', true);
                    }}
                    onCancel={() => setAskingOn(false)}
                />
            ) : (
                <FileLines lines={plugin.files.lines} problem={plugin.files.problem} />
            )}
        </>
    );
}

/** A hidden built-in plugin, offered again; Show asks about its files first while any isn't
 * accepted (FILES-11). */
export function HiddenRow(props: { hidden: PluginsResponse['hidden'][number]; api: PluginsApi }) {
    const { hidden: h, api } = props;
    const [asking, setAsking] = useState(false);
    const mayChange = useContext(MayChange);
    return (
        <>
            <div className="plugin-job-line">
                <span className="plugin-job-note">
                    Hidden: {h.name} {h.version}
                </span>
                {mayChange && (
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() =>
                            h.files.accepted ? void api.setHidden(h.id, false) : setAsking(true)
                        }
                    >
                        Show
                    </button>
                )}
            </div>
            {asking && !h.files.accepted && (
                <FilesAsk
                    lines={h.files.lines}
                    grants={h.files.grants}
                    problem={h.files.problem}
                    allowLabel="Allow"
                    onAllow={async grants => {
                        await api.acceptFiles(h.id, grants);
                        setAsking(false);
                        await api.setHidden(h.id, false);
                    }}
                    onCancel={() => setAsking(false)}
                />
            )}
        </>
    );
}
