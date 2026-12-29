import type {
    EvaluationContext,
    GameState,
    GuideStatus,
    VariantShuffling,
    Walkthrough as WalkthroughData,
    WalkthroughChapter,
} from '@gameslate/sdk';
import {
    findNextStep,
    getChapterStatus,
    getStepStatus,
    spoilerKey,
    walkthroughNow,
    walkthroughReach,
    walkthroughUnread,
    type WalkthroughReach,
} from '@gameslate/sdk';
import { useState } from 'react';
import { DoneMark } from './GuideBits.js';
import { NextCard, useGoToNext } from './NextCard.js';
import { sectionCount, UntrackedCount } from './MissionList.js';
import { keptBack, useSpoilers } from './Spoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { mayShowArt, type StepArt } from './step-art.js';
import { stepHowKey, stepHowOpen } from './step-how.js';
import { StepPic } from './StepPic.js';
import { guideView, stepView } from './WalkthroughPassedOver.js';
import { ChapterSteps, type Shared, type StepRowView } from './WalkthroughSteps.js';

/**
 * Every step done, as the save shows it. Stricter than the sdk's chapter status, which leaves out
 * a step the game doesn't record: a step with a condition still unread is not done, and one with
 * no condition at all (MISSIONS-38) doesn't hold the chapter back only once `past`, the next step
 * being in a later chapter (or none). A chapter with no recorded step is never finished.
 */
export function isChapterFinished(
    chapter: WalkthroughChapter,
    state: GameState,
    ctx: EvaluationContext,
    past: boolean,
): boolean {
    const recorded = chapter.steps.filter(s => s.done !== undefined);
    return (
        recorded.length > 0 &&
        recorded.every(s => getStepStatus(s, state, ctx) === 'done') &&
        (past || recorded.length === chapter.steps.length)
    );
}

/* MISSIONS-14: the sdk counts a chapter done once its tracked steps are; with a step unread it
 * isn't known to be, so the page never marks it done */
function chapterShownStatus(
    chapter: WalkthroughChapter,
    state: GameState,
    ctx: EvaluationContext,
    past: boolean,
): GuideStatus {
    if (isChapterFinished(chapter, state, ctx, past)) return 'done';
    const status = getChapterStatus(chapter, state, ctx);
    return status === 'done' ? 'untracked' : status;
}

/* MISSIONS-48: a finished chapter's closed row carries the picture of the last of its steps that
 * shows who or what it is about (a tally at the end shows nobody), else its last step's, where the
 * level lets that picture be drawn (SPOILERS-53) */
function closedChapterArt(
    { chapter, state, ctx, guide }: Shared & { chapter: WalkthroughChapter },
    level: Parameters<typeof mayShowArt>[0],
): StepArt | null {
    const arts = chapter.steps.map(step => {
        const done = getStepStatus(step, state, ctx) === 'done';
        return mayShowArt(level, { done, next: false }, false)
            ? (guide.stepArt?.(step, chapter.locationId) ?? null)
            : null;
    });
    const shown = [...arts].reverse().find(art => art !== null && art.subjects.length > 0);
    return shown ?? arts.at(-1) ?? null;
}

/* MISSIONS-14: the count is one number over all the cards; only a flag that can't be read now is
 * said under it ("2/2", then "1 not tracked"), so a bare full count only ever appears as the tick */
