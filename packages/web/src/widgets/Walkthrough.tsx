import type {
    EvaluationContext,
    GameState,
    GuideStatus,
    VariantShuffling,
    Walkthrough as WalkthroughData,
    WalkthroughChapter,
    WalkthroughStep,
} from '@gameslate/sdk';
import {
    findNextStep,
    getChapterStatus,
    getStepStatus,
    spoilerKey,
    walkthroughReach,
    type WalkthroughReach,
} from '@gameslate/sdk';
import { useState } from 'react';
import type { GuideContext } from '../prompt/guide-context.js';
import { AskAction, DoneMark, NeedsLine, PinAction, StatusMark } from './GuideBits.js';
import { splitOnNames } from './key-names.js';
import { sectionCount, UntrackedCount } from './MissionList.js';
import { keptBack, UnseenRow, useSpoilers } from './Spoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { guideView, nextStepView, PassedOver } from './WalkthroughPassedOver.js';

interface Shared {
    state: GameState;
    ctx: EvaluationContext;
    guide: GuideContext;
}

/* grounded: the chat gets the step as the pack wrote it, not its own memory of the game */
function stepPrompt(chapter: WalkthroughChapter, step: WalkthroughStep): string {
    return (
        `I'm on this step of the walkthrough (${chapter.title}): "${step.title}". ` +
        `The guide says: ${step.text} Help me with just this step from where I am now, ` +
        `without spoiling what comes after it.`
    );
}

function StepDetails({
    chapter,
    step,
    state,
    ctx,
    guide,
}: Shared & { chapter: WalkthroughChapter; step: WalkthroughStep }) {
    return (
        <div className="guide-entry-body">
            <p className="guide-step-text">{step.text}</p>
            {step.needs && <NeedsLine guide={guide} needs={step.needs} state={state} ctx={ctx} />}
            <div className="guide-acts">
                <PinAction
                    guide={guide}
                    pinId={step.pinId}
                    locationId={step.locationId ?? chapter.locationId}
                />
                <AskAction guide={guide} prompt={stepPrompt(chapter, step)} />
            </div>
        </div>
    );
}

function StepRow(props: Shared & { chapter: WalkthroughChapter; step: WalkthroughStep }) {
    const [open, setOpen] = useState(false);
    const status = getStepStatus(props.step, props.state, props.ctx);
    return (
        <li className={`guide-step is-${status}`}>
            <button
                type="button"
                className="guide-entry-head"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <span className="guide-entry-title">{props.step.title}</span>
                <StatusMark status={status} kind="step" />
            </button>
            {open && <StepDetails {...props} />}
        </li>
    );
}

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

/* MISSIONS-14: an unread step is said under the count ("2/2", then "1 not tracked"), so a bare
 * full count only ever appears as the tick */
function ChapterCard(
    props: Shared & {
        chapter: WalkthroughChapter;
        current: boolean;
        /** MISSIONS-38: the next step is in a later chapter, or there is none */
        past: boolean;
        reach: WalkthroughReach;
        /** SPOILERS-48: the next step is drawn by its own revealWhen, here as on the card */
        nextId: string | undefined;
    },
) {
    const { chapter, state, ctx, current, past, reach, nextId } = props;
    const { scope } = useSpoilers();
    const [open, setOpen] = useState(current);
    const status = chapterShownStatus(chapter, state, ctx, past);
    const steps = chapter.steps.map(s => getStepStatus(s, state, ctx));
    /* counted as Missions counts a section: an unread step aside, neither done nor to do */
    const { count, untracked } = sectionCount(
        steps.map(s => (s === 'untracked' ? 'unknown' : s === 'done' ? 'done' : 'active')),
    );
    return (
        <section className={`ref-acc guide-chapter is-${status} ${open ? 'is-open' : ''}`}>
            <button
                type="button"
                className="ref-acc-head"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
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
                <ol className="guide-steps">
                    {chapter.steps.map(step => {
                        const view =
                            step.id === nextId
                                ? nextStepView(scope, step, props)
                                : guideView(
                                      scope,
                                      {
                                          key: spoilerKey.step(step.id),
                                          found: reach.step(step.id),
                                          revealWhen: step.revealWhen,
                                          title: step.title,
                                      },
                                      props,
                                  );
                        if (view === 'withheld') return null;
                        return view === 'masked' ? (
                            <li key={step.id} className="guide-step">
                                <UnseenRow revealKey={spoilerKey.step(step.id)} />
                            </li>
                        ) : (
                            <StepRow key={step.id} {...props} step={step} />
                        );
                    })}
                </ol>
            )}
        </section>
    );
}

