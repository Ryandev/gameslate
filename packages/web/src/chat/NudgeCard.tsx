import type { MapTrail, Position3D } from '@mabelguide/sdk';
import { AskOnly } from './canAsk.js';
import { IconChat, IconClose, IconRoute } from '../icons.js';
import type { ReplyAction } from '../ai/llm.js';
import type { MapPanelProps, NudgeCardState } from '../map/map-types.js';

/*
 * The Map Nudge card: the hint, then places to wayfind to (with live distance) and questions to
 * carry on in chat; "Clearer direction" asks again one tier more specific.
 */

type WaypointAction = Extract<ReplyAction, { kind: 'waypoint' }>;
type FollowupAction = Extract<ReplyAction, { kind: 'followup' }>;

/** The card's buttons; on a tier-1 nudge, "More specific hint" is the card's own button instead. */
export function nudgeSuggestions(card: NudgeCardState): {
    waypoints: WaypointAction[];
    followups: FollowupAction[];
} {
    const shown = (card.actions ?? []).filter(
        a => !(card.tier === 1 && a.kind === 'followup' && a.label === 'More specific hint'),
    );
    return {
        waypoints: shown.filter((a): a is WaypointAction => a.kind === 'waypoint'),
        followups: shown.filter((a): a is FollowupAction => a.kind === 'followup'),
    };
}

/** "Wayfinding: Clock Town" while active, "Exit: Clock Town" for exits, else the target. */
export function waypointChipLabel(targetName: string, active: boolean): string {
    const isExit = /^Exit to\s+/i.test(targetName);
    const short = targetName.replace(/^Exit to\s+/i, '');
    if (active) return `Wayfinding: ${short}`;
    return isExit ? `Exit: ${short}` : short;
}

/** Straight-line metres from the player (never "0m"); none without a position or world scale. */
export function waypointDistance(
    world: [number, number, number],
    pos: Position3D | null,
    unitsPerMeter: number | undefined,
): string | null {
    if (!pos || unitsPerMeter === undefined) return null;
    return `${Math.max(1, Math.round(Math.hypot(world[0] - pos.x, world[2] - pos.z) / unitsPerMeter))}m`;
}

type NudgeCardProps = Pick<
    MapPanelProps,
    'onTriggerWayfind' | 'onContinueNudgeInChat' | 'onUpgradeNudge' | 'onDismissNudgeCard'
> & {
    card: NudgeCardState;
    trail: MapTrail | null;
    position: Position3D | null;
    unitsPerMeter: number | undefined;
};

function WayfindTargets(props: NudgeCardProps & { actions: WaypointAction[] }) {
    const { trail } = props;
    const routing = trail && !trail.nudgeOnly ? trail : null;
    return (
        <div className="nudge-sug-group">
            <div className="nudge-sug-kicker">Wayfind Targets</div>
            <div className="nudge-sug-list">
                {props.actions.map(act => {
                    const active = Boolean(
                        routing?.waypoints.some(w => w.landmarkId === act.landmarkId),
                    );
                    const dist = waypointDistance(act.world, props.position, props.unitsPerMeter);
                    return (
                        <button
                            key={act.id}
                            type="button"
                            className={`reply-act-btn is-waypoint ${active ? 'active' : ''}`}
                            onClick={() => props.onTriggerWayfind(act)}
                        >
                            <IconRoute size={13} />
                            <span>{waypointChipLabel(act.targetName, active)}</span>
                            {dist && <span className="wp-chip-dist">{dist}</span>}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

function ChatSuggestions(props: NudgeCardProps & { actions: FollowupAction[] }) {
    return (
        <AskOnly>
            <div className="nudge-sug-group">
                <div className="nudge-sug-kicker">Carry On in Chat</div>
                <div className="nudge-sug-list">
                    {props.actions.map(act => (
                        <button
                            key={act.id}
                            type="button"
                            className="reply-act-btn is-followup"
                            onClick={() =>
                                props.onContinueNudgeInChat(act.prompt, act.tierOverride)
                            }
                        >
                            <IconChat size={13} />
                            <span>{act.label}</span>
                        </button>
                    ))}
                    <button
                        type="button"
                        className="reply-act-btn is-chat-jump"
                        onClick={() => props.onContinueNudgeInChat()}
                    >
                        <IconChat size={13} />
                        <span>Continue in Chat</span>
                    </button>
                </div>
            </div>
        </AskOnly>
    );
}

export function NudgeCard(props: NudgeCardProps) {
    const { card } = props;
    const { waypoints, followups } = nudgeSuggestions(card);
    return (
        <div className="spot-popover" onClick={e => e.stopPropagation()}>
            <div className="pop-title">
                <span>{card.title}</span>
                <button
                    type="button"
                    className="close-hit-btn"
                    aria-label="Close nudge"
                    onClick={props.onDismissNudgeCard}
                >
                    <IconClose />
                </button>
            </div>
            <div className="spot-body">
                <p className="spot-hint-copy">{card.text}</p>
                {card.metaNote && <div className="msg-meta">{card.metaNote}</div>}
                {!card.loading && (
                    <div className="nudge-suggestions-stack">
                        {waypoints.length > 0 && <WayfindTargets {...props} actions={waypoints} />}
                        <ChatSuggestions {...props} actions={followups} />
                    </div>
                )}
            </div>
            <div className="spot-actions">
                {card.tier === 1 && !card.loading && (
                    <AskOnly>
                        <button
                            type="button"
                            className="spot-action-btn primary"
                            onClick={props.onUpgradeNudge}
                        >
                            Clearer direction
                        </button>
                    </AskOnly>
                )}
                <button
                    type="button"
                    className="spot-action-btn"
                    onClick={props.onDismissNudgeCard}
                >
                    Dismiss
                </button>
            </div>
        </div>
    );
}
