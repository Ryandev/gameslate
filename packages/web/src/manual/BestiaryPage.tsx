import type { ManualSection } from '@mabelguide/sdk';
import { ActorSection } from '../widgets/ActorSection.js';
import type { PageProps } from './pages.js';

type Bestiary = Extract<ManualSection, { kind: 'bestiary' }>;

/** `bestiary` (REFMAN-33): the enemy grid of #533, drawn bare under the page's own heading. It is
 * the one list with no search box (REFMAN-16): it has its filter chips alone. */
export function BestiaryPage({ section, state, actors }: PageProps & { section: Bestiary }) {
    const list = actors?.section.id === section.ref ? actors : null;
    /* the list is read from the player's own game as its maps are built: maps built before the
     * pack had one hold no names, and a blank page says nothing of why (REFMAN-52) */
    const built = Object.values(list?.notes ?? {}).some(n => n.name !== undefined);
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{section.title}</h3>
            {list && built ? (
                <ActorSection
                    bare
                    section={list.section}
                    notes={list.notes}
                    state={state}
                    open
                    onToggle={() => undefined}
                    pictureSrc={list.pictureSrc}
                    focus={list.focus ?? null}
                    onFocusApplied={list.onFocusApplied}
                />
            ) : (
                <p className="empty-note">
                    This list is read from your own game when its maps are built. Build the maps
                    again from the cog (⚙) to fill it in.
                </p>
            )}
        </div>
    );
}