/** What to do next: the step's title, its directions behind a Hint tap so a glance spoils little. */
function NextCard(props: Shared & { walkthrough: WalkthroughData; reach: WalkthroughReach }) {
    const [shown, setShown] = useState(false);
    const { scope } = useSpoilers();
    const next = findNextStep(props.walkthrough, props.state, props.ctx);
    if (!next) {
        return (
            <div className="guide-next is-done">
                <span className="guide-next-kicker">Walkthrough</span>
                <p className="guide-next-title">Every step the game tracks is done.</p>
            </div>
        );
    }
    if (nextStepView(scope, next.step, props) !== 'shown') {
        return (
            <div className="guide-next">
                <span className="guide-next-kicker">Next</span>
                <UnseenRow
                    revealKey={spoilerKey.step(next.step.id)}
                    domKey={`next:${next.step.id}`}
                />
                <PassedOver {...props} steps={next.passedOver} />
            </div>
        );
    }
    return (
        <div className="guide-next">
            {/* the chapter is the open one just below: the box needn't name it */}
            <span className="guide-next-kicker">Next</span>
            <p className="guide-next-title">
                {splitOnNames(next.step.title, props.guide.keyNames).map((run, i) =>
                    run.isName ? (
                        <em key={i} className="key-name">
                            {run.text}
                        </em>
                    ) : (
                        run.text
                    ),
                )}
            </p>
            <PassedOver {...props} steps={next.passedOver} />
            {shown ? (
                <>
                    {!next.tracked && (
                        <p className="guide-next-note">
                            The game doesn’t record this step, so this card stays on it.
                        </p>
                    )}
                    <StepDetails {...props} chapter={next.chapter} step={next.step} />
                </>
            ) : (
                <button
                    type="button"
                    className="guide-act guide-hint"
                    onClick={() => setShown(true)}
                >
                    Hint
                </button>
            )}
        </div>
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
    return guideView(
        scope,
        { key: spoilerKey.chapter(c.id), found, revealWhen: c.revealWhen, title: c.title },
        seen,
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
    const { scope } = useSpoilers();
    if (props.shuffling !== 'plain') {
        return (
            <div className="guide-next is-done">
                <span className="guide-next-kicker">Walkthrough</span>
                <p className="guide-step-text">{UNGUIDED[props.shuffling]}</p>
            </div>
        );
    }
    const next = findNextStep(props.walkthrough, props.state, props.ctx);
    /* the current chapter is never finished (it holds the next step), so it always stays; a
     * chapter ahead can be, when it was done out of order */
    const pastNext = chapterIsPast(props.walkthrough, next);
    const shown = (chapter: WalkthroughChapter) =>
        !props.hideFinished ||
        !isChapterFinished(chapter, props.state, props.ctx, pastNext(chapter));
    const ordered = orderChapters(props.walkthrough.chapters, next?.chapter.id);
    const reach = walkthroughReach(props.walkthrough, props.state, props.ctx);
    const viewOf = (c: WalkthroughChapter) => chapterView(scope, reach, c, props);
    const recent = ordered.recent.filter(shown);
    const ahead = ordered.ahead.filter(shown).map(chapter => ({
        chapter,
        view: viewOf(chapter),
        found: reach.chapter(chapter.id),
    }));
    /* MISSIONS-16, SPOILERS-10: level 1 counts the chapters it keeps back, never naming them;
     * SPOILERS-22: one whose reach isn't read isn't counted (walkthroughReach reads a chapter
     * after the next step as not reached, so today there is none) */
    const kept = keptBack(ahead);
    const listedAhead = ahead.filter(a => a.view !== 'withheld');
    return (
        <div className="guide-walkthrough">
            {/* keyed by step: a newly reached step starts hidden again */}
            <NextCard key={next?.step.id ?? 'done'} {...props} reach={reach} />
            {recent.map(chapter => (
                <ChapterCard
                    key={chapter.id}
                    {...props}
                    reach={reach}
                    chapter={chapter}
                    current={next?.chapter.id === chapter.id}
                    nextId={next?.step.id}
                    past={pastNext(chapter)}
                />
            ))}
            {ahead.length > 0 && (
                <p className="guide-ahead">
                    {kept.notFound > 0
                        ? `Still ahead: ${kept.notFound} more ${kept.notFound === 1 ? 'chapter' : 'chapters'}`
                        : 'Still ahead'}
                </p>
            )}
            {listedAhead.map(({ chapter, view }) =>
                view === 'masked' ? (
                    <UnseenRow
                        key={chapter.id}
                        className="ref-acc guide-chapter"
                        revealKey={spoilerKey.chapter(chapter.id)}
                    />
                ) : (
                    <ChapterCard
                        key={chapter.id}
                        {...props}
                        reach={reach}
                        chapter={chapter}
                        current={false}
                        nextId={next?.step.id}
                        past={pastNext(chapter)}
                    />
                ),
            )}
        </div>
    );
}
