import type {
    EvaluationContext,
    GameState,
    WalkthroughChapter,
    WalkthroughStep,
} from '@mabelguide/sdk';
import { getStepStatus, spoilerKey } from '@mabelguide/sdk';
import { useState } from 'react';
import { useWide } from '../hooks/useWide.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { AskAction, NeedsLine, PinAction, StatusMark, stepNeeds } from './GuideBits.js';
import { PictureGrid, type PictureTile } from './PictureGrid.js';
import { RowDetails } from './RowDetails.js';
import { RevealButton, UnseenMark, UnseenRow, useSpoilers } from './Spoilers.js';
import { hasArt, mayShowArt, type StepArt } from './step-art.js';
import { stepHowOpen } from './step-how.js';
import { StepPic } from './StepPic.js';

export interface Shared {
    state: GameState;
    ctx: EvaluationContext;
    guide: GuideContext;
}

type StepProps = Shared & { chapter: WalkthroughChapter; step: WalkthroughStep };

/* grounded: the chat gets the step as the pack wrote it, not its own memory of the game */
function stepPrompt(chapter: WalkthroughChapter, step: WalkthroughStep): string {
    return (
        `I'm on this step of the walkthrough (${chapter.title}): "${step.title}". ` +
        `The guide says: ${step.text} Help me with just this step from where I am now, ` +
        `without spoiling what comes after it.`
    );
}

/**
 * A step's card body. `how` is `stepHowOpen`'s answer (SPOILERS-81): without it the directions
 * and the Ask, whose prompt carries them, are left out; what it needs and Show on map stay.
 */
export function StepDetails({
    chapter,
    step,
    state,
    ctx,
    guide,
    how,
}: StepProps & { how: boolean }) {
    const done = getStepStatus(step, state, ctx) === 'done';
    const needs = step.needs && stepNeeds(step.needs, done, state, ctx);
    return (
        <div className="guide-entry-body">
            {how && <p className="guide-step-text">{step.text}</p>}
            {needs && <NeedsLine guide={guide} needs={needs} state={state} ctx={ctx} />}
            <div className="guide-acts">
                <PinAction
                    guide={guide}
                    pinId={step.pinId}
                    locationId={step.locationId ?? chapter.locationId}
                />
                {how && <AskAction guide={guide} prompt={stepPrompt(chapter, step)} />}
            </div>
        </div>
    );
}

/* the details of a step in its chapter: whether its directions show is the shared answer */
function ChapterStepDetails(props: StepProps & { next: boolean }) {
    const { scope } = useSpoilers();
    const how = stepHowOpen(scope, { id: props.step.id, next: props.next }, false);
    return <StepDetails {...props} how={how} />;
}

/** `art` undefined: the plain list row; null or art: a trail stop (MISSIONS-46), bare with null. */
function StepRow(
    props: StepProps & {
        art?: StepArt | null;
        next: boolean;
        held?: boolean;
        goToNext: () => void;
    },
) {
    const [open, setOpen] = useState(false);
    /* MISSIONS-53: the big card says the next step's directions, so a step open as it becomes the
     * next one closes, for good: not to open again by itself once it is done */
    if (open && props.next) setOpen(false);
    const status = getStepStatus(props.step, props.state, props.ctx);
    return (
        <li
            className={`guide-step is-${status} ${props.art !== undefined ? 'step-stop' : ''} ${props.next ? 'is-next' : ''}`}
        >
            <button
                type="button"
                className="guide-entry-head"
                aria-expanded={props.next ? undefined : open}
                onClick={props.next ? props.goToNext : () => setOpen(!open)}
            >
                {props.held ? (
                    <span className="step-pic is-round is-unseen">
                        <UnseenMark />
                    </span>
                ) : (
                    props.art !== undefined && <StepPic art={props.art} variant="round" />
                )}
                <span className="guide-entry-title">{props.step.title}</span>
                <StatusMark status={status} kind="step" />
            </button>
            {open && <ChapterStepDetails {...props} />}
        </li>
    );
}

/** A step the level draws (`shown`) or holds back as a "?" (`masked`); a withheld one isn't here. */
export interface StepRowView {
    step: WalkthroughStep;
    view: 'shown' | 'masked';
}

type ChapterStepsProps = Shared & {
    chapter: WalkthroughChapter;
    rows: readonly StepRowView[];
    /** the id of the walkthrough's next step */
    nextId: string | undefined;
    /** Hint has been tapped, so the next step's picture is drawn here too (SPOILERS-59) */
    hinted: boolean;
    /** brings the big Next card into view (MISSIONS-53) */
    goToNext: () => void;
};

