import { useState } from 'react';
import {
    createEvaluationContext,
    evaluate,
    listedManualSections,
    referenceNow,
    type GameState,
    type ManualSection,
    type PackData,
} from '@gameslate/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import type { ActorNotes, ActorPictureSrc } from '../notes/actorNotes.js';
import { ManualBar } from './ManualBar.js';
import { drawPage, hasPage } from './pages.js';

/** The sections the bar offers now: the pack's listed ones (REFMAN-04) that have a page (REFMAN-26). */
export function offeredSections(
    pack: PackData,
    state: GameState | null,
    actorCount: number,
): ManualSection[] {
    const { manual, reference } = pack.catalogue;
    if (!manual) return [];
    const ctx = state ? createEvaluationContext(pack.catalogue, state) : {};
    const drawn = new Set(referenceNow(reference, state, ctx).flatMap(s => s.entries));
    return listedManualSections(manual, reference, {
        shown: e => drawn.has(e),
        actorCount,
        whenHolds: c => !c || !state || evaluate(c, state, ctx) !== 'unmet',
    }).filter(hasPage);
}

/** Ref as a game manual (#540): the sub bar and one page at a time. */
export function ManualRef(props: {
    pack: PackData;
    sections: readonly ManualSection[];
    state: GameState | null;
    guide: GuideContext;
    /** the pack's actor facts and each one's picture, for the bestiary (REFMAN-33) */
    actorNotes: ActorNotes | null;
    actorPictureSrc: ActorPictureSrc;
}) {
    const { pack, sections, state, guide, actorNotes, actorPictureSrc } = props;
    const [picked, setPicked] = useState<string | null>(null);
    const section = sections.find(s => s.id === picked) ?? sections[0];
    if (!section) return null;
    const ctx = state ? createEvaluationContext(pack.catalogue, state) : {};
    const story = sections.find(s => s.kind === 'story');
    const logo = pack.catalogue.manual?.logo;
    const actorSection = pack.catalogue.actorNotes?.reference;
    const actors =
        actorNotes && actorSection
            ? { section: actorSection, notes: actorNotes, pictureSrc: actorPictureSrc }
            : null;
    return (
        <>
            <ManualBar
                sections={sections}
                current={section.id}
                onPick={setPicked}
                logoSrc={logo ? guide.iconSrc(logo) : null}
                onLogo={story ? () => setPicked(story.id) : null}
            />
            <div className="ref-page" role="region" aria-label={section.title}>
                {drawPage(section, {
                    reference: referenceNow(pack.catalogue.reference, state, ctx),
                    state,
                    ctx,
                    guide,
                    actors,
                })}
            </div>
        </>
    );
}
