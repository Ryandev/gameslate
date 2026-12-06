import { type GameState, type MapLandmark } from '@gameslate/sdk';
import type { PinRule } from '@gameslate/sdk';
import { effectiveLandmarkKind, isPinCollected, isPinHidden } from '@gameslate/sdk';
import { z } from 'zod';

/* Saved on this device and read back through these schemas (appConfig.loadJson). */
export const LlmSettingsSchema = z.object({
    provider: z.enum(['gemini', 'anthropic', 'openrouter']),
    model: z.string(),
    apiKey: z.string(),
});
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;
export type LlmProviderId = LlmSettings['provider'];

const HintTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const ChatTurnSchema = z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string(),
    tier: HintTierSchema.optional(),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

export const ReplyActionSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('waypoint'),
        id: z.string(),
        label: z.string(),
        targetName: z.string(),
        landmarkId: z.string(),
        world: z.tuple([z.number(), z.number(), z.number()]),
        layerId: z.string(),
        objectiveId: z.string().optional(),
    }),
    z.object({
        kind: z.literal('followup'),
        id: z.string(),
        label: z.string(),
        prompt: z.string(),
        tierOverride: HintTierSchema.optional(),
    }),
]);
export type ReplyAction = z.infer<typeof ReplyActionSchema>;

/** One hint tier more specific; tier 3 (step by step) is already the most. */
export const nextTier = (tier: 1 | 2 | 3): 2 | 3 => (tier === 1 ? 2 : 3);

export function shortenChipText(text: string, maxLen = 28): string {
    const clean = text.replace(/^[^\p{L}\p{N}]+\s*/u, '').trim();
    if (clean.length <= maxLen) return clean;
    return clean.slice(0, maxLen - 1).trimEnd() + '…';
}

export function makePinKey(locationId: string | undefined, landmarkId: string): string {
    return `${locationId ?? ''}:${landmarkId}`;
}

/* pin rules match the kind the map draws (PinRule.match.kind), not only a stated one */
const withEffectiveKind = (lm: MapLandmark) => ({ ...lm, kind: effectiveLandmarkKind(lm) });

export function isLandmarkAlreadyCollected(
    lm: MapLandmark,
    state: GameState | null | undefined,
    pinRules: readonly PinRule[],
): boolean {
    if (!state) return false;
    if (lm.requiresObjective && state.objectives[lm.requiresObjective] === 'complete') {
        return true;
    }
    if (
        lm.chestFlag !== undefined &&
        state.stats?.chestFlags !== undefined &&
        ((state.stats.chestFlags >>> lm.chestFlag) & 1) === 1
    ) {
        return true;
    }
    // OoT Gold Skulltula tokens: gsFlags byte `index` lives in stats.gsFlags{index>>2}, little-endian
    if (lm.gsFlag) {
        const word = state.stats?.[`gsFlags${lm.gsFlag.index >> 2}`];
        if (word !== undefined && ((word >>> ((lm.gsFlag.index & 3) * 8)) & lm.gsFlag.mask) !== 0) {
            return true;
        }
    }
    return isPinCollected(withEffectiveKind(lm), pinRules, state);
}

/** The pack says this pin isn't there right now (e.g. an NPC on another day of the cycle). */
export function isLandmarkHidden(
    lm: MapLandmark,
    state: GameState | null | undefined,
    pinRules: readonly PinRule[],
): boolean {
    return Boolean(state && isPinHidden(withEffectiveKind(lm), pinRules, state));
}

export function getLandmarkDoneState(
    lm: MapLandmark,
    state: GameState | null | undefined,
    manualDoneForGame: Set<string> | undefined,
    pinRules: readonly PinRule[],
): { done: boolean; manual: boolean; auto: boolean } {
    const auto = isLandmarkAlreadyCollected(lm, state, pinRules);
    const manual = Boolean(state && manualDoneForGame?.has(makePinKey(state.locationId, lm.id)));
    return { done: auto || manual, manual, auto };
}

/* The meta tags the system prompt asks the model to end replies with (read in reply-actions.ts). */
export const TRAIL_TAG_RE = /\[\[TRAIL:([^|\]]+)\|([^\]]+)\]\]/i;
export const WAYPOINT_TAG_GLOBAL_RE = /\[\[WAYPOINT:([^|\]]+)\|([^\]]+)\]\]/gi;
export const ASK_TAG_GLOBAL_RE = /\[\[ASK:([^|\]]+)\|([^\]]+)\]\]/gi;
const ANY_COMPLETE_META_TAG_RE = /\[\[(?:TRAIL|WAYPOINT|ASK):[^\]]*\]\]/gi;
const PARTIAL_META_SUFFIX_RE = /\s*\[\[[^\]]*$/;

export function stripTrailTagForDisplay(text: string): string {
    return text.replace(ANY_COMPLETE_META_TAG_RE, '').replace(PARTIAL_META_SUFFIX_RE, '').trim();
}

/* Placeholder or failed replies a turn may have been saved with: never shown or sent again. */
const isDeadReply = (text: string) =>
    !text || text === '…' || text === '(Empty response)' || text.startsWith('Error:');

/**
 * Saved turns as strict user/assistant pairs: a dead reply drops the question it answered,
 * consecutive turns of one role keep the last, and a leading reply or trailing question is dropped.
 * Input is already schema-checked (useChat's savedTurns), so turns are well-formed here.
 */
export function cleanPersistedTurns<T extends ChatTurn>(raw: readonly T[]): T[] {
    const out: T[] = [];
    for (const t of raw) {
        const text = t.content.trim();
        const last = out.at(-1);
        if (isDeadReply(text)) {
            if (t.role === 'assistant' && last?.role === 'user') out.pop();
            continue;
        }
        if (!last && t.role === 'assistant') continue;
        if (last?.role === t.role) out[out.length - 1] = { ...t, content: text };
        else out.push({ ...t, content: text });
    }
    if (out.at(-1)?.role === 'user') out.pop();
    return out;
}

export function sanitizeChatHistoryForLlm(history: ChatTurn[]): ChatTurn[] {
    const cleaned = cleanPersistedTurns(history).map(t => ({ role: t.role, content: t.content }));
    const sliced = cleaned.slice(-8);
    while (sliced.length > 0 && sliced[0].role !== 'user') {
        sliced.shift();
    }
    return sliced;
}
