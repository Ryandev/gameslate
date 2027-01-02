import { useEffect, useRef, useState } from 'react';
import {
    createEvaluationContext,
    evaluate,
    listedManualSections,
    manualSectionRevealed,
    referenceNow,
    type GameState,
    type ManualSection,
    type PackData,
} from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import type { ActorNotes, ActorPictureSrc } from '../notes/actorNotes.js';
import type { EnemyFocus } from '../hooks/useEnemyFocus.js';
import { ManualBar } from './ManualBar.js';
import type { ActorsWait } from './actorsWait.js';
import { drawPage, hasPage } from './pages.js';

/** The sections the bar offers now: the pack's listed ones (REFMAN-04) that have a page (REFMAN-26)
 * and whose own `revealWhen` lets them be seen (REFMAN-46). */
export function offeredSections(
    pack: PackData,
    state: GameState | null,
    actors: { count: number; wait?: ActorsWait | null | undefined },
    showsAll = false,
): ManualSection[] {
    const { count: actorCount, wait: actorsWait } = actors;
    const { manual, reference } = pack.catalogue;
    if (!manual) return [];
    const ctx = state ? createEvaluationContext(pack.catalogue, state) : {};
    const drawn = new Set(referenceNow(reference, state, ctx).flatMap(s => s.entries));
    return listedManualSections(manual, reference, {
        shown: e => drawn.has(e),
        actorCount,
        actorsAwaitMaps: actorsWait ? pack.catalogue.actorNotes?.reference?.id : undefined,
        whenHolds: c => !c || !state || evaluate(c, state, ctx) !== 'unmet',
    })
        .filter(hasPage)
        .filter(s =>
            manualSectionRevealed(s, {
                /* a title can be a spoiler: nothing read is unmet, not shown */
                result: s.revealWhen && state ? evaluate(s.revealWhen, state, ctx) : 'unknown',
                showsAll,
            }),
        );
}

/** The nearest ancestor that scrolls, or null when the page itself does. */
function scroller(el: HTMLElement | null): HTMLElement | null {
    for (let p = el?.parentElement; p; p = p.parentElement)
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
    return null;
}

/** A name in an item's "Dropped by" line brings the bestiary page of the enemy list to the front. */
function usePageOfEnemy(p: {
    focus: EnemyFocus | null;
    sections: readonly ManualSection[];
    actorId: string | undefined;
    pick: (id: string) => void;
    applied: (() => void) | undefined;
}) {
    const latest = useRef(p);
    latest.current = p;
    const seq = p.focus?.seq ?? 0;
    useEffect(() => {
        if (seq === 0) return;
        const l = latest.current;
        const page = l.sections.find(s => s.kind === 'bestiary' && s.ref === l.actorId);
        /* no bestiary page to open it on: the ask is dropped, not kept for a later visit */
        if (page) l.pick(page.id);
        else l.applied?.();
    }, [seq]);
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
    /** what the actor list waits on while the maps are not built (REFMAN-53) */
    actorsWait?: ActorsWait | null;
    /** the enemy an item's "Dropped by" name asked to open: the bestiary page comes to the front */
    enemyFocus?: EnemyFocus | null;
    /** the ask is applied: the app drops it */
    onEnemyApplied?: () => void;
}) {
    const { pack, sections, state, guide, actorNotes, actorPictureSrc } = props;
    const focus = props.enemyFocus ?? null;
    const [picked, setPicked] = useState<string | null>(null);
    const section = sections.find(s => s.id === picked) ?? sections[0];
    usePageOfEnemy({
        focus,
        sections,
        actorId: pack.catalogue.actorNotes?.reference?.id,
        pick: setPicked,
        applied: props.onEnemyApplied,
    });
    const top = useRef<HTMLDivElement>(null);
    const shown = useRef(section?.id);
    /* REFMAN-35: a new page opens at its top, not where the last one was read to */
    useEffect(() => {
        if (shown.current === section?.id) return;
        shown.current = section?.id;
        const box = scroller(top.current);
        if (box) box.scrollTop = 0;
        else window.scrollTo(0, 0);
    }, [section?.id]);
    if (!section) return null;
    const ctx = state ? createEvaluationContext(pack.catalogue, state) : {};
    const actorSection = pack.catalogue.actorNotes?.reference;
    const actors =
        actorNotes && actorSection
            ? {
                  section: actorSection,
                  notes: actorNotes,
                  pictureSrc: actorPictureSrc,
                  focus,
                  onFocusApplied: props.onEnemyApplied,
              }
            : null;
    return (
        <div ref={top}>
            <ManualBar sections={sections} current={section.id} onPick={setPicked} />
            <div className="ref-page" role="region" aria-label={section.title}>
                {drawPage(section, {
                    reference: referenceNow(pack.catalogue.reference, state, ctx),
                    state,
                    ctx,
                    guide,
                    actors,
                    actorsWait: props.actorsWait ?? null,
                })}
            </div>
        </div>
    );
}
