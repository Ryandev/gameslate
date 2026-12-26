import type { ManualSection } from '@gameslate/sdk';
import { entryIconSrc } from '../prompt/guide-context.js';
import { listedViews, sectionViews, type EntryView } from '../widgets/ReferenceSections.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import type { PageProps } from './pages.js';

type People = Extract<ManualSection, { kind: 'people' }>;

/* A held-back person: a silhouette and a "?", and the area where there is one, never the name,
 * the portrait or any line of text (REFMAN-28). */
function HeldCard({ area }: { area: string | undefined }) {
    return (
        <article className="person-card is-held">
            <svg className="person-silhouette" viewBox="0 0 48 64" aria-hidden="true">
                <circle cx="24" cy="18" r="11" />
                <path d="M4 64c0-18 8-28 20-28s20 10 20 28z" />
            </svg>
            <div className="person-text">
                <h4 className="ref-note-title">?</h4>
                {area && <p className="person-area">{area}</p>}
            </div>
        </article>
    );
}

function PersonCard({ view, portrait }: { view: EntryView; portrait: string | null }) {
    const { entry } = view;
    return (
        <article className="person-card">
            {portrait ? (
                <img className="person-portrait" src={portrait} alt="" loading="lazy" />
            ) : (
                <svg className="person-silhouette" viewBox="0 0 48 64" aria-hidden="true">
                    <circle cx="24" cy="18" r="11" />
                    <path d="M4 64c0-18 8-28 20-28s20 10 20 28z" />
                </svg>
            )}
            <div className="person-text">
                <h4 className="ref-note-title">{entry.title}</h4>
                {entry.summary && <p>{entry.summary}</p>}
                {entry.notes?.map((n, i) => (
                    <p key={i}>{n}</p>
                ))}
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
                        <HeldCard key={v.entry.id} area={v.entry.area} />
                    ) : (
                        <PersonCard
                            key={v.entry.id}
                            view={v}
                            portrait={entryIconSrc(guide, v.entry)}
                        />
                    ),
                )}
            </div>
        </div>
    );
}
