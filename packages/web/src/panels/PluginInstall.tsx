import { useState, type RefObject } from 'react';
import {
    compareVersions,
    fileLineKeys,
    type InstalledInfo,
    type PluginPermission,
    type PluginPreview,
} from '@mabelguide/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { OptionToggle } from './PanelChrome.js';
import { FileLines } from './PluginFiles.js';
import type { Pixels } from './qr.js';
import { QrButton, useScan } from './QrButton.js';

/*
 * The cog's parts for plugins added by URL: the "Add plugin" field with the confirmation of what
 * the plugin may do, and, for an installed plugin, its source, updates and removal.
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

/** The field, the camera button and Add. */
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
                Add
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

/** The one offer a plugin has: what its link found (UPDATES-36's check) or the core's newer pin, whichever is
 * newer, the link's on a tie (SETTINGS-908). The offer is the same version twice when both found it. */
type Offer =
    | { from: 'link'; update: NonNullable<InstalledInfo['update']> }
    | { from: 'pin'; pin: NonNullable<InstalledInfo['index']> };

export function offerOf(info: InstalledInfo): Offer | null {
    const { update, index: pin } = info;
    if (update && (!pin || compareVersions(pin.version, update.version) <= 0))
        return { from: 'link', update };
    return pin ? { from: 'pin', pin } : null;
}

/** One line about a newer version, its question once, and the one button (SETTINGS-908). */
function OfferLine(props: {
    name: string;
    offer: Offer;
    busy: boolean;
    problem: string | null;
    onUpdate: (sha256: string, fileKeys: string[]) => void;
}) {
    const { offer } = props;
    const found = offer.from === 'link' ? offer.update : offer.pin;
    const { version, wants, sha256 } = found;
    const waitingForGame = offer.from === 'link' && offer.update.waitingForGame;
    const blocked = offer.from === 'pin' ? offer.pin.blocked : null;
    const label = wants.length > 0 ? 'Allow and update' : 'Update';
    return (
        <div className="plugin-update">
            <div className="plugin-job-line">
                <span>
                    Version {version} is available{wants.length > 0 ? ', wants:' : '.'}
                </span>
                {blocked && <span className="plugin-job-note is-error">{blocked}</span>}
                {!blocked && !waitingForGame && (
                    <button
                        type="button"
                        className="spot-action-btn primary"
                        disabled={props.busy}
                        aria-label={offer.from === 'pin' ? `${label} ${props.name}` : undefined}
                        onClick={() => props.onUpdate(sha256, fileLineKeys(wants))}
                    >
                        {label}
                    </button>
                )}
            </div>
            {wants.length > 0 && <PermissionList permissions={wants} />}
            {offer.from === 'link' && offer.update.automatic && (
                <p className="plugin-job-note">
                    {waitingForGame
                        ? `${version} installs by itself once you stop playing.`
                        : `${version} installs by itself within a day.`}
                </p>
            )}
            {props.problem && <p className="plugin-job-note is-error">{props.problem}</p>}
        </div>
    );
}

/** The update, the core's newer pin and Update automatically (SETTINGS-316); the page
 * shows where the plugin came from and its Remove itself (SETTINGS-314, 317). `onBusy` tells it
 * when one is being sent, so Remove waits too (SETTINGS-328). */
export function InstalledControls(props: {
    id: string;
    info: InstalledInfo;
    api: PluginsApi;
    onBusy: (busy: boolean) => void;
    /** something else on the page (Remove) is being sent: these wait too */
    locked?: boolean;
}) {
    const { id, info, api } = props;
    const offer = offerOf(info);
    /* one request at a time: a double tap mustn't send an update twice */
    const [sending, setBusy] = useState(false);
    const busy = sending || props.locked === true;
    /* SETTINGS-97: why the daemon refused the update to the core's pin, shown at the plugin */
    const [pinProblem, setPinProblem] = useState<string | null>(null);
    const run = (op: () => Promise<void>) => {
        setBusy(true);
        props.onBusy(true);
        void op().finally(() => {
            setBusy(false);
            props.onBusy(false);
        });
    };
    return (
        <div className="plugin-installed">
            {offer && (
                <OfferLine
                    name={id}
                    offer={offer}
                    busy={busy}
                    problem={pinProblem}
                    onUpdate={(sha256, fileKeys) =>
                        run(() =>
                            offer.from === 'link'
                                ? api.update(id, sha256, fileKeys)
                                : api.installKnown(id, sha256, fileKeys).then(
                                      () => setPinProblem(null),
                                      /* Recovered: the refusal is shown at the plugin (setPinProblem). */
                                      (e: unknown) =>
                                          setPinProblem(e instanceof Error ? e.message : String(e)),
                                  ),
                        )
                    }
                />
            )}
            {info.checkError && <p className="plugin-job-note is-error">{info.checkError}</p>}
            {info.updates && !info.fromIndex && (
                <OptionToggle
                    label="Update automatically (asks first if a version wants more)"
                    checked={info.autoUpdate}
                    disabled={busy}
                    onToggle={() => run(() => api.setAutoUpdate(id, !info.autoUpdate))}
                />
            )}
        </div>
    );
}
