import type { ManualSection } from '@mabelguide/sdk';
import { spoilerKey } from '@mabelguide/sdk';
import { EntryDetails } from '../widgets/EntryDetails.js';
import { entryIconSrc } from '../prompt/guide-context.js';
import { listedViews, sectionViews, type EntryView } from '../widgets/ReferenceSections.js';
import { RevealButton, useSpoilers } from '../widgets/Spoilers.js';
import { AskThis } from './AskThis.js';
import type { PageProps } from './pages.js';
import { Silhouette } from './Silhouette.js';

type People = Extract<ManualSection, { kind: 'people' }>;

/* A held-back person: a silhouette (where it has a picture) and a "?", and the area where there is one, never the name,
 * the portrait or any line of text (REFMAN-28). */
function HeldCard({
    area,
    revealKey,
    hasPicture,
}: {
    area: string | undefined;
    revealKey: string;
    /** the entry has a picture the setting keeps back: its outline stands for it, else nothing does */
    hasPicture: boolean;
}) {
    return (
        <article className="person-card is-held">
            {hasPicture && <Silhouette />}
            <div className="person-text">
                <h4 className="ref-note-title">?</h4>
                {area && <p className="person-area">{area}</p>}
                <RevealButton revealKey={revealKey} />
            </div>
        </article>
    );
}

function PersonCard({
    view,
    portrait,
    page,
}: {
    view: EntryView;
    portrait: string | null;
    page: Pick<PageProps, 'state' | 'ctx' | 'guide'>;
}) {
    const { entry } = view;
    return (
        <article className="person-card">
            {portrait && <img className="person-portrait" src={portrait} alt="" loading="lazy" />}
            <div className="person-text">
                <h4 className="ref-note-title">{entry.title}</h4>
                {entry.summary && <p>{entry.summary}</p>}
                <EntryDetails entry={entry} {...page} />
                <AskThis guide={page.guide} title={entry.title} />
            </div>
        </article>
    );
}

/** `people` (REFMAN-28): a card for each person of the section. */
export function PeoplePage({
    section,
    reference,
    state,
    ctx,
    guide,
}: PageProps & { section: People }) {
    const { scope } = useSpoilers();
    const sec = reference.find(r => r.id === section.ref);
    if (!sec) return null;
    const views = listedViews(sec, sectionViews(scope, sec, state, ctx));
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            {sec.intro && <p className="ref-lede">{sec.intro}</p>}
            <div className="person-list">
                {views.map(v =>
                    v.view === 'masked' ? (
                        <HeldCard
                            key={v.entry.id}
                            area={v.entry.area}
                            hasPicture={entryIconSrc(guide, v.entry) !== null}
                            revealKey={spoilerKey.reference(sec.id, v.entry.id)}
                        />
                    ) : (
                        <PersonCard
                            key={v.entry.id}
                            view={v}
                            portrait={entryIconSrc(guide, v.entry)}
                            page={{ state, ctx, guide }}
                        />
                    ),
                )}
            </div>
        </div>
    );
}