/* MISSIONS-45: a card is its picture, its name and its tick; a tap opens the step's text */
function StepCards({
    rows,
    arts,
    withheld,
    ...props
}: ChapterStepsProps & { arts: (StepArt | null)[]; withheld: boolean[] }) {
    const [openKey, setOpenKey] = useState<string | null>(null);
    /* closed for good as it becomes the next one, as a stop on the trail is (MISSIONS-53) */
    if (openKey !== null && openKey === props.nextId) setOpenKey(null);
    const tiles: (PictureTile & { row: StepRowView })[] = rows.map((row, i) => {
        const { step, view } = row;
        const status = getStepStatus(step, props.state, props.ctx);
        const held = view === 'masked';
        /* named, but its picture waits (the next step before Hint): a "?" where it goes */
        const waits = !held && withheld[i] === true;
        return {
            key: step.id,
            name: held ? '' : step.title,
            mark: status,
            picture: null,
            unseen: held,
            dom: `step-${i}`,
            className: step.id === props.nextId ? 'is-next' : '',
            goTo: step.id === props.nextId ? props.goToNext : undefined,
            art:
                held || waits ? (
                    <span className="step-pic is-card is-unseen">
                        <UnseenMark />
                    </span>
                ) : (
                    <StepPic art={arts[i] ?? null} variant="card" />
                ),
            badge: !held && status !== 'not_done' && <StatusMark status={status} kind="step" />,
            row,
        };
    });
    return (
        <PictureGrid
            tiles={tiles}
            openKey={openKey}
            onOpen={setOpenKey}
            showMark={false}
            className="step-grid"
            details={({ row, dom, name }, tip) => (
                <RowDetails
                    key={`details-${dom}`}
                    scrollKey={dom}
                    tip={tip}
                    id={`actor-details-${dom}`}
                    label={row.view === 'masked' ? 'Not seen yet' : `${name}, details`}
                >
                    {row.view === 'masked' ? (
                        <p className="actor-unseen">
                            <UnseenMark />
                            <RevealButton revealKey={spoilerKey.step(row.step.id)} />
                        </p>
                    ) : (
                        <ChapterStepDetails
                            {...props}
                            step={row.step}
                            next={row.step.id === props.nextId}
                        />
                    )}
                </RowDetails>
            )}
        />
    );
}

/* SPOILERS-56: a "?" in the list, or a "?" stop on the trail, with the step's Reveal */
function UnseenStop({ step, pictured }: { step: WalkthroughStep; pictured: boolean }) {
    if (!pictured)
        return (
            <li className="guide-step">
                <UnseenRow revealKey={spoilerKey.step(step.id)} />
            </li>
        );
    return (
        <li className="guide-step step-stop" data-unseen={spoilerKey.step(step.id)}>
            <div className="guide-entry-head">
                <span className="step-pic is-round is-unseen">
                    <UnseenMark />
                </span>
                <span className="guide-entry-title">Not seen yet</span>
                <RevealButton revealKey={spoilerKey.step(step.id)} />
            </div>
        </li>
    );
}

/**
 * A chapter's steps: picture cards on a wide screen and a trail on a phone (MISSIONS-45, 46),
 * the plain list when no step the level draws has a picture (MISSIONS-50). A step's picture is
 * drawn, and loaded, only where SPOILERS-53 lets it.
 */
export function ChapterSteps(props: ChapterStepsProps) {
    const { scope } = useSpoilers();
    const wide = useWide();
    /* a named step whose picture waits (the next one, until Hint): no picture is asked for, and
     * a "?" stands where it goes, so no box is ever empty (SPOILERS-59) */
    const withheld = props.rows.map(({ step, view }) => {
        const status = getStepStatus(step, props.state, props.ctx);
        const next = step.id === props.nextId;
        return (
            view !== 'masked' &&
            !mayShowArt(scope.level, { done: status === 'done', next, named: !next }, props.hinted)
        );
    });
    const arts = props.rows.map(({ step, view }, i) => {
        if (view === 'masked' || withheld[i] || !props.guide.stepArt) return null;
        return props.guide.stepArt(step, props.chapter.locationId);
    });
    /* a "?" standing for a picture that waits makes the chapter a pictured one already, so Hint
     * changes that one picture and not the whole layout (SPOILERS-59) */
    const waiting = props.rows.some(
        ({ step }, i) =>
            withheld[i] && props.guide.hasStepArt?.(step, props.chapter.locationId) === true,
    );
    const pictured = waiting || arts.some(hasArt);
    if (pictured && wide) return <StepCards {...props} arts={arts} withheld={withheld} />;
    return (
        <ol className={`guide-steps ${pictured ? 'step-trail' : ''}`}>
            {props.rows.map(({ step, view }, i) =>
                view === 'masked' ? (
                    <UnseenStop key={step.id} step={step} pictured={pictured} />
                ) : (
                    <StepRow
                        key={step.id}
                        {...props}
                        step={step}
                        next={step.id === props.nextId}
                        art={pictured ? (arts[i] ?? null) : undefined}
                        held={pictured && withheld[i] === true}
                    />
                ),
            )}
        </ol>
    );
}
