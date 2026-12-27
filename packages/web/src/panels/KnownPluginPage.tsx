import { useContext, useState } from 'react';
import type { KnownPlugin } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { PermissionList } from './PluginInstall.js';
import { FileLines, MayChange } from './PluginFiles.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';

/*
 * A plugin that isn't installed (SETTINGS-311, 318): its games and, when Install is pressed, what
 * the pinned release may read, in the core's words, before anything is fetched (SETTINGS-90).
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function useInstall(known: KnownPlugin, api: PluginsApi) {
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const install = async () => {
        setBusy(true);
        setProblem(null);
        try {
            await api.installKnown(known.id, known.sha256);
            setAsking(false);
        } catch (e) {
            /* Reported: the reason is shown at the plugin that was tapped */
            setProblem(errorText(e));
        } finally {
            setBusy(false);
        }
    };
    return { asking, setAsking, busy, problem, install };
}

export function KnownPluginPage(props: { known: KnownPlugin; api: PluginsApi }) {
    const { known } = props;
    const mayChange = useContext(MayChange);
    const { asking, setAsking, busy, problem, install } = useInstall(known, props.api);
    return (
        <div className="plugin-page">
            <h3 className="plugin-page-title">{known.name}</h3>
            <p className="plugin-page-state">
                <span aria-hidden="true">○ </span>
                Not installed
            </p>
            <dl className="plugin-facts">
                <div className="plugin-fact">
                    <dt>Newest version</dt>
                    <dd>{known.version}</dd>
                </div>
                <div className="plugin-fact">
                    <dt>{known.games.length === 1 ? 'Game' : 'Games'}</dt>
                    <dd>{known.games.map(g => g.title).join(', ')}</dd>
                </div>
            </dl>
            {known.blocked && <p className="plugin-job-note is-error">{known.blocked}</p>}
            {asking && (
                <div className="plugin-preview">
                    <p className="plugin-job-note">It may:</p>
                    <PermissionList permissions={known.permissions} />
                    {known.files.length > 0 && <FileLines lines={known.files} />}
                </div>
            )}
            {mayChange && !known.blocked && (
                <SettingsButtons>
                    {asking ? (
                        <>
                            <SettingsButton
                                kind="next"
                                disabled={busy}
                                /* install() reports its own refusal at the plugin (problem) */
                                onClick={() => void install()}
                            >
                                {`Install ${known.name}`}
                            </SettingsButton>
                            <SettingsButton kind="plain" onClick={() => setAsking(false)}>
                                Cancel
                            </SettingsButton>
                        </>
                    ) : (
                        <SettingsButton kind="next" onClick={() => setAsking(true)}>
                            Install
                        </SettingsButton>
                    )}
                </SettingsButtons>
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
            <p className="plugin-job-note">GameSlate asks before it reads anything.</p>
        </div>
    );
}
