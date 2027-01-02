import { autoDoneWord, doneStatusWord } from './pinDone.js';
import { AskOnly } from '../chat/canAsk.js';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
    ActorFacts,
    GameState,
    MapLandmark,
    MapLayer,
    PinCategory,
    PinRule,
} from '@mabelguide/sdk';
import { IconChat, IconCheck, IconClose, IconRoute } from '../icons.js';
import { getLandmarkDoneState, isDonePlace, type ReplyAction } from '../ai/llm.js';
import type { MapPanelProps, SpotHintPayload } from './map-types.js';
import type { NoteDraft } from '../notes/note-draft.js';
import { RevealButton, UnseenMark } from '../widgets/Spoilers.js';
import { ActorFactsCard } from '../widgets/ActorFactsCard.js';
import { EnemyCardBar } from './EnemyCardBar.js';
import { wayfindWords, type NextNaming } from './route-words.js';
import { OpenMapButton } from './OpenMapButton.js';

/*
 * The card that opens when a map pin (or the nudge highlight) is tapped: its hint, a second hint
 * step, Ask AI with the reply and its buttons, and the pin's actions (route, done, edit/delete note).
 */

export interface SpotCardState {
    payload: SpotHintPayload;
    step2Open: boolean;
    aiLoading: boolean;
    aiReply: string | null;
    aiActions?: ReplyAction[];
    aiMeta?: string;
}

export interface SpotPopoverProps extends Pick<
    MapPanelProps,
    | 'onAskAiAboutSpot'
    | 'onContinueNudgeInChat'
    | 'onDeleteCustomPin'
    | 'onPlotRouteToLandmark'
    | 'onTogglePinDone'
    | 'onTriggerWayfind'
> {
    spotCard: SpotCardState;
    /** the pin Next names and its step's title: a held pin's waypoint button says it (SPOILERS-72) */
    next?: NextNaming | null;
    /** the place the card's pin opens, offered as "Open map" (MAP-499) */
    opensPlace?: string | null;
    onOpenPlace?: (placeId: string) => void;
    /** the place the card's pins are in (SPOILERS-75) */
    placeId?: string;
    setSpotCard: Dispatch<SetStateAction<SpotCardState | null>>;
    setNoteDraft: Dispatch<SetStateAction<NoteDraft | null>>;
    noteTitleInputRef: MutableRefObject<HTMLInputElement | null>;
    gameState: GameState | null;
    /** the live enemies the card's bar follows (MAP-303); absent with "Health bars" off */
    enemyBars?: { layers: readonly MapLayer[]; givesHealth: boolean };
    manualDoneForGame: Set<string> | undefined;
    pinRules: readonly PinRule[];
    /** the pack's pin categories: one may name what the game's own tick is called (MAP-48) */
    pinCategories: readonly PinCategory[] | undefined;
    /** route through every remaining pin of this one's category, when there are several */
    routeAll?: { label: string; count: number; onRoute: () => void } | null;
    /** the card is of a pin on a shared floor: no route goes to or from it (MAP-509) */
    noRoute?: boolean;
    /** the pin with this id on the map (for a pin's links), if it's there */
    resolvePin: (id: string) => MapLandmark | undefined;
    /** open another pin's card (following a link) */
    onOpenPin: (lm: MapLandmark) => void;
    /** the pin's context is held back (SPOILERS-24): its own Reveal, and what follows it */
    heldContext?: { revealKey: string; onRevealed: () => void } | null;
    /** what the game's data says of the actor this pin is (MAP-20), by its actor key */
    actors?: readonly { key: string; facts: ActorFacts; picture: string | null }[];
}

function spotPin(p: SpotPopoverProps) {
    const spotLm = p.spotCard.payload.landmark;
    const spotDone = spotLm
        ? getLandmarkDoneState(spotLm, p.gameState, p.manualDoneForGame, p.pinRules)
        : null;
    /* MAP-62: a pin the game ticked that is still a place keeps its route */
    const routable =
        spotLm !== undefined &&
        !p.noRoute &&
        spotDone !== null &&
        (!spotDone.done || isDonePlace(spotLm, spotDone, p.pinCategories));
    /* MAP-657: a live person only passes by, so there is nothing to mark done */
    const passing = (p.gameState?.npcs ?? []).some(actor => actor.id === spotLm?.id);
    const canMarkDone = !passing && !spotDone?.done;
    return { spotLm, customPin: p.spotCard.payload.customPin, spotDone, routable, canMarkDone };
}

/* Ask AI inline; the answer lands only on the card it was asked from (another pin may be open). */
async function askAiAboutSpot(p: SpotPopoverProps): Promise<void> {
    const { spotCard, setSpotCard } = p;
    setSpotCard(prev => (prev ? { ...prev, aiLoading: true } : prev));
    const inlineAnswer = await p.onAskAiAboutSpot(
        spotCard.payload.title,
        spotCard.payload.landmark,
    );
    if (inlineAnswer === null) {
        setSpotCard(null);
        return;
    }
    const askedPayload = spotCard.payload;
    const { text: aiReply, actions: aiActions, metaNote: aiMeta } = inlineAnswer;
    setSpotCard(prev =>
        prev && prev.payload === askedPayload
            ? { ...prev, aiLoading: false, aiReply, aiActions, aiMeta }
            : prev,
    );
}

