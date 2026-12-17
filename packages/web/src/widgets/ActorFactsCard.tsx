import {
    evaluate,
    spoilerKey,
    type ActorDrop,
    type ActorFacts,
    type GameState,
} from '@gameslate/sdk';
import type { ReactNode } from 'react';
import { DoneMark } from './GuideBits.js';
import { RevealButton, UnseenMark, useSpoilers } from './Spoilers.js';

/*
 * MAP-20: an enemy's or actor's facts on its pin's card, from the player's own game data: each on
 * its own labelled line (design rule 10), a line left out when the pack gave nothing for it. A
 * drop naming something the spoiler level keeps back is a "?" with its Reveal (SPOILERS-13).
 */

const PERCENT = 100;

/* 1/32 → "3.1%", 1/4 → "25%": the fewest digits that still tell rates apart */
export function chanceText(chance: number): string {
    const pct = chance * PERCENT;
    const digits = pct >= 10 ? 0 : pct >= 1 ? 1 : 2;
    return `${Number(pct.toFixed(digits))}%`;
}

function Line({ label, children }: { label: string; children: ReactNode }) {
    return (
        <>
            <dt className="fact-lbl">{label}</dt>
            <dd className="fact">{children}</dd>
        </>
    );
}

/* QUEST-12: a tick once the game records the drop had; unmet or unread, nothing (never "not had") */
function HadMark({ drop, state }: { drop: ActorDrop; state: GameState | null }) {
    if (!drop.hadWhen || !state || evaluate(drop.hadWhen, state) !== 'met') return null;
    return <DoneMark label="Had" />;
}

function Drop({ actor, drop, state }: { actor: string; drop: ActorDrop; state: GameState | null }) {
    const { scope } = useSpoilers();
    const key = spoilerKey.actorDrop(actor, drop.item);
    const rate = drop.chance === undefined ? '' : `${chanceText(drop.chance)} · `;
    if (scope.level !== 'all' && !scope.isRevealed(key) && scope.namesUnseen(drop.item))
        return (
            <li className="actor-drop is-unseen" data-unseen={key}>
                {rate}
                <UnseenMark />
                <RevealButton revealKey={key} />
            </li>
        );
    return (
        <li className="actor-drop">
            {`${rate}${drop.item}`}
            <HadMark drop={drop} state={state} />
        </li>
    );
}

const WORD_LINES = [
    ['weakTo', 'Weak to'],
    ['resists', 'Resists'],
    ['immuneTo', 'Immune to'],
    ['absorbs', 'Absorbs'],
] as const;

/**
 * `actor` is its actor key, for a drop's Reveal; `picture` its picture's URL, once built
 * (QUEST-11); `state` the game's, for a drop's record of being had (QUEST-12).
 */
export function ActorFactsCard({
    actor,
    facts,
    picture = null,
    state,
}: {
    actor: string;
    facts: ActorFacts;
    picture?: string | null;
    state: GameState | null;
}) {
    return (
        <>
            {picture && <img className="actor-picture" src={picture} alt="" decoding="async" />}
            <ActorFactLines actor={actor} facts={facts} state={state} />
        </>
    );
}

function ActorFactLines({
    actor,
    facts,
    state,
}: {
    actor: string;
    facts: ActorFacts;
    state: GameState | null;
}) {
    return (
        <dl className="facts actor-facts">
            {facts.hp !== undefined && <Line label="HP">{facts.hp}</Line>}
            {facts.stats?.map(s => (
                <Line key={s.label} label={s.label}>
                    {s.value}
                </Line>
            ))}
            {WORD_LINES.map(([field, label]) => {
                const words = facts[field];
                return words ? (
                    <Line key={field} label={label}>
                        {words.join(', ')}
                    </Line>
                ) : null;
            })}
            {facts.drops && (
                <Line label="Drops">
                    <ul className="fact-tiers">
                        {facts.drops.map(d => (
                            <Drop key={d.item} actor={actor} drop={d} state={state} />
                        ))}
                    </ul>
                </Line>
            )}
        </dl>
    );
}
