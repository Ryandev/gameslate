/*
 * A plugin's credits (SETTINGS-53, #32): its author, who made what it is built on, and its
 * third-party notices. Shown in a Credits dropdown on its card in Settings → Plugins, and under
 * its name in About. Every word is the plugin author's: it renders as text, and a link carries
 * its real host beside it, in its own left-to-right run, whole and never cut short.
 */
import { creditHost, creditUrlProblem, type PluginCredit, type PluginView } from '@gameslate/sdk';

/** The address a plugin's THIRD_PARTY_NOTICES.md is served at by the daemon. */
export const pluginNoticesUrl = (pluginId: string) =>
    `/api/plugin-notices/${encodeURIComponent(pluginId)}`;

/** Whether a plugin has anything to credit: an author, credits or notices. */
export const hasCredits = (p: PluginView): boolean =>
    p.author !== null || p.credits.length > 0 || p.notices;

/** A credit's name, a link only when its URL passes the manifest's rule (the view's schema
 * checked it already: this holds should anything reach here another way). */
export function CreditLink({ credit }: { credit: PluginCredit }) {
    const { url } = credit;
    if (url === undefined || creditUrlProblem(url) !== null)
        return <span className="credit-name">{credit.name}</span>;
    return (
        <>
            <a className="credit-name" href={url} target="_blank" rel="noreferrer noopener">
                {credit.name}
            </a>{' '}
            <bdi dir="ltr" className="credit-host">
                {creditHost(url)}
            </bdi>
        </>
    );
}

/** The plugin's author, its credits and its notices link. */
export function PluginCreditList({ plugin }: { plugin: PluginView }) {
    return (
        <div className="plugin-credits-list">
            {plugin.author !== null && <p className="credit-author">By {plugin.author}</p>}
            {plugin.credits.length > 0 && (
                <ul>
                    {plugin.credits.map((c, i) => (
                        /* two credits may share a name */
                        <li key={i} className="credit">
                            <span className="credit-head">
                                <CreditLink credit={c} />
                            </span>
                            <span className="credit-for">{c.for}</span>
                        </li>
                    ))}
                </ul>
            )}
            {plugin.notices && (
                <a
                    className="credit-notices"
                    href={pluginNoticesUrl(plugin.id)}
                    target="_blank"
                    rel="noreferrer"
                >
                    Third-party notices
                </a>
            )}
        </div>
    );
}

/** Settings → Plugins: the card's Credits dropdown, when there is anything to credit. */
export function CreditsDropdown({ plugin }: { plugin: PluginView }) {
    if (!hasCredits(plugin)) return null;
    return (
        <details
            className="plugin-credits"
            onToggle={e => {
                /* what opens comes into view (docs/game-skins.md, UI checklist 11) */
                if (e.currentTarget.open)
                    e.currentTarget.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }}
        >
            <summary>Credits</summary>
            <PluginCreditList plugin={plugin} />
        </details>
    );
}
