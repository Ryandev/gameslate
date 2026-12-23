import { useState, type RefObject } from 'react';
import type { InstalledInfo, PluginPermission, PluginPreview } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { OptionToggle } from './PanelChrome.js';
import { FileLines } from './PluginFiles.js';
import type { Pixels } from './qr.js';
import { QrButton, useScan } from './QrButton.js';

/*
 * The cog's parts for plugins added by URL: the "Add plugin" field with the confirmation of what
 * the plugin may do, and, for an installed plugin, its source, updates, rollback and removal.
 */

const CHECKSUM_NOTE: Record<PluginPreview['checksum'], string> = {
    manifest: 'The zip is checked against the hash in its manifest.',
    sidecar: 'The zip is checked against the .sha256 published beside it.',
    none: 'No checksum is published: only the zip downloaded now is accepted.',
};

export function PermissionList(props: { permissions: readonly PluginPermission[] }) {
    return (
        <ul className="plugin-permissions">
            {props.permissions.map(p => (
                <li key={p.key} className="plugin-job-note">
                    {p.label}
                </li>
            ))}
        </ul>
    );
}

function PreviewCard(props: {
    preview: PluginPreview;
    onInstall: () => void;
    onCancel: () => void;
    busy: boolean;
}) {
    const { preview } = props;
    return (
        <div className="plugin-preview" aria-label="Plugin to add">
            <div className="plugin-job-line">
                <span className="plugin-name">{preview.name}</span>
                <span className="plugin-version">{preview.version}</span>
            </div>
            <p className="plugin-job-note plugin-source-folder">From {preview.url}</p>
            {preview.knownAs && (
                <p className="plugin-job-note is-error">
                    Uses the id of the known plugin {preview.knownAs}; it is not that plugin.
                </p>
            )}
            <p className="plugin-job-note">Games: {preview.games.map(g => g.title).join(', ')}</p>
            <p className="plugin-job-note">It may:</p>
            <PermissionList permissions={preview.permissions} />
            {/* FILES-10: Install accepts these */}
            {preview.files.length > 0 && <FileLines lines={preview.files} />}
            {preview.replaces && (
                <p className="plugin-job-note">
                    Replaces {preview.replaces.preset ? 'the built-in' : 'the installed'}{' '}
                    {preview.replaces.version}.
                </p>
            )}
            <p className="plugin-job-note">{CHECKSUM_NOTE[preview.checksum]}</p>
            <p className="plugin-job-note">
                {preview.kind === 'manifest'
                    ? 'Updates come from this address.'
                    : 'A plain zip: it gets no updates.'}
            </p>
            <div className="plugin-job-line">
                <button
                    type="button"
                    className="spot-action-btn primary"
                    disabled={props.busy}
                    onClick={props.onInstall}
                >
                    Install
                </button>
                <button type="button" className="text-link-btn" onClick={props.onCancel}>
                    Cancel
                </button>
            </div>
        </div>
    );
}

/** The field, the camera button and Look up. */
function UrlRow(props: {
    url: string;
    busy: boolean;
    lookUpRef: RefObject<HTMLButtonElement | null>;
    onUrl: (value: string) => void;
    onLookUp: () => void;
    onPhoto: (photo: Blob) => void;
}) {
    return (
        <form
            className="plugin-job-line"
            onSubmit={e => {
                e.preventDefault();
                props.onLookUp();
            }}
        >
            <input
                className="fm-input"
                type="url"
                aria-label="Plugin manifest URL"
                placeholder="https://github.com/…/releases/latest/download/manifest.json"
                value={props.url}
                disabled={props.busy}
                onChange={e => props.onUrl(e.currentTarget.value)}
            />
            <QrButton disabled={props.busy} onPhoto={props.onPhoto} />
            {/* the click looks up directly; Enter in the field submits the form */}
            <button
                ref={props.lookUpRef}
                type="submit"
                className="spot-action-btn"
                disabled={props.busy || props.url.trim() === ''}
                onClick={e => {
                    e.preventDefault();
                    props.onLookUp();
                }}
            >
                Look up
            </button>
        </form>
    );
}

