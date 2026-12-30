import type {
    EvaluationContext,
    GameState,
    GuideStatus,
    VariantShuffling,
    Walkthrough as WalkthroughData,
    WalkthroughChapter,
} from '@mabelguide/sdk';
import {
    chapterUnread,
    getChapterStatus,
    getStepStatus,
    readNext,
    spoilerKey,
    walkthroughNow,
    walkthroughReach,
    type NextReading,
    type WalkthroughReach,
} from '@mabelguide/sdk';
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
    isFinished: boolean,
): GuideStatus {
    if (isFinished) return 'done';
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
        /** `isChapterFinished`, and no step of it waits for an unread story (MISSIONS-70) */
        isFinished: boolean;
        /** a step of it waits for an unread story, so how many it has isn't known (MISSIONS-70) */
        isUnread: boolean;
        /** kept above the cards, so a chapter left out for a moment comes back as it was */
        open: boolean;
        setOpen: (open: boolean) => void;
        reach: WalkthroughReach;
        /** the id of the walkthrough's next step */
        nextId: string | undefined;
        hinted: boolean;
        goToNext: () => void;
    },
) {
    const { chapter, state, ctx, isFinished, isUnread, open, setOpen, reach } = props;
    const { scope } = useSpoilers();
    const status = chapterShownStatus(chapter, state, ctx, isFinished);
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
                    count !== null &&
                    !isUnread && (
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

/* MISSIONS-70: with a story unread and nothing done the player may be before any of the chapters */
function orderAsRead(chapters: readonly WalkthroughChapter[], reading: NextReading) {
    const ordered = orderChapters(chapters, chapterOfNext(reading)?.id);
    if (reading.kind !== 'unread' || reading.after) return ordered;
    return { recent: [], ahead: [...chapters] };
}

/** The chapter the player is known to be in: Next's, or with a story unread the furthest done one's. */
const chapterOfNext = (reading: NextReading) =>
    reading.kind === 'next'
        ? reading.next.chapter
        : reading.kind === 'unread'
          ? reading.after?.chapter
          : undefined;

/* MISSIONS-38: whether the next step is in a later chapter than this one, or there is none */
function chapterIsPast(walkthrough: WalkthroughData, reading: NextReading) {
    const at = (id: string | undefined) => walkthrough.chapters.findIndex(c => c.id === id);
    const nextAt = {
        next: at(chapterOfNext(reading)?.id),
        /* whatever is next comes after the furthest step done (MISSIONS-70) */
        unread: at(chapterOfNext(reading)?.id) + 1,
        none: Infinity,
    }[reading.kind];
    return (chapter: WalkthroughChapter) => nextAt > at(chapter.id);
}

/**
 * The chapters' open cards by id: one starts open when it is Next's as it is first drawn. A story
 * unread settles nothing (MISSIONS-70): every card would start closed for good.
 */
function useOpenChapters(reading: NextReading) {
    const [open, setOpen] = useState<ReadonlyMap<string, boolean>>(new Map());
    const isNext = (id: string) => reading.kind === 'next' && reading.next.chapter.id === id;
    const settle = (drawn: readonly WalkthroughChapter[]) => {
        const fresh = drawn.filter(c => !open.has(c.id));
        if (reading.kind === 'unread' || fresh.length === 0) return;
        setOpen(new Map([...open, ...fresh.map(c => [c.id, isNext(c.id)] as const)]));
    };
    return {
        settle,
        isOpen: (id: string) => open.get(id) ?? isNext(id),
        set: (id: string, isOpen: boolean) => setOpen(was => new Map(was).set(id, isOpen)),
    };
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

/** The line over the chapters ahead; with a story unread how many are kept back isn't known, so it isn't said. */
function StillAhead({ any, more }: { any: boolean; more: number }) {
    if (!any) return null;
    return (
        <p className="guide-ahead">
            {more > 0
                ? `Still ahead: ${more} more ${more === 1 ? 'chapter' : 'chapters'}`
                : 'Still ahead'}
        </p>
    );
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
    const reading = readNext(props.walkthrough, props.state, props.ctx);
    const openChapters = useOpenChapters(reading);
    if (props.shuffling !== 'plain') return <Unguided shuffling={props.shuffling} />;
    /* the steps of the story played (MISSIONS-67); what asks for Next is given them all, to
     * tell a story that can't be read yet from one that is over (MISSIONS-70) */
    const walkthrough = walkthroughNow(props.walkthrough, props.state, props.ctx);
    if (walkthrough.chapters.length === 0 && reading.kind !== 'unread')
        return <Unguided shuffling="unknown" />;
    const next = reading.kind === 'next' ? reading.next : null;
    /* the current chapter is never finished (it holds the next step), so it always stays; a
     * chapter ahead can be, when it was done out of order */
    const pastNext = chapterIsPast(walkthrough, reading);
    const isUnread = (id: string) =>
        props.walkthrough.chapters.some(
            c => c.id === id && chapterUnread(c, props.state, props.ctx),
        );
    const isFinished = (c: WalkthroughChapter) =>
        !isUnread(c.id) && isChapterFinished(c, props.state, props.ctx, pastNext(c));
    const shown = (c: WalkthroughChapter) => !props.hideFinished || !isFinished(c);
    const ordered = orderAsRead(walkthrough.chapters, reading);
    const reach = walkthroughReach(props.walkthrough, props.state, props.ctx);
    const viewOf = (c: WalkthroughChapter) => chapterView(scope, reach, c, props);
    /* MISSIONS-39: a chapter after the current one that is finished (done out of order, an
     * optional one) goes with the finished chapters, newest first, never under "Still ahead". A
     * finished chapter has a done step, so reach reads it met and every level shows its title:
     * moving it reveals nothing the "Still ahead" row didn't */
    const finishedAhead = ordered.ahead.filter(isFinished).reverse();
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
    /* cleared, not only passed by: an earlier save can make the same step Next again. A story
     * unread for a moment says nothing about Next, so the Hint waits for it (MISSIONS-70) */
    if (hintedId !== null && hintedId !== nextId && reading.kind !== 'unread') setHintedId(null);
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
    openChapters.settle([...recent, ...listedAhead.map(a => a.chapter)]);
    const chapterCard = (chapter: WalkthroughChapter) => (
        <ChapterCard
            key={chapter.id}
            {...props}
            {...{ reach, chapter, nextId, hinted, goToNext }}
            isFinished={isFinished(chapter)}
            isUnread={isUnread(chapter.id)}
            open={openChapters.isOpen(chapter.id)}
            setOpen={open => openChapters.set(chapter.id, open)}
        />
    );
    return (
        <div className="guide-walkthrough">
            <NextCard {...props} reach={reach} hinted={hinted} onHint={onHint} card={card} />
            {recent.map(chapterCard)}
            <StillAhead
                any={reading.kind === 'unread' ? listedAhead.length > 0 : ahead.length > 0}
                more={reading.kind === 'unread' ? 0 : kept.notFound}
            />
            {listedAhead.map(({ chapter }) => chapterCard(chapter))}
        </div>
    );
}
