import type { PackData, GameState } from '@gameslate/sdk';
import { createEvaluationContext } from '@gameslate/sdk';
import { IconBook } from '../icons.js';
import { packHasReference } from '../widgets/common.js';
import { ReferenceSections } from '../widgets/ReferenceSections.js';
import type { GuideContext } from '../guide-context.js';
import type { PanelChromeProps } from './PanelChrome.js';
import { PanelHeader } from './PanelChrome.js';

interface ReferencePanelProps extends PanelChromeProps {
    pack: PackData | undefined;
    gameState: GameState | null;
    /** open/closed per section, keyed `${packId}:${sectionId}` */
    refOpen: Record<string, boolean>;
    onToggleSection: (key: string, current: boolean) => void;
    guide: GuideContext;
}

/** Quick Reference: the pack's catalogue reference sections, as accordions. */
export function ReferencePanel(props: ReferencePanelProps) {
    const { pack, gameState, refOpen } = props;
    if (!pack || !packHasReference(pack)) return null;
    const ctx = gameState ? createEvaluationContext(pack.catalogue, gameState) : {};
    return (
        <section className="standalone-panel inv-panel quickref-panel">
            <PanelHeader {...props} icon={<IconBook />} title="Quick Reference" />
            <div className="p-body">
                <ReferenceSections
                    sections={pack.catalogue.reference}
                    state={gameState}
                    ctx={ctx}
                    isOpen={sec => refOpen[`${pack.id}:${sec.id}`] ?? Boolean(sec.defaultOpen)}
                    onToggle={(sec, open) => props.onToggleSection(`${pack.id}:${sec.id}`, open)}
                    guide={props.guide}
                />
            </div>
        </section>
    );
}
