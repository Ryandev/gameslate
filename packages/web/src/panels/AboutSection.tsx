/* Settings → About (SETTINGS-20): what GameSlate is, its version, licence, source and credits,
 * each plugin's under its name (SETTINGS-53). */
import type { PluginView } from '@gameslate/sdk';
import type { ProblemFocus } from '../problem-focus.js';
import { PRODUCT_NAME } from '../brand.js';
import { CORE_VERSION, SOURCE_URL } from '../connection/version.js';
import { hasCredits, PluginCreditList } from './PluginCredits.js';
import { ProblemsBlock, useProblems } from './ProblemReport.js';

/* the fonts' licence, shipped with them (packages/web/public/fonts/); below the page's base, which
 * is `/` on the PC and a subfolder on GitHub Pages (the demo) */
const FONTS_LICENCE_URL = `${import.meta.env.BASE_URL}fonts/OFL.txt`;
/* the licences of the npm packages bundled into the app, written by the build (vite.config.ts) */
const APP_LICENCES_URL = `${import.meta.env.BASE_URL}THIRD_PARTY_LICENSES.txt`;
/* GameSlate's own licence and the plugin exception, copied in by the build (vite.config.ts) */
const LICENCE_URL = `${import.meta.env.BASE_URL}LICENSE.txt`;
const PLUGIN_EXCEPTION_URL = `${import.meta.env.BASE_URL}PLUGIN-EXCEPTION.txt`;

export function AboutSection(props: {
    plugins: readonly PluginView[] | undefined;
    /** whether this is the PC's own page, which alone sees a plugin's own words (REPORTS-26) */
    onThePc: boolean;
    /** the problem a stopped line's Details opened About at (REPORTS-25) */
    focus?: ProblemFocus | null;
}) {
    const credited = (props.plugins ?? []).filter(hasCredits);
    const problems = useProblems(props.onThePc, props.focus?.seq);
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
                    {/* SETTINGS-53: each plugin's credits under its name */}
                    {credited.map(p => (
                        <div key={p.id} className="about-plugin">
                            <p className="about-plugin-name">{p.name}</p>
                            <PluginCreditList plugin={p} />
                        </div>
                    ))}
                </div>
                <ProblemsBlock {...problems} focus={props.focus ?? null} />
            </div>
        </div>
    );
}
