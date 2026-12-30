import type { ManualSection } from '@mabelguide/sdk';
import { spoilerKey } from '@mabelguide/sdk';
import { EntryDetails } from '../widgets/EntryDetails.js';
import { listedViews, sectionViews } from '../widgets/ReferenceSections.js';
import { RevealButton, useSpoilers } from '../widgets/Spoilers.js';
import { mostlyPictures, EntryGrid } from './EntryGrid.js';
import { AskThis } from './AskThis.js';
import type { PageProps } from './pages.js';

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
            {mostlyPictures({ views: listed, guide }) ? (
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
                                    <div className="person-text">
                                        <h4 className="ref-note-title">?</h4>
                                        {entry.area && <p className="person-area">{entry.area}</p>}
                                        <RevealButton
                                            revealKey={spoilerKey.reference(sec.id, entry.id)}
                                        />
                                    </div>
                                </article>
                            );
                        return (
                            <article key={entry.id} className="person-card relic-card">
                                <span className="relic-number">{number(entry.id)}</span>

                                <div className="person-text">
                                    <h4 className="ref-note-title">{entry.title}</h4>
                                    {entry.summary && <p>{entry.summary}</p>}
                                    <EntryDetails
                                        entry={entry}
                                        state={state}
                                        ctx={ctx}
                                        guide={guide}
                                    />
                                    <AskThis guide={guide} title={entry.title} />
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
