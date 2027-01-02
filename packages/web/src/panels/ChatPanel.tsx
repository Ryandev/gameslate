import type { MapTrail } from '@mabelguide/sdk';
import type { ReactNode, RefObject } from 'react';
import type {
    AskCompanion,
    ChatOptions,
    DisplayTurn,
    WaypointAction,
} from '../settings/appConfig.js';
import { IconChat, IconCheck, IconRoute, IconSend } from '../icons.js';
import type { ContextualPromptChip } from '../ai/chat-chips.js';
import type { PanelChromeProps } from './PanelChrome.js';
import { InlineOptions, OptionToggle } from './PanelChrome.js';
import { LIMIT_NEEDED_MESSAGE } from '../ai/ai-settings.js';
import { NoAiNote } from './AiHelp.js';
import type { SettingsPageId } from '../settings/settings-route.js';
import { useChatOff } from '../chat/chatOff.js';
import { moveAlongButtons } from '../widgets/groupArrows.js';
import { activeWaypointWords } from '../map/route-words.js';

type ContextualPrompt = ContextualPromptChip;

interface ChatPanelProps extends PanelChromeProps {
    gameTitle: string | undefined;
    locationTitle: string;
    options: ChatOptions;
    onChangeOptions: (next: ChatOptions) => void;
    turns: DisplayTurn[];
    onClearChat: () => void;
    streaming: boolean;
    /** under a question the model was too busy to answer (SETTINGS-840); null otherwise */
    busyCard?: ReactNode;
    /** kept by the app so a half-typed question survives switching panels */
    draft: string;
    onChangeDraft: (next: string) => void;
    chatLogRef: RefObject<HTMLDivElement | null>;
    composerInputRef: RefObject<HTMLInputElement | null>;
    activeTrail: { trail: MapTrail | null; seq: number } | null;
    mapEnabled: boolean;
    onShowMap: () => void;
    onSetWaypoint: (action: WaypointAction) => void;
    onClearTrail: () => void;
    contextualPrompts: ContextualPrompt[];
    askCompanion: AskCompanion;
    /** an AI is set up on this device; without one the question box gives way to the note */
    aiReady: boolean;
    /** the AI is set up but its type charges and no usage limit is chosen (SETTINGS-36) */
    aiNeedsLimit: boolean;
    onOpenSettings: (page: SettingsPageId) => void;
}

/** SETTINGS-36: chat waits for a usage limit, and says where to set one. */
function LimitNeededNote(props: { onOpenSettings: (page: SettingsPageId) => void }) {
    return (
        <div className="no-ai-note" role="status">
            <p className="no-ai-title">{LIMIT_NEEDED_MESSAGE}</p>
            <div className="no-ai-actions">
                <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => props.onOpenSettings('ai')}
                >
                    Open Settings → Chat AI
                </button>
            </div>
        </div>
    );
}

const HINT_TIERS = [
    [1, 'Subtle'],
    [2, 'Guided'],
    [3, 'Direct'],
] as const;

function HintStyleBar(props: { options: ChatOptions; onChange: (next: ChatOptions) => void }) {
    const { options } = props;
    return (
        <div className="chat-config-bar">
            <span>Hint style</span>
            <div
                className="depth-pills"
                role="radiogroup"
                aria-label="Hint style"
                onKeyDown={moveAlongButtons}
            >
                {HINT_TIERS.map(([tier, label]) => (
                    <button
                        key={tier}
                        type="button"
                        className={`d-pill ${options.hintTier === tier ? 'active' : ''}`}
                        onClick={() => props.onChange({ ...options, hintTier: tier })}
                    >
                        {label}
                    </button>
                ))}
            </div>
        </div>
    );
}

function ChatOptionsBlock(props: ChatPanelProps) {
    const { options, onChangeOptions } = props;
    return (
        <InlineOptions title="Chat Options" onClose={() => props.setOpenPanelOptions(null)}>
            <OptionToggle
                label="Draw AI routes onto Map"
                checked={options.drawMapTrails}
                onToggle={() =>
                    onChangeOptions({ ...options, drawMapTrails: !options.drawMapTrails })
                }
            />
            <OptionToggle
                label="Fast responses (Haiku 5.5)"
                checked={Boolean(options.fastMode)}
                onToggle={() => onChangeOptions({ ...options, fastMode: !options.fastMode })}
            />
            {props.turns.length > 0 && (
                <div className="opt-footer-row">
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => {
                            props.onClearChat();
                            props.setOpenPanelOptions(null);
                        }}
                    >
                        Clear chat for {props.gameTitle ?? 'this game'}
                    </button>
                </div>
            )}
        </InlineOptions>
    );
}

