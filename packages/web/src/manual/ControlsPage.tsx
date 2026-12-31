import type { ManualSection, ReferenceEntry, ReferenceRow } from '@mabelguide/sdk';
import { spoilerKey } from '@mabelguide/sdk';
import { PadPanel } from '../pad/PadPanel.js';
import { padNeedMissing, padNeedName, padRowView } from '../pad/padSpoilers.js';
import { listedViews, sectionViews } from '../widgets/ReferenceSections.js';
import { EntryDetails } from '../widgets/EntryDetails.js';
import { RevealButton, useSpoilers } from '../widgets/Spoilers.js';
import type { PageProps } from './pages.js';

type Controls = Extract<ManualSection, { kind: 'controls' }>;

const onPad = (r: ReferenceRow): boolean => (r.buttons?.length ?? 0) > 0;

/** An entry with words the pad has no place for: Hearts, Levels and Save rooms (no button at all),
 * and what a form costs or its notes, beside its buttons (REFMAN-29). The rows on the pad are the
 * pad's own; the rest of an entry is a folded card. */
const hasWords = (e: ReferenceEntry): boolean =>
    Boolean(e.summary ?? e.where ?? e.needsText ?? e.reward) ||
    (e.notes?.length ?? 0) > 0 ||
    (e.uses?.length ?? 0) > 0 ||
    (e.rows ?? []).length === 0 ||
    (e.rows ?? []).some(r => !onPad(r));

/** `controls` (REFMAN-29): the pad of #537 for the section's entries; no second pad is drawn. */
export function ControlsPage({
    section,
    reference,
    state,
    ctx,
    guide,
}: PageProps & { section: Controls }) {
    const { scope } = useSpoilers();
    const sec = reference.find(r => r.id === section.ref);
    if (!sec) return null;
    const views = sectionViews(scope, sec, state, ctx);
    const shown = listedViews(sec, views);
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            {sec.intro && <p className="ref-lede">{sec.intro}</p>}
            <PadPanel
                pad={section.pad ?? sec.pad}
                entries={sec.entries}
                view={e => views.find(v => v.entry.id === e.id)?.view ?? 'withheld'}
                rowView={padRowView(scope.level, state, ctx)}
                needName={padNeedName(scope, guide.itemLabel, state, ctx)}
                needMissing={padNeedMissing(state, ctx)}
            />
            {shown
                .filter(v => hasWords(v.entry))
                .map(({ entry, view }) =>
                    view === 'masked' ? (
                        <div key={entry.id} className="ctl-card is-held">
                            <h4 className="ref-note-title">?</h4>
                            {entry.area && <p className="person-area">{entry.area}</p>}
                            <RevealButton revealKey={spoilerKey.reference(sec.id, entry.id)} />
                        </div>
                    ) : (
                        <details key={entry.id} className="ctl-card">
                            <summary>{entry.title}</summary>
                            {entry.summary && <p>{entry.summary}</p>}
                            <EntryDetails
                                entry={{ ...entry, rows: entry.rows?.filter(r => !onPad(r)) ?? [] }}
                                state={state}
                                ctx={ctx}
                                guide={guide}
                            />
                        </details>
                    ),
                )}
            {shown.length === 0 && state !== null && (
                <p className="empty-note">Nothing unlocked yet.</p>
            )}
        </div>
    );
}
