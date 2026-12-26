import type { ManualSection } from '@gameslate/sdk';
import { ActorSection } from '../widgets/ActorSection.js';
import type { PageProps } from './pages.js';

type Bestiary = Extract<ManualSection, { kind: 'bestiary' }>;

/** `bestiary` (REFMAN-33): the enemy grid of #533, drawn bare under the page's own heading. It is
 * the one list with no search box (REFMAN-16): it has its filter chips alone. */
export function BestiaryPage({ section, state, actors }: PageProps & { section: Bestiary }) {
    if (!actors || actors.section.id !== section.ref) return null;
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            <ActorSection
                bare
                section={actors.section}
                notes={actors.notes}
                state={state}
                open
                onToggle={() => undefined}
                pictureSrc={actors.pictureSrc}
            />
        </div>
    );
}