/** The AI reply's buttons: wayfind to a pin, or continue the question in chat. */
function ReplyButtons(props: SpotPopoverProps) {
    const { spotCard, setSpotCard, onTriggerWayfind, onContinueNudgeInChat, next, placeId } = props;
    return (
        <>
            {spotCard.aiActions && spotCard.aiActions.length > 0 && (
                <div className="reply-actions nudge-suggestions">
                    {spotCard.aiActions.map(act =>
                        act.kind === 'waypoint' ? (
                            <button
                                key={act.id}
                                type="button"
                                className="reply-act-btn is-waypoint"
                                onClick={() => {
                                    setSpotCard(null);
                                    onTriggerWayfind(act);
                                }}
                            >
                                <IconRoute size={13} />
                                <span>
                                    {wayfindWords(
                                        act.targetName,
                                        { pinId: act.landmarkId, placeId },
                                        next ?? null,
                                    )}
                                </span>
                            </button>
                        ) : (
                            <AskOnly key={act.id}>
                                <button
                                    type="button"
                                    className="reply-act-btn is-followup"
                                    onClick={() => {
                                        setSpotCard(null);
                                        onContinueNudgeInChat(act.prompt, act.tierOverride);
                                    }}
                                >
                                    <IconChat size={13} />
                                    <span>{act.label}</span>
                                </button>
                            </AskOnly>
                        ),
                    )}
                </div>
            )}
        </>
    );
}

/** "Opened by: Door Switch [Show] [Waypoint]": how this pin connects to others on the map. */
function PinLinks(props: SpotPopoverProps) {
    const lm = props.spotCard.payload.landmark;
    const links = (lm?.links ?? []).flatMap(l => {
        const target = props.resolvePin(l.to);
        return target ? [{ label: l.label, target }] : [];
    });
    if (links.length === 0) return null;
    return (
        <ul className="pin-links">
            {links.map(({ label, target }) => (
                <li key={`${label}:${target.id}`}>
                    <span className="pin-link-text">
                        {label}: <strong>{target.label}</strong>
                    </span>
                    <button
                        type="button"
                        className="pin-link-btn"
                        onClick={() => props.onOpenPin(target)}
                    >
                        Show
                    </button>
                    <button
                        type="button"
                        className="pin-link-btn"
                        aria-label={`Waypoint to ${target.label}`}
                        onClick={() => {
                            props.onPlotRouteToLandmark(target);
                            props.setSpotCard(null);
                        }}
                    >
                        <IconRoute size={11} />
                    </button>
                </li>
            ))}
        </ul>
    );
}

/** Whether the card's pin is done, by the game's tick or the player's own (MAP-62). */
const doneNow = (p: SpotPopoverProps) => {
    const lm = p.spotCard.payload.landmark;
    return lm ? getLandmarkDoneState(lm, p.gameState, p.manualDoneForGame, p.pinRules).done : false;
};

/** Hint text (and the guided step), or the AI reply once asked. */
function SpotBody(props: SpotPopoverProps) {
    const { spotCard } = props;
    return (
        <div className="spot-body">
            {!spotCard.aiReply && spotCard.payload.tier1 !== '' && (
                <p className="spot-hint-copy">{spotCard.payload.tier1}</p>
            )}
            {!spotCard.aiReply && (
                <EnemyCardBar
                    spot={spotCard}
                    gameState={props.gameState}
                    bars={props.enemyBars}
                    done={doneNow(props)}
                />
            )}
            {!spotCard.aiReply && props.heldContext && (
                <div
                    className="unseen-row spot-held-context"
                    data-unseen={props.heldContext.revealKey}
                >
                    <UnseenMark />
                    <span className="unseen-row-label">What's here, not seen yet</span>
                    <RevealButton
                        revealKey={props.heldContext.revealKey}
                        onRevealed={props.heldContext.onRevealed}
                    />
                </div>
            )}
            {!spotCard.aiReply &&
                props.actors?.map(a => (
                    <ActorFactsCard
                        key={a.key}
                        actor={a.key}
                        facts={a.facts}
                        picture={a.picture}
                        state={props.gameState}
                    />
                ))}
            {!spotCard.aiReply && <PinLinks {...props} />}
            {spotCard.step2Open && spotCard.payload.tier2 && !spotCard.aiReply && (
                <p className="spot-hint-copy step2">{spotCard.payload.tier2}</p>
            )}
            {spotCard.aiReply && (
                <>
                    <div className="spot-ai-reply">{spotCard.aiReply}</div>
                    {spotCard.aiMeta && <div className="msg-meta">{spotCard.aiMeta}</div>}
                    <ReplyButtons {...props} />
                </>
            )}
        </div>
    );
}

