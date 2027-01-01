import {
    actorNamed,
    evaluate,
    saveReadIn,
    type ConditionResult,
    spoilerKey,
    type ActorDrop,
    type ActorFacts,
    type GameState,
} from '@mabelguide/sdk';
import type { ReactNode } from 'react';
import { DoneMark } from './GuideBits.js';
import { RevealButton, UnseenMark, useSpoilers } from './Spoilers.js';

/*
 * MAP-20: an enemy's or actor's facts on its pin's card, from the player's own game data: each on
 * its own labelled line (design rule 10), a line left out when the pack gave nothing for it. A
 * drop naming something the spoiler level keeps back is a "?" with its Reveal (SPOILERS-13).
 */

const PERCENT = 100;

/** whether the game records the player has met it; unknown with no record, or while no save is read
 * (the title screen keeps the last one's values, QUEST-105) */
export function actorMet(facts: ActorFacts, state: GameState | null): ConditionResult {
    if (!facts.seenWhen || !state || !saveReadIn(state)) return 'unknown';
    return evaluate(facts.seenWhen, state);
}

/** a row's mark, which its picture is dimmed by too (the ticked and the named are in colour); `named`
 * draws none: the story opened it, and nobody can say it was met (QUEST-103) */
export type ActorMark = 'done' | 'not_done' | 'untracked' | 'named';

/* met is the tick, not met the ring, and no record read the unknown mark, never the ring */
const MARK = { met: 'done', unmet: 'not_done', unknown: 'untracked' } as const;

export function actorMark(facts: ActorFacts, state: GameState | null): ActorMark {
    const met = actorMet(facts, state);
    if (met === 'met' || !facts.namedWhen) return MARK[met];
    const canBeMet = facts.seenWhen !== undefined;
    return canBeMet && actorNamed(facts, state) !== 'met' ? MARK[met] : 'named';
}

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

/* QUEST-12: a tick once the game records the drop had; unmet or unread, and while no save is read, nothing
 * (never "not had") */
function HadMark({ drop, state }: { drop: ActorDrop; state: GameState | null }) {
    if (!drop.hadWhen || !state || !saveReadIn(state)) return null;
    if (evaluate(drop.hadWhen, state) !== 'met') return null;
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

/** The large framed picture of an enemy and of a Ref entry (QUEST-11, QUEST-18): one class. */
export function ActorPicture({ src, mark }: { src: string; mark?: ActorMark }) {
    return (
        <img
            className={`actor-picture ${mark ? `is-${mark}` : ''}`}
            src={src}
            alt=""
            decoding="async"
        />
    );
}

/**
 * `actor` is its actor key, for a drop's Reveal; `picture` its picture's URL, once built
 * (QUEST-11); `state` the game's, for a drop's record of being had (QUEST-12).
 */
export function ActorFactsCard({
    actor,
    facts,
    picture = null,
    mark,
    state,
}: {
    actor: string;
    facts: ActorFacts;
    picture?: string | null;
    /** the row's mark, so the card's picture is dimmed as the row's was (not for a pin's card) */
    mark?: ActorMark;
    state: GameState | null;
}) {
    return (
        <>
            {picture && <ActorPicture src={picture} mark={mark} />}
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
            {facts.where && <Where actor={actor} facts={facts} lines={facts.where} state={state} />}
            {facts.hp !== undefined && <Line label="HP">{facts.hp}</Line>}
            {facts.stats?.map((s, i) => (
                <Line key={`${s.label}:${i}`} label={s.label}>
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
            {facts.tip && <Line label="Tip">{facts.tip}</Line>}
        </dl>
    );
}

/* QUEST-13: where it is met is what spoils: below level 3 it waits for what lets the
   actor be named (QUEST-106) or the player's Reveal, a "?" until then */
function Where({
    actor,
    facts,
    lines,
    state,
}: {
    actor: string;
    facts: ActorFacts;
    lines: readonly string[];
    state: GameState | null;
}) {
    const { scope } = useSpoilers();
    const key = spoilerKey.actorWhere(actor);
    if (scope.level !== 'all' && !scope.isRevealed(key) && actorNamed(facts, state) !== 'met')
        return (
            <Line label="Where">
                <span className="actor-where is-unseen" data-unseen={key}>
                    <UnseenMark />
                    <RevealButton revealKey={key} />
                </span>
            </Line>
        );
    return (
        <Line label="Where">
            <ul className="fact-tiers">
                {lines.map((l, i) => (
                    <li key={`${i}:${l}`}>{l}</li>
                ))}
            </ul>
        </Line>
    );
}
