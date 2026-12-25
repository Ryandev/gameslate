import { useContext, useState } from 'react';
import type { KnownPlugin } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { PermissionList } from './PluginInstall.js';
import { FileLines, MayChange } from './PluginFiles.js';

/*
 * Settings → Plugins → "Known plugins" (docs/specs/settings.md, SETTINGS-89, 90, 98): the
 * plugins of the core's own index that aren't installed. Install asks first, in the core's
 * words (what the pinned release may read), and fetches nothing until it is confirmed.
 */

/* the keys of the permissions the card lists, sent back with the install (SETTINGS-122) */
const shownKeys = (known: KnownPlugin) => known.permissions.map(p => p.key);

function KnownCard(props: { known: KnownPlugin; api: PluginsApi }) {
    const { known, api } = props;
    const mayChange = useContext(MayChange);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const install = async () => {
        setBusy(true);
        setProblem(null);
        try {
            await api.installKnown(known.id, known.sha256, shownKeys(known));
            setAsking(false);
        } catch (e) {
            /* Reported: the reason is shown at the plugin that was tapped */
            setProblem(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <div
            className="plugin-block known-plugin"
            role="group"
            aria-label={`Known plugin ${known.name}`}
        >
            <div className="plugin-job-line">
                <span className="plugin-name">{known.name}</span>
                <span className="plugin-version">{known.version}</span>
            </div>
            <p className="plugin-job-note">Games: {known.games.map(g => g.title).join(', ')}</p>
            {known.blocked && <p className="plugin-job-note is-error">{known.blocked}</p>}
            {mayChange && !known.blocked && !asking && (
                <button
                    type="button"
                    className="spot-action-btn"
                    aria-label={`Install ${known.name}`}
                    onClick={() => setAsking(true)}
                >
                    Install
                </button>
            )}
            {asking && (
                <div className="plugin-preview">
                    <p className="plugin-job-note">It may:</p>
                    <PermissionList permissions={known.permissions} />
                    {known.files.length > 0 && <FileLines lines={known.files} />}
                    <div className="plugin-job-line">
                        <button
                            type="button"
                            className="spot-action-btn primary"
                            disabled={busy}
                            onClick={() => void install()}
                        >
                            Install {known.name}
                        </button>
                        <button
                            type="button"
                            className="text-link-btn"
                            onClick={() => setAsking(false)}
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}
            {busy && (
                <p className="plugin-job-note" role="status">
                    Working…
                </p>
            )}
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
        </div>
    );
}

/** SETTINGS-89: the index's plugins with no copy here, or nothing at all. */
export function KnownPlugins(props: { known: readonly KnownPlugin[]; api: PluginsApi }) {
    if (props.known.length === 0) return null;
    return (
        <div className="plugin-known">
            <div className="sec-kicker">
                <span>Known plugins</span>
            </div>
            {props.known.map(k => (
                <KnownCard key={k.id} known={k} api={props.api} />
            ))}
        </div>
    );
}
