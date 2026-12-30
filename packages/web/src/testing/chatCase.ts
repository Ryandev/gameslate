import {
    objectivesById,
    type CustomMapPin,
    type GameManifest,
    type GameState,
    type HintGraph,
    type PackData,
    type SessionEvent,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import type { LlmSettings } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { OnReplyUsage } from '../ai/reply-count.js';
import {
    runCompletion,
    type CompletionContext,
    type CompletionRequest,
    type CompletionResult,
} from '../chat/completion.js';
import { withNextGoal } from '../map/nextMark.js';
import { categoryOfferedFor } from '../map/pinVisibility.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import { playerPlaceOf } from '../spoilers/spoiler-scope.js';

/*
 * One moment of a game and one question about it, asked through the app's own `runCompletion`
 * (#1153): what `tools/chat-context.mjs` prints or sends, and what the chat's tests read.
 */

export interface ChatCase {
    pack: PackData;
    manifest: GameManifest;
    hintGraph?: HintGraph | null;
    state: GameState;
    /** the pack's facts about the state, as the daemon computes them */
    facts?: string[];
    events?: SessionEvent[];
    level: SpoilerLevel;
    reveals?: string[];
    /** places this device has seen the player in, beside the one they are in */
    visited?: string[];
    notes?: CustomMapPin[];
    question: string;
    /** a chip's or an Ask button's question; else as the player typed it */
    asked?: CompletionRequest['asked'];
    tier?: CompletionRequest['tier'];
}

function contextOf(
    c: ChatCase,
    llmSettings: LlmSettings,
    now: Date,
    onReplyUsage: OnReplyUsage,
): CompletionContext {
    const { pack, manifest, state } = c;
    return {
        pack,
        packViews: { facts: c.facts ?? [], statusStrip: null, timelines: [] },
        manifest,
        hintGraph: c.hintGraph ?? null,
        gameState: state,
        events: c.events ?? [],
        diffRanks: undefined,
        objectives: objectivesById(manifest),
        manualDoneForGame: new Set(),
        customPinsForGame: c.notes ?? [],
        chatOptions: { hintTier: c.tier ?? 2, drawMapTrails: true },
        llmSettings,
        aiUsage: emptyUsage(now),
        onReplyUsage,
        now: () => now,
        categoryShown: categoryOfferedFor({
            gameId: pack.id,
            mapOptions: mapOptionsFromSaved({}),
            pack,
        }),
        spoilers: withNextGoal(
            {
                level: c.level,
                reveals: c.reveals ?? [],
                state,
                manifest,
                visited: new Set(c.visited ?? []),
                here: playerPlaceOf(state, true),
            },
            pack,
            true,
        ),
    };
}

/** Asks the case's question as the app does, over the page's `fetch`. */
export function askCase(
    c: ChatCase,
    settings: LlmSettings,
    now: Date,
    onUsage: OnReplyUsage = () => {},
): Promise<CompletionResult> {
    return runCompletion(contextOf(c, settings, now, onUsage), {
        prompt: c.question,
        asked: c.asked ?? 'typed',
        tier: c.tier ?? 2,
        priorTurns: [],
        skipActions: false,
    });
}

export interface PromptPart {
    name: string;
    text: string;
}

const SECTION = /<game_data name="([A-Z_]+)">\n([\s\S]*?)\n<\/game_data>/g;

/** The instructions' parts: each data section by its name, and `RULES`, all that is outside them. */
export function promptParts(systemPrompt: string): PromptPart[] {
    const sections = [...systemPrompt.matchAll(SECTION)].map(m => ({
        name: m[1] ?? '',
        text: m[2] ?? '',
    }));
    return [{ name: 'RULES', text: systemPrompt.replace(SECTION, '') }, ...sections];
}
