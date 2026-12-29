/* Settings → About (SETTINGS-20): what GameSlate is, its version, licence, source and its own
 * credits, and a link to each plugin's page, where that plugin's credits are (SETTINGS-824). */
import type { PluginView } from '@gameslate/sdk';
import { PRODUCT_NAME } from '../brand.js';
import { CORE_VERSION, SOURCE_URL } from '../connection/version.js';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import { SettingsIcon } from './SettingsIcons.js';

/* the fonts' licence, shipped with them (packages/web/public/fonts/); below the page's base, which
 * is `/` on the PC and a subfolder on GitHub Pages (the demo) */
const FONTS_LICENCE_URL = `${import.meta.env.BASE_URL}fonts/OFL.txt`;
/* the licences of the npm packages bundled into the app, written by the build (vite.config.ts) */
const APP_LICENCES_URL = `${import.meta.env.BASE_URL}THIRD_PARTY_LICENSES.txt`;
/* GameSlate's own licence and the plugin exception, copied in by the build (vite.config.ts) */
const LICENCE_URL = `${import.meta.env.BASE_URL}LICENSE.txt`;
const PLUGIN_EXCEPTION_URL = `${import.meta.env.BASE_URL}PLUGIN-EXCEPTION.txt`;

export function AboutSection(props: { plugins: readonly PluginView[] | undefined }) {
    return (
        <div className="settings-section about-section">
            {/* one block of text, not a card per fact (the maintainer, 2026-12-12) */}
            <div className="settings-plate about-text">
                <p>
                    {PRODUCT_NAME} is a second screen for PC games: maps, items, missions and help,
                    live from the game you&apos;re playing.
                </p>
                <p className="about-version">Version {CORE_VERSION}</p>
                <p>
                    Free and open source, with no warranty. If you paid for {PRODUCT_NAME}, you were
                    charged by someone else: ask them for a refund.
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
                            <a href={LICENCE_URL} target="_blank" rel="noreferrer">
                                {PRODUCT_NAME}: GNU GPL, version 3 or later
                            </a>
                        </li>
                        <li>
                            <a href={PLUGIN_EXCEPTION_URL} target="_blank" rel="noreferrer">
                                Plugins may carry any licence
                            </a>
                        </li>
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
                    </ul>
                </div>
                <AboutPlugins plugins={props.plugins} />
            </div>
        </div>
    );
}

/** SETTINGS-824: each plugin a row that opens its page (its credits are there, SETTINGS-315), or a
 * line saying none is installed; nothing until the list is known. */
function AboutPlugins(props: { plugins: readonly PluginView[] | undefined }) {
    const { plugins } = props;
    if (plugins === undefined) return null;
    if (plugins.length === 0)
        return <div className="about-plugins about-plugins-none">No plugins are installed.</div>;
    return (
        <div className="about-plugins">
            <span>Plugins</span>
            <ul className="settings-list">
                {plugins.map(p => (
                    <li key={p.id}>
                        <a
                            className="settings-row"
                            href={hashOfPluginPlace({ id: p.id, credits: false })}
                        >
                            <span className="settings-row-title">{p.name}</span>
                            <span className="settings-chevron">
                                <SettingsIcon name="chevron" size={16} />
                            </span>
                        </a>
                    </li>
                ))}
            </ul>
        </div>
    );
}
