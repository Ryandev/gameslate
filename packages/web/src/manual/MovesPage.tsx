import type { ManualSection } from '@mabelguide/sdk';
import { getReferenceEntryStatus, spoilerKey } from '@mabelguide/sdk';
import { DoneMark } from '../widgets/GuideBits.js';
import { EntryDetails, Sequence } from '../widgets/EntryDetails.js';
import { listedViews, sectionViews } from '../widgets/ReferenceSections.js';
import { RevealButton, useSpoilers } from '../widgets/Spoilers.js';
import { mostlyPictures, EntryGrid } from './EntryGrid.js';
import { AskThis } from './AskThis.js';
import type { PageProps } from './pages.js';

type Moves = Extract<ManualSection, { kind: 'moves' }>;

/** `moves` (REFMAN-32): a card each with its name, its arrows (the one `Sequence`), what it does,
 * and "Cast" once the game says so. A held-back one is a "?" and its area, nothing else. */
export function MovesPage({
    section,
    reference,
    state,
    ctx,
    guide,
}: PageProps & { section: Moves }) {
    const { scope } = useSpoilers();
    const sec = reference.find(r => r.id === section.ref);
    if (!sec) return null;
    const all = sectionViews(scope, sec, state, ctx);
    const listed = listedViews(sec, all);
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
                                <article key={entry.id} className="move-card is-held">
                                    <h4 className="ref-note-title">?</h4>
                                    {entry.area && <p className="person-area">{entry.area}</p>}
                                    <RevealButton
                                        revealKey={spoilerKey.reference(sec.id, entry.id)}
                                    />
                                </article>
                            );
                        const cast =
                            state !== null &&
                            Boolean(entry.item ?? entry.done) &&
                            getReferenceEntryStatus(entry, state, ctx) === 'done';
                        return (
                            <article key={entry.id} className="move-card">
                                <div className="move-head">
                                    <h4 className="ref-note-title">{entry.title}</h4>
                                    {cast && (
                                        <span className="move-cast">
                                            <DoneMark label="Cast" />
                                            Cast
                                        </span>
                                    )}
                                </div>
                                {entry.sequence && <Sequence steps={entry.sequence} />}
                                {entry.summary && <p>{entry.summary}</p>}
                                <EntryDetails entry={entry} state={state} ctx={ctx} guide={guide} />
                                <AskThis guide={guide} title={entry.title} />
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
