import type { ManualSection, ReferenceSection } from '@gameslate/sdk';
import { useSpoilers, UnseenRow } from '../widgets/Spoilers.js';
import { listedViews, sectionViews, type EntryView } from '../widgets/ReferenceSections.js';
import { spoilerKey } from '@gameslate/sdk';
import type { PageProps } from './pages.js';

type Story = Extract<ManualSection, { kind: 'story' }>;

function Passage({ section, views }: { section: ReferenceSection; views: EntryView[] }) {
    return (
        <section className="ref-passage" aria-label={section.title}>
            <h3 className="ref-page-heading">{section.title}</h3>
            {section.intro && <p className="ref-lede">{section.intro}</p>}
            {views.map(v =>
                v.view === 'masked' ? (
                    <UnseenRow
                        key={v.entry.id}
                        revealKey={spoilerKey.reference(section.id, v.entry.id)}
                    />
                ) : (
                    <article key={v.entry.id} className="ref-note">
                        <h4 className="ref-note-title">{v.entry.title}</h4>
                        {v.entry.summary && <p>{v.entry.summary}</p>}
                        {v.entry.notes?.map((n, i) => (
                            <p key={i}>{n}</p>
                        ))}
                    </article>
                ),
            )}
        </section>
    );
}

/** `story` (REFMAN-23): the backstory, then "The story so far", which grows with the save as each
 * entry's own `when` and `revealWhen` are met. */
export function StoryPage({ section, reference, state, ctx }: PageProps & { section: Story }) {
    const { scope } = useSpoilers();
    const passages = [section.ref, section.soFar].flatMap(id => {
        const sec = reference.find(r => r.id === id);
        return sec ? [{ sec, views: listedViews(sec, sectionViews(scope, sec, state, ctx)) }] : [];
    });
    return (
        <div className="ref-page-body">
            {passages.map(p => (
                <Passage key={p.sec.id} section={p.sec} views={p.views} />
            ))}
        </div>
    );
}
