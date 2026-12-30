import type { Reward } from '@mabelguide/sdk';
import type { ReactNode } from 'react';

/*
 * An entry's facts, each on its own labelled line and always in this order: where it is, what it
 * takes, what it gives (design rule 10). One component wherever an entry opens: a checklist row
 * (ITEMS-32), an item's details (ITEMS-34) and a Ref entry (QUEST-07), so they read alike. A fact
 * the pack didn't give is left out, and an entry with none says nothing rather than a placeholder.
 */

type FactKind = 'where' | 'droppedBy' | 'needs' | 'reward';
const LABEL: Record<FactKind, string> = {
    where: 'Where',
    droppedBy: 'Dropped by',
    needs: 'Needs',
    reward: 'Reward',
};

function Fact({ kind, children }: { kind: FactKind; children: ReactNode }) {
    return (
        <>
            <dt className="fact-lbl">{LABEL[kind]}</dt>
            <dd className={`fact is-${kind}`}>{children}</dd>
        </>
    );
}

/* ITEMS-35: a reward in tiers is one line a tier, the count first, as the maintainer wrote it */
function RewardText({ reward }: { reward: Reward }) {
    if (typeof reward === 'string') return reward;
    return (
        <ul className="fact-tiers">
            {reward.map(t => (
                <li key={t.count}>
                    <span className="fact-tier-count">{t.count}</span>
                    {` · ${t.text}`}
                </li>
            ))}
        </ul>
    );
}

export interface FactLinesProps {
    where?: string | undefined;
    /** the enemies that drop it, or the pack's sentence (ITEMS-93): after Where, before Needs */
    droppedBy?: ReactNode;
    /** a requirement in words, before the items */
    needsText?: string | null | undefined;
    /** the needed items, drawn held or not; absent when there are none */
    needItems?: ReactNode;
    reward?: Reward | undefined;
}

export function FactLines({ where, droppedBy, needsText, needItems, reward }: FactLinesProps) {
    const hasNeeds = Boolean(needsText) || Boolean(needItems);
    if (!where && !droppedBy && !hasNeeds && !reward) return null;
    return (
        <dl className="facts">
            {where && <Fact kind="where">{where}</Fact>}
            {droppedBy && <Fact kind="droppedBy">{droppedBy}</Fact>}
            {hasNeeds && (
                <Fact kind="needs">
                    {needsText && <span className="fact-needs-text">{needsText}</span>}
                    {needItems}
                </Fact>
            )}
            {reward && (
                <Fact kind="reward">
                    <RewardText reward={reward} />
                </Fact>
            )}
        </dl>
    );
}