/** Edit or delete the player's own note. */
function NoteActions(
    props: SpotPopoverProps & { customPin: NonNullable<SpotHintPayload['customPin']> },
) {
    const { customPin, setSpotCard, setNoteDraft, noteTitleInputRef, onDeleteCustomPin } = props;
    return (
        <>
            <button
                type="button"
                className="spot-action-btn"
                onClick={() => {
                    setSpotCard(null);
                    setNoteDraft({
                        id: customPin.id,
                        layerId: customPin.layerId,
                        u: customPin.u,
                        v: customPin.v,
                        world: customPin.world,
                        label: customPin.label,
                        note: customPin.note ?? '',
                        createdAt: customPin.createdAt,
                        isEdit: true,
                    });
                    window.setTimeout(() => noteTitleInputRef.current?.focus(), 40);
                }}
            >
                Edit
            </button>
            <button
                type="button"
                className="spot-action-btn danger-btn"
                onClick={() => {
                    onDeleteCustomPin(customPin.id);
                    setSpotCard(null);
                }}
            >
                Delete
            </button>
        </>
    );
}

/** "Route all Secrets (3)": one route through every remaining pin of this kind. */
function RouteAllButton({
    routeAll,
    close,
}: {
    routeAll: SpotPopoverProps['routeAll'];
    close: () => void;
}) {
    if (!routeAll) return null;
    return (
        <button
            type="button"
            className="spot-action-btn"
            onClick={() => {
                routeAll.onRoute();
                close();
            }}
        >
            <IconRoute size={12} />
            <span>
                Route all {routeAll.label} ({routeAll.count})
            </span>
        </button>
    );
}

/** Done / undone, guided step, route, note edit/delete, Ask AI, dismiss. */
function SpotActions(props: SpotPopoverProps) {
    const { spotCard, setSpotCard, onPlotRouteToLandmark, onTogglePinDone } = props;
    const { spotLm, customPin, spotDone, routable, canMarkDone } = spotPin(props);
    return (
        <div className="spot-actions">
            {spotLm && canMarkDone && (
                <button
                    type="button"
                    className="spot-action-btn done-toggle"
                    onClick={() => {
                        onTogglePinDone(spotLm, true);
                        setSpotCard(null);
                    }}
                >
                    <IconCheck size={12} />
                    <span>Mark as done</span>
                </button>
            )}
            {spotLm && spotDone?.manual && (
                <button
                    type="button"
                    className="spot-action-btn"
                    onClick={() => {
                        onTogglePinDone(spotLm, false);
                        setSpotCard(null);
                    }}
                >
                    <span>Mark uncollected</span>
                </button>
            )}
            {!spotCard.step2Open && spotCard.payload.tier2 && !spotCard.aiReply && (
                <button
                    type="button"
                    className="spot-action-btn"
                    onClick={() => setSpotCard({ ...spotCard, step2Open: true })}
                >
                    Guided step
                </button>
            )}
            <OpenMapButton {...props} close={() => setSpotCard(null)} />
            {spotLm && routable && (
                <button
                    type="button"
                    className="spot-action-btn"
                    onClick={() => onPlotRouteToLandmark(spotLm)}
                >
                    <IconRoute size={12} />
                    <span>Mark route</span>
                </button>
            )}
            <RouteAllButton
                routeAll={props.noRoute ? null : props.routeAll}
                close={() => setSpotCard(null)}
            />
            {customPin && <NoteActions {...props} customPin={customPin} />}
            <AskOnly>
                <button
                    type="button"
                    className="spot-action-btn primary"
                    disabled={spotCard.aiLoading}
                    onClick={() => void askAiAboutSpot(props)}
                >
                    {spotCard.aiLoading ? 'Asking…' : 'Ask AI'}
                </button>
            </AskOnly>
        </div>
    );
}

export function SpotPopover(props: SpotPopoverProps) {
    const { spotCard, setSpotCard } = props;
    const { spotDone, spotLm } = spotPin(props);
    return (
        <div className="spot-popover" onClick={e => e.stopPropagation()}>
            <div className="pop-title">
                <span className="spot-title-wrap">
                    <span>{spotCard.payload.title}</span>
                    {spotDone?.done && (
                        <span className="spot-status-pill">
                            {spotLm
                                ? doneStatusWord(
                                      spotDone,
                                      autoDoneWord(props.pinCategories, spotLm),
                                  )
                                : 'Done'}
                        </span>
                    )}
                </span>
                <button
                    type="button"
                    className="close-hit-btn"
                    aria-label="Close hint card"
                    onClick={() => setSpotCard(null)}
                >
                    <IconClose />
                </button>
            </div>
            <SpotBody {...props} />
            <SpotActions {...props} />
        </div>
    );
}