export function AddPlugin(props: {
    api: PluginsApi;
    /** the photo's pixels; tests pass their own (no canvas there) */
    pixels?: (file: Blob) => Promise<Pixels>;
}) {
    const { api } = props;
    const [url, setUrl] = useState('');
    const [preview, setPreview] = useState<PluginPreview | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    /* the field is locked while a request runs, so a result always belongs to what it shows */
    const run = async (op: () => Promise<void>) => {
        setBusy(true);
        setProblem(null);
        try {
            await op();
        } catch (e) {
            /* Recovered: the failed operation's message is shown in the panel; the install state is left as it was. */
            setProblem(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    };
    const lookUp = () =>
        run(async () => {
            setPreview(await api.preview(url.trim()));
        });
    const { lookUpButton, scan } = useScan(
        busy,
        run,
        address => {
            setUrl(address);
            setPreview(null);
        },
        props.pixels,
    );
    const install = (p: PluginPreview) =>
        run(async () => {
            await api.install(p.url, p.sha256);
            setPreview(null);
            setUrl('');
        });
    return (
        <div className="plugin-add">
            <div className="sec-kicker">
                <span>Add plugin</span>
            </div>
            <UrlRow
                url={url}
                busy={busy}
                lookUpRef={lookUpButton}
                onUrl={value => {
                    setUrl(value);
                    setPreview(null);
                }}
                onLookUp={() => void lookUp()}
                onPhoto={photo => void scan(photo)}
            />
            {busy && <p className="plugin-job-note">Working…</p>}
            {problem && <p className="plugin-job-note is-error">{problem}</p>}
            {preview && (
                <PreviewCard
                    preview={preview}
                    busy={busy}
                    onInstall={() => void install(preview)}
                    onCancel={() => setPreview(null)}
                />
            )}
        </div>
    );
}

/** One line about a newer version: what it adds, and whether it waits for the player. */
function UpdateLine(props: {
    info: InstalledInfo;
    busy: boolean;
    onUpdate: (sha256: string, shown: readonly string[]) => void;
}) {
    const update = props.info.update;
    if (!update) return null;
    return (
        <div className="plugin-update">
            <div className="plugin-job-line">
                <span>
                    Update available: {update.version}
                    {update.wants.length > 0 ? ', wants:' : ''}
                    {update.waitingForGame ? ' (installs when the game closes)' : ''}
                </span>
                {!update.waitingForGame && (
                    <button
                        type="button"
                        className="spot-action-btn primary"
                        disabled={props.busy}
                        onClick={() =>
                            props.onUpdate(
                                update.sha256,
                                update.wants.map(w => w.key),
                            )
                        }
                    >
                        {update.wants.length > 0 ? 'Allow and update' : 'Update'}
                    </button>
                )}
            </div>
            {update.wants.length > 0 && <PermissionList permissions={update.wants} />}
            {update.automatic && !update.waitingForGame && (
                <p className="plugin-job-note">Installs itself shortly.</p>
            )}
        </div>
    );
}

/** SETTINGS-95: the core's newer pin of an index install, installed only when confirmed. */
function PinLine(props: {
    name: string;
    info: InstalledInfo;
    busy: boolean;
    problem: string | null;
    onInstall: (sha256: string, shown: readonly string[]) => void;
}) {
    const pin = props.info.index;
    if (!pin) return null;
    return (
        <div className="plugin-update">
            <div className="plugin-job-line">
                <span>
                    Update to {pin.version}
                    {pin.wants.length > 0 ? ', wants:' : ''}
                </span>
                {pin.blocked ? (
                    <span className="plugin-job-note is-error">{pin.blocked}</span>
                ) : (
                    <button
                        type="button"
                        className="spot-action-btn primary"
                        disabled={props.busy}
                        aria-label={`${pin.wants.length > 0 ? 'Allow and update' : 'Update'} ${props.name}`}
                        onClick={() =>
                            props.onInstall(
                                pin.sha256,
                                pin.wants.map(w => w.key),
                            )
                        }
                    >
                        {pin.wants.length > 0 ? 'Allow and update' : 'Update'}
                    </button>
                )}
            </div>
            {pin.wants.length > 0 && <PermissionList permissions={pin.wants} />}
            {props.problem && <p className="plugin-job-note is-error">{props.problem}</p>}
        </div>
    );
}

export function InstalledControls(props: { id: string; info: InstalledInfo; api: PluginsApi }) {
    const { id, info, api } = props;
    /* one request at a time: a double tap mustn't roll back twice */
    const [busy, setBusy] = useState(false);
    /* SETTINGS-97: why the daemon refused the update to the core's pin, shown at the plugin */
    const [pinProblem, setPinProblem] = useState<string | null>(null);
    const run = (op: () => Promise<void>) => {
        setBusy(true);
        void op().finally(() => setBusy(false));
    };
    return (
        <div className="plugin-installed">
            <p className="plugin-job-note plugin-source-folder">From {info.url}</p>
            <UpdateLine
                info={info}
                busy={busy}
                onUpdate={(sha256, shown) => run(() => api.update(id, sha256, shown))}
            />
            <PinLine
                name={id}
                info={info}
                busy={busy}
                problem={pinProblem}
                onInstall={(sha256, shown) =>
                    run(() =>
                        api.installKnown(id, sha256, shown).then(
                            () => setPinProblem(null),
                            /* Recovered: the refusal is shown at the plugin (setPinProblem). */
                            (e: unknown) =>
                                setPinProblem(e instanceof Error ? e.message : String(e)),
                        ),
                    )
                }
            />
            {info.checkError && <p className="plugin-job-note is-error">{info.checkError}</p>}
            {info.updates && (
                <OptionToggle
                    label="Update automatically (asks first if a version wants more)"
                    checked={info.autoUpdate}
                    onToggle={() => run(() => api.setAutoUpdate(id, !info.autoUpdate))}
                />
            )}
            <div className="plugin-job-line">
                {info.previous && (
                    <button
                        type="button"
                        className="text-link-btn"
                        disabled={busy}
                        onClick={() => run(() => api.rollback(id))}
                    >
                        Go back to {info.previous}
                    </button>
                )}
                <button
                    type="button"
                    className="text-link-btn"
                    disabled={busy}
                    onClick={() => run(() => api.remove(id))}
                >
                    Remove
                </button>
            </div>
        </div>
    );
}
