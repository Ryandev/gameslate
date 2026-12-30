import type { ReactNode } from 'react';
import type { PackData, GameState } from '@mabelguide/sdk';
import { createEvaluationContext, referenceNow } from '@mabelguide/sdk';
import { packHasReference } from '../widgets/common.js';
import { ReferenceSections } from '../widgets/ReferenceSections.js';
import type { GuideContext } from '../prompt/guide-context.js';
import type { PanelChromeProps } from './PanelChrome.js';
import type { ActorNotes, ActorPictureSrc } from '../notes/actorNotes.js';
import type { EnemyFocus } from '../hooks/useEnemyFocus.js';
import { ActorSection } from '../widgets/ActorSection.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { PackPending } from '../widgets/PackPending.js';
import { ManualRef, offeredSections } from '../manual/ManualRef.js';

interface ReferencePanelProps extends PanelChromeProps {
    /** the line that says the pictures need a rebuild (MAP-101), or nothing */
    rebuildNotice?: ReactNode;
    pack: PackData | undefined;
    /** the pack has not answered yet: the page says so rather than stand blank (SHELL-30) */
    packLoading: boolean;
    gameState: GameState | null;
    /** open/closed per section, keyed `${packId}:${sectionId}` */
    refOpen: Record<string, boolean>;
    onToggleSection: (key: string, current: boolean) => void;
    guide: GuideContext;
    /** the pack's actor facts, once built: its Ref list of them (QUEST-09) */
    actorNotes: ActorNotes | null;
    /** each actor's picture, once built (QUEST-11) */
    actorPictureSrc: ActorPictureSrc;
    /** the enemy an item's "Dropped by" name asked to open (ITEMS-94) */
    enemyFocus?: EnemyFocus | null;
    /** the ask is applied: the app drops it */
    onEnemyApplied?: () => void;
}

/** Quick Reference: the pack's catalogue reference sections, as accordions. */
export function ReferencePanel(props: ReferencePanelProps) {
    const { scope } = useSpoilers();
    const { pack, gameState, refOpen } = props;
    if (!pack && props.packLoading)
        return (
            <section className="standalone-panel inv-panel quickref-panel">
                <div className="p-body">
                    {props.titleStrip}
                    <PackPending what="reference" />
                </div>
            </section>
        );
    if (!pack || !packHasReference(pack, props.actorNotes !== null, gameState)) return null;
    const ctx = gameState ? createEvaluationContext(pack.catalogue, gameState) : {};
    const actorRef = pack.catalogue.actorNotes?.reference;
    /* REFMAN-25: a pack with no manual page to offer is drawn as before */
    const manual = offeredSections(
        pack,
        gameState,
        props.actorNotes ? Object.keys(props.actorNotes).length : 0,
        scope.level === 'all',
    );
    if (manual.length > 0)
        return (
            <section className="standalone-panel inv-panel quickref-panel ref-manual">
                <div className="p-body">
                    {props.titleStrip}
                    {props.rebuildNotice}
                    <ManualRef
                        pack={pack}
                        sections={manual}
                        state={gameState}
                        guide={props.guide}
                        actorNotes={props.actorNotes}
                        actorPictureSrc={props.actorPictureSrc}
                        enemyFocus={props.enemyFocus ?? null}
                        onEnemyApplied={props.onEnemyApplied}
                    />
                </div>
            </section>
        );
    return (
        <section className="standalone-panel inv-panel quickref-panel">
            <div className="p-body">
                {props.titleStrip}
                {props.rebuildNotice}
                <ReferenceSections
                    sections={referenceNow(pack.catalogue.reference, gameState, ctx)}
                    state={gameState}
                    ctx={ctx}
                    isOpen={sec => refOpen[`${pack.id}:${sec.id}`] ?? Boolean(sec.defaultOpen)}
                    onToggle={(sec, open) => props.onToggleSection(`${pack.id}:${sec.id}`, open)}
                    guide={props.guide}
                />
                {actorRef && props.actorNotes && (
                    <ActorSection
                        section={actorRef}
                        notes={props.actorNotes}
                        state={gameState}
                        open={refOpen[`${pack.id}:${actorRef.id}`] ?? false}
                        onToggle={open => props.onToggleSection(`${pack.id}:${actorRef.id}`, open)}
                        pictureSrc={props.actorPictureSrc}
                        focus={props.enemyFocus ?? null}
                        onFocusApplied={props.onEnemyApplied}
                    />
                )}
            </div>
        </section>
    );
}