function ChapterCard(
    props: Shared & {
        chapter: WalkthroughChapter;
        current: boolean;
        /** MISSIONS-38: the next step is in a later chapter, or there is none */
        past: boolean;
        reach: WalkthroughReach;
        /** the id of the walkthrough's next step */
        nextId: string | undefined;
        hinted: boolean;
        goToNext: () => void;
    },
) {
    const { chapter, state, ctx, current, past, reach } = props;
    const { scope } = useSpoilers();
    const [open, setOpen] = useState(current);
    const status = chapterShownStatus(chapter, state, ctx, past);
    /* MISSIONS-14: one count over all the cards. A step the game doesn't record is done once a
     * later step is, and to do before that; a flag that can't be read now stays aside, neither
     * done nor to do */
    const statuses = chapter.steps.map(step => getStepStatus(step, state, ctx));
    /* a chapter in which no step can be read now has no count: nothing in it is known */
    const recorded = statuses.some(s => s !== 'untracked');
    const { count, untracked } = sectionCount(
        statuses.map((s, i) => {
            if (s === 'done') return 'done';
            if (s === 'not_done') return 'active';
            if (chapter.steps[i]?.done !== undefined || !recorded) return 'unknown';
            return statuses.slice(i + 1).includes('done') ? 'done' : 'active';
        }),
    );
    const closedArt = !open && status === 'done' ? closedChapterArt(props, scope.level) : null;
    return (
        <section className={`ref-acc guide-chapter is-${status} ${open ? 'is-open' : ''}`}>
            <button
                type="button"
                className="ref-acc-head"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                {closedArt && <StepPic art={closedArt} variant="mini" />}
                <span className="ref-acc-title">{chapter.title}</span>
                {/* MISSIONS-14: a finished chapter gets the tick in place of its count, and its
                    name stays as written: struck through read as dropped, not achieved */}
                {status === 'done' ? (
                    <DoneMark label="Chapter done" />
                ) : (
                    count !== null && (
                        <UntrackedCount
                            className="ref-acc-badge"
                            count={count}
                            untracked={untracked}
                        />
                    )
                )}
                <span className="ref-acc-chev" aria-hidden="true" />
            </button>
            {open && (
                <ChapterSteps
                    {...props}
                    rows={chapter.steps.flatMap((step): StepRowView[] => {
                        const view = stepView(
                            scope,
                            {
                                key: spoilerKey.step(step.id),
                                found: reach.step(step.id),
                                revealWhen: step.revealWhen,
                                title: step.title,
                            },
                            props,
                        );
                        return view === 'withheld' ? [] : [{ step, view }];
                    })}
                />
            )}
        </section>
    );
}

/* a shuffled run puts items anywhere: the steps' directions would send the player the wrong way */
const UNGUIDED: Record<Exclude<VariantShuffling, 'plain'>, string> = {
    shuffled:
        'Items are shuffled in this run, so the walkthrough’s directions won’t hold. Ask the chat instead: it knows this run.',
    unknown:
        'This game mode isn’t one the walkthrough knows, so it stays hidden rather than point the wrong way.',
};

/**
 * The chapter the player is in first, then the ones behind them, newest first; the chapters still
 * ahead come after, in story order. With no current chapter, all of them newest first.
 */
export function orderChapters(
    chapters: readonly WalkthroughChapter[],
    currentId: string | undefined,
): { recent: WalkthroughChapter[]; ahead: WalkthroughChapter[] } {
    const at = chapters.findIndex(c => c.id === currentId);
    if (at < 0) return { recent: [...chapters].reverse(), ahead: [] };
    return { recent: chapters.slice(0, at + 1).reverse(), ahead: chapters.slice(at + 1) };
}

/* MISSIONS-38: whether the next step is in a later chapter than this one, or there is none */
function chapterIsPast(walkthrough: WalkthroughData, next: { chapter: WalkthroughChapter } | null) {
    const nextAt = next ? walkthrough.chapters.indexOf(next.chapter) : Infinity;
    return (chapter: WalkthroughChapter) => nextAt > walkthrough.chapters.indexOf(chapter);
}

function chapterView(
    scope: SpoilerScope,
    reach: WalkthroughReach,
    c: WalkthroughChapter,
    seen: Pick<Shared, 'state' | 'ctx'>,
) {
    const found = reach.chapter(c.id);
    const view = guideView(
        scope,
        {
            key: spoilerKey.chapter(c.id),
            found,
            revealWhen: c.revealWhen,
            title: c.title,
            kind: 'find',
        },
        seen,
    );
    /* SPOILERS-54: a chapter ahead is counted, never a "?" row that opens */
    return view === 'masked' ? 'withheld' : view;
}

/** In the chapters' place, why there is no walkthrough to show. */
function Unguided(props: { shuffling: keyof typeof UNGUIDED }) {
    return (
        <div className="guide-next is-done">
            <span className="guide-next-kicker">Walkthrough</span>
            <p className="guide-step-text">{UNGUIDED[props.shuffling]}</p>
        </div>
    );
}

