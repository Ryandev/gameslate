import type { ManualSection } from '@gameslate/sdk';
import type { PageProps } from './pages.js';

type OnScreen = Extract<ManualSection, { kind: 'onScreen' }>;

/** `onScreen` (REFMAN-30): the game's display, the pack's picture (or our plain frame) with each
 * callout's number at its `at`, and the callouts listed in order. Never held back. */
export function OnScreenPage({ section, guide }: PageProps & { section: OnScreen }) {
    const picture = guide.iconSrc(section.picture);
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            <div className="screen-figure">
                {picture ? (
                    <img className="screen-picture" src={picture} alt="" />
                ) : (
                    <div className="screen-frame" aria-hidden="true" />
                )}
                {section.callouts.map((c, i) => (
                    <span
                        key={c.label}
                        className="screen-mark"
                        style={{ left: `${c.at[0] * 100}%`, top: `${c.at[1] * 100}%` }}
                    >
                        {i + 1}
                    </span>
                ))}
            </div>
            <ol className="screen-callouts">
                {section.callouts.map((c, i) => {
                    const icon = c.icon ? guide.iconSrc(c.icon) : null;
                    return (
                        <li key={c.label} className="screen-callout" value={i + 1}>
                            {icon && <img className="callout-icon" src={icon} alt="" />}
                            <div>
                                <strong className="callout-label">{c.label}</strong>
                                <p>{c.text}</p>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
