import {
    fieldText,
    historyTurns,
    LlmRequestSchema,
    parseUpstreamLine,
    type HistoryTurn,
} from './boundaries.js';

/*
 * The web app's chat request, turned into what goes upstream, and the upstream stream relayed back.
 * Pure apart from the reader/writer they are handed, so both are tested without a server.
 */

/** Recent turns sent upstream; older ones are dropped to bound the prompt. */
const MAX_HISTORY_TURNS = 8;

export type ChatRequest =
    | {
          kind: 'ok';
          systemPrompt: string;
          userMessage: string;
          history: HistoryTurn[];
          fast: boolean;
      }
    | { kind: 'error'; message: string };

/* Placeholder or failed replies the web app may have persisted: never sent upstream. */
const isDeadReply = (text: string) =>
    !text || text === '…' || text === '(Empty response)' || text.startsWith('Error:');

/**
 * Strict user/assistant alternation for the Messages API: a dead reply drops the question it
 * answered, consecutive turns of one role keep the last, and the window starts on a user turn and
 * ends on an assistant turn (the new message is appended after it).
 */
export function cleanHistory(turns: readonly HistoryTurn[]): HistoryTurn[] {
    const pairs: HistoryTurn[] = [];
    for (const turn of turns) {
        const text = turn.content.trim();
        const last = pairs.at(-1);
        if (isDeadReply(text)) {
            if (turn.role === 'assistant' && last?.role === 'user') pairs.pop();
            continue;
        }
        if (!last && turn.role === 'assistant') continue;
        if (last?.role === turn.role) pairs[pairs.length - 1] = { role: turn.role, content: text };
        else pairs.push({ role: turn.role, content: text });
    }
    if (pairs.at(-1)?.role === 'user') pairs.pop();
    const window = pairs.slice(-MAX_HISTORY_TURNS);
    while (window.length > 0 && window[0]?.role !== 'user') window.shift();
    return window;
}

export function parseChatRequest(bodyText: string): ChatRequest {
    let json: unknown;
    try {
        json = JSON.parse(bodyText);
    } catch {
        /* Answered with 400 by the caller; not a daemon fault. */
        return { kind: 'error', message: 'Invalid JSON.' };
    }
    const r = LlmRequestSchema.safeParse(json);
    if (!r.success) return { kind: 'error', message: 'Invalid JSON.' };
    const userMessage = fieldText(r.data.userMessage).trim();
    const systemPrompt = fieldText(r.data.systemPrompt).trim();
    if (!userMessage || !systemPrompt) return { kind: 'error', message: 'Missing prompt.' };
    return {
        kind: 'ok',
        systemPrompt,
        userMessage,
        history: cleanHistory(historyTurns(r.data.history)),
        fast: Boolean(r.data.fast),
    };
}

export interface RelayOutcome {
    /** Text characters relayed; 0 means the model said nothing visible. */
    chars: number;
    streamError: string | null;
}

/** Relays Anthropic's SSE text deltas to the web app as `{text}` events. */
export async function relayUpstreamSse(
    body: ReadableStream<Uint8Array>,
    write: (sseEvent: string) => void,
): Promise<RelayOutcome> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const outcome: RelayOutcome = { chars: 0, streamError: null };
    const handleLine = (rawLine: string): void => {
        const evt = parseUpstreamLine(rawLine);
        if (evt === null) return;
        if ('error' in evt) {
            outcome.streamError = evt.error;
            return;
        }
        outcome.chars += evt.text.length;
        write(`data: ${JSON.stringify({ text: evt.text })}\n\n`);
    };
    let buf = '';
    for (;;) {
        const { value, done } = await reader.read();
        if (done) {
            buf += decoder.decode();
            if (buf.trim()) handleLine(buf);
            return outcome;
        }
        buf += decoder.decode(value, { stream: true });
        let nl = buf.indexOf('\n');
        while (nl !== -1) {
            handleLine(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
            nl = buf.indexOf('\n');
        }
    }
}
