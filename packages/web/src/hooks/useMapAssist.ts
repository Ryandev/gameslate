import { useEffect, useState } from 'react';
import type { CustomMapPin, PackData, GameState, MapLandmark, MapTrail } from '@mabelguide/sdk';
import type { ChatOptions } from '../settings/appConfig.js';
import type { CheckNotes } from '../notes/checkNotes.js';
import { findCheckNote } from '../notes/checkNotes.js';
import type { CompletionRequest, CompletionResult } from '../chat/completion.js';
import { errorText } from '../chat/completion.js';
import type { ReplyAction } from '../ai/llm.js';
import { cleanPersistedTurns } from '../ai/llm.js';
import type { NudgeCardState, SpotHintPayload } from '../map/map-types.js';
import type { PinOnMap } from '../chat/nudge.js';
import { nudgeQuery, nudgeTrail, seedTurnsWithNudge, withNudgeWaypoint } from '../chat/nudge.js';
import { playerWorld } from '../map/room-units.js';
import type { SpotContext } from '../map/spotHint.js';
import { buildSpotHint, spotQuestion } from '../map/spotHint.js';
import type { Chat } from './useChat.js';
import type { TrailState } from './useLiveSession.js';

export interface NudgeDeps {
    gameState: GameState | null;
    /** the pin a nudge may highlight on this map, if any (see pickNudgeTarget) */
    nudgeTarget: () => PinOnMap | null;
    activeTrail: TrailState;
    broadcastTrail: (trail: MapTrail | null) => void;
    complete: (req: CompletionRequest) => Promise<CompletionResult>;
    chat: Pick<Chat, 'chatTurns' | 'askCompanion' | 'showTurns'>;
    showChat: () => void;
}

/**
 * The map's "Nudge" card: a short AI hint on what to do next, optionally pointing at one spot on
 * this map, which can be sharpened, turned into a waypoint or continued in Chat.
 */
export function useNudge(deps: NudgeDeps) {
    const [nudgeCard, setNudgeCard] = useState<NudgeCardState | null>(null);
    const { activeTrail, broadcastTrail } = deps;
    const clearNudgeTrail = () => {
        if (activeTrail?.trail?.nudgeOnly) broadcastTrail(null);
    };
    useEffect(() => setNudgeCard(null), [deps.gameState?.locationId]);

    const runMapNudge = async (tier: 1 | 2 = 1) => {
        if (!deps.gameState) return;
        if (tier === 1 && nudgeCard) {
            setNudgeCard(null);
            return clearNudgeTrail();
        }
        const target = deps.nudgeTarget();
        if (target) broadcastTrail(nudgeTrail(target));
        else clearNudgeTrail();
        const title = tier === 1 ? 'Next Step Nudge' : 'Clearer Direction';
        setNudgeCard({ title, text: 'Checking your live progress…', loading: true, tier });
        try {
            const res = await deps.complete({
                prompt: nudgeQuery(tier),
                /* the core's own fixed words */
                asked: 'typed',
                tier,
                priorTurns: [],
                onPartial: text => {
                    if (text) setNudgeCard({ title, text, loading: true, tier });
                },
                /* no focused pin: a nudge weighs the player's whole live progress */
                fast: true,
                skipActions: false,
                multiWayfind: true,
            });
            const actions = withNudgeWaypoint(res.actions, target);
            const { cleanText: text, metaNote } = res;
            setNudgeCard({ title, text, loading: false, tier, actions, metaNote });
        } catch (err) {
            /* Recovered: the failure is shown on the nudge card as its text; the map stays usable. */
            setNudgeCard({ title, text: `Error: ${errorText(err)}`, loading: false, tier });
        }
    };

    const dismissNudge = () => {
        setNudgeCard(null);
        clearNudgeTrail();
    };

    const continueNudgeInChat = (followUpPrompt?: string, tierOverride?: 1 | 2 | 3) => {
        const snapshot = nudgeCard;
        setNudgeCard(null);
        deps.showChat();
        const seeded = seedTurnsWithNudge(cleanPersistedTurns(deps.chat.chatTurns), snapshot);
        if (followUpPrompt)
            void deps.chat.askCompanion(followUpPrompt, { tier: tierOverride, baseTurns: seeded });
        else deps.chat.showTurns(seeded);
    };

    return {
        nudgeCard,
        closeNudgeCard: () => setNudgeCard(null),
        runMapNudge,
        dismissNudge,
        continueNudgeInChat,
    };
}

export interface SpotDeps {
    spot: Omit<SpotContext, 'gameState'> & { gameState: GameState | null };
    /** the place's map: the player's room picks the floor whose shifts put them in the world */
    locMap: Parameters<typeof playerWorld>[0];
    customPinsForLocation: CustomMapPin[];
    checkNotes: CheckNotes | null;
    locationTitle: string;
    /** where a pin is, out of context: its own floor's levels, not the floor the player is on */
    pinPlaceTitle: (lm: MapLandmark) => string;
    chatOptions: ChatOptions;
    complete: (req: CompletionRequest) => Promise<CompletionResult>;
    broadcastTrail: (trail: MapTrail | null) => void;
    /** the pack's world scale and compass (absent for games without a pack) */
    world: PackData['world'] | undefined;
}

/** What the map's spot card shows for a pin, and its "Ask AI" (a fresh question, not a chat turn). */
export function spotCard(deps: SpotDeps) {
    const getSpotHint = (lm: MapLandmark | null): SpotHintPayload | null => {
        const { gameState } = deps.spot;
        return gameState ? buildSpotHint({ ...deps.spot, gameState }, lm) : null;
    };

    const askAiAboutSpot = async (
        title: string,
        lm?: MapLandmark,
    ): Promise<{ text: string; actions: ReplyAction[]; metaNote?: string }> => {
        const prompt = spotQuestion({
            title,
            lm,
            customPin: lm ? deps.customPinsForLocation.find(cp => cp.id === lm.id) : undefined,
            locationTitle: lm ? deps.pinPlaceTitle(lm) : deps.locationTitle,
            note: findCheckNote(deps.checkNotes, deps.spot.gameState?.locationId, lm),
            player: playerWorld(deps.locMap, deps.spot.gameState?.position),
            ...(deps.world ? { world: deps.world } : {}),
        });
        /* each pin is its own question: threading it onto Chat made a new pin read as a follow-up */
        try {
            const res = await deps.complete({
                prompt,
                /* written around the pack's pin and area names (CHAT-10) */
                asked: 'suggested',
                tier: deps.chatOptions.hintTier,
                priorTurns: [],
                focusedLandmark: lm,
                fast: Boolean(deps.chatOptions.fastMode),
                skipActions: false,
            });
            if (res.trail) deps.broadcastTrail(res.trail);
            return { text: res.cleanText, actions: res.actions, metaNote: res.metaNote };
        } catch (err) {
            /* Recovered: the failure is returned as the assistant's reply text, so the chat shows what went wrong. */
            return { text: `Error: ${errorText(err)}`, actions: [] };
        }
    };
    return { getSpotHint, askAiAboutSpot };
}
