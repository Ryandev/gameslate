import { factLabelWords, type FactLabels, type FactLabelWords, type Reward } from '@mabelguide/sdk';
import type { ReactNode } from 'react';

/*
 * An entry's facts, each on its own labelled line and always in this order: where it is, what it
 * takes, what it gives (design rule 10). One component wherever an entry opens: a checklist row
 * (ITEMS-32), an item's details (ITEMS-34) and a Ref entry (QUEST-07), so they read alike. A fact
 * the pack didn't give is left out, and an entry with none says nothing rather than a placeholder.
 */

type FactKind = 'where' | 'droppedBy' | 'needs' | 'reward';

/* a list's own words (ITEMS-105) for the three it can rename; Dropped by is always its own */
function labelOf(kind: FactKind, words: FactLabelWords): string {
    switch (kind) {
        case 'where':
            return words.where;
        case 'needs':
            return words.needs;
        case 'reward':
            return words.reward;
        case 'droppedBy':
            return 'Dropped by';
    }
}

function Fact({
    kind,
    words,
    children,
}: {
    kind: FactKind;
    words: FactLabelWords;
    children: ReactNode;
}) {
    return (
        <>
            <dt className="fact-lbl">{labelOf(kind, words)}</dt>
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
    /** whose words the lines stand under: a list's `factLabels` (ITEMS-105); absent is a quest's */
    labels?: FactLabels | undefined;
}

/**
 * Which of the lines these arguments draw: the one place that says when a Needs line stands, for
 * `FactLines` and for a card that must not say a line twice (ITEMS-106).
 */
export function factsDrawn(
    props: Pick<FactLinesProps, 'where' | 'needsText' | 'needItems' | 'reward'>,
): { where: boolean; needs: boolean; reward: boolean } {
    return {
        where: Boolean(props.where),
        needs: Boolean(props.needsText) || Boolean(props.needItems),
        reward: Boolean(props.reward),
    };
}

export function FactLines({
    where,
    droppedBy,
    needsText,
    needItems,
    reward,
    labels,
}: FactLinesProps) {
    const hasNeeds = factsDrawn({ needsText, needItems }).needs;
    if (!where && !droppedBy && !hasNeeds && !reward) return null;
    const words = factLabelWords(labels);
    return (
        <dl className="facts">
            {where && (
                <Fact kind="where" words={words}>
                    {where}
                </Fact>
            )}
            {droppedBy && (
                <Fact kind="droppedBy" words={words}>
                    {droppedBy}
                </Fact>
            )}
            {hasNeeds && (
                <Fact kind="needs" words={words}>
                    {needsText && <span className="fact-needs-text">{needsText}</span>}
                    {needItems}
                </Fact>
            )}
            {reward && (
                <Fact kind="reward" words={words}>
                    <RewardText reward={reward} />
                </Fact>
            )}
        </dl>
    );
}
