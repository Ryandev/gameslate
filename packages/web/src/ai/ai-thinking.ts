import { tableModelId } from './ai-prices.js';
import type { AiKind } from './ai-settings.js';

/*
 * What Anthropic's models do before they answer (SETTINGS-850). Thinking counts toward the reply's
 * `max_tokens` and is billed as output, and what turns it off differs by model: the wrong word for
 * it is a 400. Read 2026-12-29 on platform.claude.com/docs/en/build-with-claude/thinking/reference/
 * configuration, "Thinking types by model".
 */
const ALWAYS_THINKS: ReadonlySet<string> = new Set([
    'claude-fable-5',
    'claude-fable-5-1',
    'claude-fable-5-2',
    'claude-mythos-5',
    'claude-mythos-5-1',
    'claude-mythos-5-2',
    'claude-mythos-preview',
    'claude-opus-5-5',
    'claude-opus-5-6',
    'claude-sonnet-5-6',
]);
const TURNED_OFF_BY: ReadonlyMap<string, 'disabled' | 'between_tools'> = new Map([
    ['claude-haiku-5-5', 'disabled'],
    ['claude-opus-5', 'disabled'],
    ['claude-sonnet-5', 'disabled'],
    ['claude-sonnet-5-5', 'between_tools'],
]);

/**
 * The output a question's thinking is estimated at: the room Anthropic says to add for a chat at low
 * effort (models/sonnet-5-6/migration-guide, "About 1,024"). Not measured: there is no key to ask
 * with.
 */
export const THINKING_TOKENS = 1024;

/** The thinking one question to this model is estimated to be charged for. */
export const thinkingTokens = (kind: AiKind, model: string): number =>
    kind === 'anthropic' && ALWAYS_THINKS.has(tableModelId(kind, model)) ? THINKING_TOKENS : 0;

/* twice the room Anthropic says to add: a cap costs nothing until it is used */
const THINKING_ROOM = 2 * THINKING_TOKENS;

/** What a request says about thinking, and its cap for a reply of `replyTokens`. A model we know
 * nothing of is asked nothing, but has the room. */
export function thinkingParams(model: string, replyTokens: number) {
    const id = tableModelId('anthropic', model);
    const type = TURNED_OFF_BY.get(id);
    if (type !== undefined) return { max_tokens: replyTokens, thinking: { type } };
    return {
        max_tokens: replyTokens + THINKING_ROOM,
        ...(ALWAYS_THINKS.has(id) ? { output_config: { effort: 'low' } } : {}),
    };
}
