import type { ManualSection } from '@gameslate/sdk';
import { spoilerKey } from '@gameslate/sdk';
import { entryIconSrc } from '../prompt/guide-context.js';
import { EntryDetails } from '../widgets/EntryDetails.js';
import { listedViews, sectionViews } from '../widgets/ReferenceSections.js';
import { RevealButton, useSpoilers } from '../widgets/Spoilers.js';
import { anyPicture, EntryGrid } from './EntryGrid.js';
import type { PageProps } from './pages.js';
import { Silhouette } from './Silhouette.js';

type Items = Extract<ManualSection, { kind: 'items' }>;

/** `items` (REFMAN-31): relics, weapons or spells as the enemy grid draws them (cards where none has a picture); a held-back one is its
 * silhouette, its number, a "?" and its area. */
export function ItemsPage({
    section,
    reference,
    state,
    ctx,
    guide,
}: PageProps & { section: Items }) {
    const { scope } = useSpoilers();
    const sec = reference.find(r => r.id === section.ref);
    if (!sec) return null;
    const all = sectionViews(scope, sec, state, ctx);
    const listed = listedViews(sec, all);
    const number = (id: string) => all.findIndex(v => v.entry.id === id) + 1;
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            {sec.intro && <p className="ref-lede">{sec.intro}</p>}
            {anyPicture({ views: listed, guide }) ? (
                <EntryGrid
                    section={sec}
                    views={listed}
                    all={all}
                    state={state}
                    ctx={ctx}
                    guide={guide}
                />
            ) : (
                <div className="person-list">
                    {listed.map(v => {
                        const { entry } = v;
                        if (v.view === 'masked')
                            return (
                                <article key={entry.id} className="person-card relic-card is-held">
                                    <span className="relic-number">{number(entry.id)}</span>
                                    <Silhouette />
                                    <div className="person-text">
                                        <h4 className="ref-note-title">?</h4>
                                        {entry.area && <p className="person-area">{entry.area}</p>}
                                        <RevealButton
                                            revealKey={spoilerKey.reference(sec.id, entry.id)}
                                        />
                                    </div>
                                </article>
                            );
                        const icon = entryIconSrc(guide, entry);
                        return (
                            <article key={entry.id} className="person-card relic-card">
                                <span className="relic-number">{number(entry.id)}</span>
                                {icon ? (
                                    <img
                                        className="person-portrait"
                                        src={icon}
                                        alt=""
                                        loading="lazy"
                                    />
                                ) : (
                                    <Silhouette />
                                )}
                                <div className="person-text">
                                    <h4 className="ref-note-title">{entry.title}</h4>
                                    {entry.summary && <p>{entry.summary}</p>}
                                    <EntryDetails
                                        entry={entry}
                                        state={state}
                                        ctx={ctx}
                                        guide={guide}
                                    />
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
