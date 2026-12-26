import type { ManualSection } from '@gameslate/sdk';
import { PadPanel } from '../pad/PadPanel.js';
import { padNeedName, padRowView } from '../pad/padSpoilers.js';
import { listedViews, sectionViews } from '../widgets/ReferenceSections.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import type { PageProps } from './pages.js';

type Controls = Extract<ManualSection, { kind: 'controls' }>;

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
                rowView={padRowView(state, ctx)}
                needName={padNeedName(scope, guide.itemLabel, state, ctx)}
            />
            {shown.length === 0 && state !== null && (
                <p className="empty-note">Nothing unlocked yet.</p>
            )}
        </div>
    );
}