/** The walkthrough: the next step, then the chapters from the current one back, crossed off from the save. */
export function Walkthrough(
    props: Shared & {
        walkthrough: WalkthroughData;
        shuffling: VariantShuffling;
        /** MISSIONS-15: finished chapters leave the list; the current one stays whole */
        hideFinished?: boolean;
    },
) {
    const { scope, reveal } = useSpoilers();
    /* the step whose Hint was tapped: a newly reached one starts hidden again */
    const [hintedId, setHintedId] = useState<string | null>(null);
    const { goToNext, card } = useGoToNext();
    if (props.shuffling !== 'plain') return <Unguided shuffling={props.shuffling} />;
    /* the steps of the story played (MISSIONS-67); the Next card is given them all, to tell a
     * story that can't be read yet from one that is over (MISSIONS-70) */
    const walkthrough = walkthroughNow(props.walkthrough, props.state, props.ctx);
    if (
        walkthrough.chapters.length === 0 &&
        !walkthroughUnread(props.walkthrough, props.state, props.ctx)
    )
        return <Unguided shuffling="unknown" />;
    const next = findNextStep(walkthrough, props.state, props.ctx);
    /* the current chapter is never finished (it holds the next step), so it always stays; a
     * chapter ahead can be, when it was done out of order */
    const pastNext = chapterIsPast(walkthrough, next);
    const shown = (chapter: WalkthroughChapter) =>
        !props.hideFinished ||
        !isChapterFinished(chapter, props.state, props.ctx, pastNext(chapter));
    const ordered = orderChapters(walkthrough.chapters, next?.chapter.id);
    const reach = walkthroughReach(walkthrough, props.state, props.ctx);
    const viewOf = (c: WalkthroughChapter) => chapterView(scope, reach, c, props);
    /* MISSIONS-39: a chapter after the current one that is finished (done out of order, an
     * optional one) goes with the finished chapters, newest first, never under "Still ahead". A
     * finished chapter has a done step, so reach reads it met and every level shows its title:
     * moving it reveals nothing the "Still ahead" row didn't */
    const finishedAhead = ordered.ahead
        .filter(c => isChapterFinished(c, props.state, props.ctx, pastNext(c)))
        .reverse();
    const [current, ...behind] = ordered.recent;
    const recent = (current ? [current, ...finishedAhead, ...behind] : finishedAhead).filter(shown);
    const ahead = ordered.ahead
        .filter(c => !finishedAhead.includes(c) && shown(c))
        .map(chapter => ({
            chapter,
            view: viewOf(chapter),
            found: reach.chapter(chapter.id),
        }));
    /* MISSIONS-16, SPOILERS-10: level 1 counts the chapters it keeps back, never naming them;
     * SPOILERS-22: one whose reach isn't read isn't counted (walkthroughReach reads a chapter
     * after the next step as not reached, so today there is none) */
    const kept = keptBack(ahead);
    const nextId = next?.step.id;
    /* cleared, not only passed by: an earlier save can make the same step Next again */
    if (hintedId !== null && hintedId !== nextId) setHintedId(null);
    /* SPOILERS-81: whether the next step's directions (and its whole picture) are open, asked once */
    const hinted =
        !!next && stepHowOpen(scope, { id: next.step.id, next: true }, hintedId === next.step.id);
    const onHint = () => {
        if (nextId === undefined) return;
        /* SPOILERS-78: Show how is remembered with the reveals; Hint only for this visit */
        if (scope.level === 'left') reveal(stepHowKey(nextId));
        else setHintedId(nextId);
    };
    const listedAhead = ahead.filter(a => a.view !== 'withheld');
    const chapterCard = (chapter: WalkthroughChapter) => (
        <ChapterCard
            key={chapter.id}
            {...props}
            {...{ reach, chapter, nextId, hinted, goToNext }}
            current={next?.chapter.id === chapter.id}
            past={pastNext(chapter)}
        />
    );
    return (
        <div className="guide-walkthrough">
            <NextCard {...props} reach={reach} hinted={hinted} onHint={onHint} card={card} />
            {recent.map(chapterCard)}
            {ahead.length > 0 && (
                <p className="guide-ahead">
                    {kept.notFound > 0
                        ? `Still ahead: ${kept.notFound} more ${kept.notFound === 1 ? 'chapter' : 'chapters'}`
                        : 'Still ahead'}
                </p>
            )}
            {listedAhead.map(({ chapter }) => chapterCard(chapter))}
        </div>
    );
}
