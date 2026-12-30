import type { ManualSection } from '@mabelguide/sdk';
import type { PageProps } from './pages.js';

type OnScreen = Extract<ManualSection, { kind: 'onScreen' }>;

/** `onScreen` (REFMAN-30): the game's display, the pack's picture (or our plain frame) with each
 * placed callout's number at its `at`, and all the callouts listed in order. Never held back. */
export function OnScreenPage({ section, guide }: PageProps & { section: OnScreen }) {
    const picture = guide.iconSrc(section.picture);
    /* a number is a callout's place among those that have one; one with none is listed, unnumbered */
    const placed = section.callouts.flatMap(c => (c.at ? [{ c, at: c.at }] : []));
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            <div className="screen-figure">
                {picture ? (
                    <img className="screen-picture" src={picture} alt="" />
                ) : (
                    <div className="screen-frame" aria-hidden="true" />
                )}
                {placed.map(({ c, at }, i) => (
                    <span
                        key={c.label}
                        className="screen-mark"
                        style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }}
                    >
                        {i + 1}
                    </span>
                ))}
            </div>
            <ol className="screen-callouts">
                {section.callouts.map(c => {
                    const icon = c.icon ? guide.iconSrc(c.icon) : null;
                    return (
                        <li key={c.label} className={`screen-callout ${c.at ? '' : 'is-unplaced'}`}>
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