function ReplyActions(props: ChatPanelProps & { turn: DisplayTurn }) {
    const { turn: t, activeTrail, mapEnabled } = props;
    const isWaypointActive = (landmarkId: string | undefined) =>
        Boolean(activeTrail?.trail?.waypoints.some(w => w.landmarkId === landmarkId));
    if (t.actions && t.actions.length > 0) {
        return (
            <div className="reply-actions">
                {t.actions.map(act => {
                    if (act.kind === 'waypoint') {
                        const isWpActive = isWaypointActive(act.landmarkId);
                        return (
                            <button
                                key={act.id}
                                type="button"
                                className={`reply-act-btn is-waypoint ${isWpActive ? 'active' : ''}`}
                                onClick={() => props.onSetWaypoint(act)}
                            >
                                {isWpActive && !mapEnabled ? (
                                    <IconCheck size={13} />
                                ) : (
                                    <IconRoute size={13} />
                                )}
                                <span>
                                    {isWpActive
                                        ? activeWaypointWords(act.targetName, mapEnabled)
                                        : act.label}
                                </span>
                            </button>
                        );
                    }
                    return (
                        <button
                            key={act.id}
                            type="button"
                            className="reply-act-btn is-followup"
                            disabled={props.streaming}
                            onClick={() =>
                                void props.askCompanion(act.prompt, { tier: act.tierOverride })
                            }
                        >
                            <IconChat size={13} />
                            <span>{act.label}</span>
                        </button>
                    );
                })}
                {t.actions.some(a => a.kind === 'waypoint' && isWaypointActive(a.landmarkId)) && (
                    <button type="button" className="reply-act-clear" onClick={props.onClearTrail}>
                        Clear waypoint
                    </button>
                )}
            </div>
        );
    }
    if (!t.trailLabel || !activeTrail?.trail) return null;
    return (
        <div className="map-link-card">
            <button
                type="button"
                className="map-link-jump"
                onClick={() => {
                    if (mapEnabled) props.onShowMap();
                }}
            >
                <IconRoute />
                <span>{t.trailLabel} on Map</span>
            </button>
            <button type="button" className="map-link-clear" onClick={props.onClearTrail}>
                Clear
            </button>
        </div>
    );
}

function Composer(props: ChatPanelProps) {
    const { draft } = props;
    return (
        <form
            className="composer"
            onSubmit={e => {
                e.preventDefault();
                const q = draft.trim();
                if (!q || props.streaming) return;
                props.onChangeDraft('');
                void props.askCompanion(q, { asked: 'typed' });
            }}
        >
            <input
                ref={props.composerInputRef}
                className="composer-input"
                type="text"
                value={draft}
                onChange={e => props.onChangeDraft(e.currentTarget.value)}
                placeholder="Ask a question…"
            />
            <button
                type="submit"
                className="send-btn"
                aria-label="Send question"
                disabled={props.streaming}
            >
                <IconSend />
            </button>
        </form>
    );
}

/** The AI companion: hint style, conversation, suggested prompts and the composer. */
export function ChatPanel(props: ChatPanelProps) {
    const { turns, locationTitle } = props;
    const chatOff = useChatOff();
    return (
        <section className="standalone-panel chat-panel">
            {/* takes the focus when the busy card in it goes (SETTINGS-838) */}
            <div className="chat-feed" ref={props.chatLogRef} tabIndex={-1}>
                {props.titleStrip}
                {/* the hint style and the options sit in the column under the title (SHELL-14) */}
                <HintStyleBar options={props.options} onChange={props.onChangeOptions} />
                {props.openPanelOptions === 'chat' && <ChatOptionsBlock {...props} />}
                {turns.length === 0 && (
                    <div className="chat-empty-state">
                        <h3>{locationTitle}</h3>
                        <p>
                            Ask about a room, key, or puzzle in{' '}
                            {props.gameTitle ?? 'your current game'}. Answers are filtered to your
                            live progress and can mark routes directly onto your Map screen.
                        </p>
                    </div>
                )}

                {turns.map((t, idx) =>
                    t.role === 'user' ? (
                        <div key={idx} className="msg-user">
                            {t.content}
                        </div>
                    ) : (
                        <div key={idx} className="msg-reply">
                            <div className="msg-reply-text">{t.content}</div>
                            <ReplyActions {...props} turn={t} />
                            {t.metaNote && <div className="msg-meta">{t.metaNote}</div>}
                        </div>
                    ),
                )}
                {props.busyCard}
            </div>

            <div className="chat-footer">
                <div className="prompt-row">
                    {(chatOff !== null ? [] : props.contextualPrompts).map(chip => (
                        <button
                            key={chip.id}
                            type="button"
                            className="pr-btn"
                            title={chip.label}
                            disabled={props.streaming}
                            onClick={() =>
                                void props.askCompanion(chip.prompt, {
                                    tier: chip.tierOverride,
                                    landmark: chip.landmark,
                                })
                            }
                        >
                            <span className="pr-btn-text">{chip.label}</span>
                        </button>
                    ))}
                </div>
                {chatOff !== null ? (
                    <div className="no-ai-note" role="status" data-testid="chat-off">
                        <p className="no-ai-title">{chatOff}</p>
                    </div>
                ) : !props.aiReady ? (
                    <NoAiNote onOpenSettings={props.onOpenSettings} />
                ) : props.aiNeedsLimit ? (
                    <LimitNeededNote onOpenSettings={props.onOpenSettings} />
                ) : (
                    <Composer {...props} />
                )}
            </div>
        </section>
    );
}
