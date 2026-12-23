import { useState } from 'react';
import type { InstallOfferApi } from '../hooks/useInstallOffer.js';
import { FileLines } from '../panels/PluginFiles.js';
import { PermissionList } from '../panels/PluginInstall.js';

/**
 * "Install the <plugin> plugin to track <game>?" with Install and Not now (SETTINGS-101): in the
 * notification area while a game an uninstalled known plugin serves is running. Install asks for
 * the permissions first, as the Known plugins list does, and fetches nothing until confirmed
 * (SETTINGS-90). The plugin's and the game's names are the index's text, shown as text.
 */
export function InstallOfferBanner({ api }: { api: InstallOfferApi }) {
    const { offer } = api;
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    if (!offer) return null;
    const { plugin, game } = offer;
    const run = async (op: () => Promise<void>) => {
        setBusy(true);
        setProblem(null);
        try {
            await op();
            setAsking(false);
        } catch (e) {
            /* Reported: the reason is shown in the offer that was tapped */
            setProblem(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="maps-build-toast install-offer" role="alert">
            <p>
                Install the {plugin.name} plugin to track {game.title}?
            </p>
            {asking && (
                <>
                    <p>It may:</p>
                    <PermissionList permissions={plugin.permissions} />
                    {plugin.files.length > 0 && <FileLines lines={plugin.files} />}
                </>
            )}
            {plugin.blocked && <p className="is-error">{plugin.blocked}</p>}
            {problem && <p className="is-error">{problem}</p>}
            <div className="plugin-job-line">
                {asking ? (
                    <>
                        <button
                            type="button"
                            className="spot-action-btn primary"
                            disabled={busy}
                            /* run() shows its own failure */
                            onClick={() => void run(api.install)}
                        >
                            Install {plugin.name}
                        </button>
                        <button
                            type="button"
                            className="text-link-btn"
                            disabled={busy}
                            onClick={() => setAsking(false)}
                        >
                            Cancel
                        </button>
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            className="spot-action-btn primary"
                            disabled={busy}
                            onClick={() => setAsking(true)}
                        >
                            Install
                        </button>
                        <button
                            type="button"
                            className="text-link-btn"
                            disabled={busy}
                            /* run() shows its own failure */
                            onClick={() => void run(api.notNow)}
                        >
                            Not now
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
