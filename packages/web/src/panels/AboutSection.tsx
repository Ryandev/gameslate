/* Settings → About (SETTINGS-20): what GameSlate is, its version, licence, source and credits. */
import type { PluginView } from '@gameslate/sdk';
import { CORE_VERSION } from '../version.js';

export const SOURCE_URL = 'https://github.com/Ryandev/gameslate';
/* the fonts' licence, shipped with them (packages/web/public/fonts/) */
const FONTS_LICENCE_URL = '/fonts/OFL.txt';
/* the licences of the npm packages bundled into the app, written by the build (vite.config.ts) */
const APP_LICENCES_URL = '/THIRD_PARTY_LICENSES.txt';

/** The address a plugin's THIRD_PARTY_NOTICES.md is served at by the daemon. */
export const pluginNoticesUrl = (pluginId: string) =>
    `/api/plugin-notices/${encodeURIComponent(pluginId)}`;

export function AboutSection(props: { plugins: readonly PluginView[] | undefined }) {
    const withNotices = (props.plugins ?? []).filter(p => p.notices);
    return (
        <div className="settings-section about-section">
            {/* one block of text, not a card per fact (the maintainer, 2026-12-12) */}
            <div className="settings-plate about-text">
                <p>
                    GameSlate is a second screen for PC games: maps, items, missions and help, live
                    from the game you&apos;re playing.
                </p>
                <p className="about-version">Version {CORE_VERSION}</p>
                <p>
                    Free and open source (MIT licence). If you paid for GameSlate, you were charged
                    by someone else: ask them for a refund.
                </p>
                <p>
                    <a href={SOURCE_URL} target="_blank" rel="noreferrer">
                        Source, issues and plugins on GitHub
                    </a>
                </p>
                <p>
                    Not made or endorsed by any game&apos;s publisher. Game names belong to their
                    owners. Pictures are built on your PC from your own game files.
                </p>
                <div className="about-credits">
                    <span>Credits</span>
                    <ul>
                        <li>
                            <a href={FONTS_LICENCE_URL} target="_blank" rel="noreferrer">
                                Fonts: SIL Open Font License
                            </a>
                        </li>
                        <li>
                            <a href={APP_LICENCES_URL} target="_blank" rel="noreferrer">
                                Packages in the app: their licences
                            </a>
                        </li>
                        {withNotices.map(p => (
                            <li key={p.id}>
                                <a href={pluginNoticesUrl(p.id)} target="_blank" rel="noreferrer">
                                    {p.name}: third-party notices
                                </a>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    );
}
