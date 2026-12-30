import { guard } from '@mabelguide/sdk';
import { z } from 'zod';
import type { FetchFn } from '../ai/llm-stream.js';

/*
 * An Anthropic Messages API that refuses what the real one's documentation says it refuses, and
 * thinks as long as Anthropic says to leave room for in a chat. There is no key to ask the real one
 * with, so this is the documentation, read 2026-12-29 on platform.claude.com/docs/en:
 *   build-with-claude/thinking/reference/configuration   ("Thinking types by model", "Output limit")
 *   build-with-claude/effort                             (the models that take an effort)
 *   models/sonnet-5-6/migration-guide                    (the 400s; "About 1,024" for a chat)
 * It is written apart from ai-thinking.ts on purpose: a mistake there must not be repeated here.
 */

const Body = z.object({
    model: z.string(),
    max_tokens: z.number(),
    thinking: z.object({ type: z.string() }).optional(),
    output_config: z.object({ effort: z.string() }).optional(),
    messages: z.array(z.object({ role: z.string() })),
});
type Body = z.infer<typeof Body>;

const THINKS = 1024;
/** the reply's own length: what a chat had room for before the models thought */
const REPLY = 2048;
const REFUSED_FIELDS = ['temperature', 'top_p', 'top_k'];

/* no `thinking` field, and what `disabled` does there */
const ALWAYS_THINKS = [
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-fable-5',
    'claude-mythos-5-2',
    'claude-opus-5-6',
    'claude-opus-5-5',
    'claude-sonnet-5-6',
];
const THINKS_UNLESS_DISABLED = ['claude-haiku-5-5', 'claude-opus-5', 'claude-sonnet-5'];
const NO_EFFORT = ['claude-haiku-4-5', 'claude-sonnet-4-5'];
const NOT_THINKING = ['claude-opus-4-8', 'claude-sonnet-4-6', ...NO_EFFORT];

export const DOCUMENTED_MODELS = [
    ...ALWAYS_THINKS,
    ...THINKS_UNLESS_DISABLED,
    ...NOT_THINKING,
    'claude-sonnet-5-5',
];

/** Why it answers 400, in about its own words; null when it takes the request. */
function refusal(body: Body, raw: object): string | null {
    const { model, thinking, output_config: output } = body;
    const type = thinking?.type;
    if (!DOCUMENTED_MODELS.includes(model)) return `model: ${model}`;
    const field = REFUSED_FIELDS.find(f => f in raw);
    if (field !== undefined) return `${field} is not supported for this model.`;
    if (body.messages.at(-1)?.role === 'assistant') return 'Prefilling is not supported.';
    if (output !== undefined && NO_EFFORT.includes(model)) return 'effort is not supported.';
    if (type === undefined || type === 'adaptive') return null;
    if (type === 'between_tools' && model === 'claude-sonnet-5-5') return null;
    if (type === 'disabled' && [...THINKS_UNLESS_DISABLED, ...NOT_THINKING].includes(model))
        return null;
    return `"thinking.type.${type}" is not supported for this model.`;
}

const thinks = ({ model, thinking }: Body): boolean =>
    thinking?.type !== 'between_tools' &&
    thinking?.type !== 'disabled' &&
    !NOT_THINKING.includes(model);

const sse = (events: object[]) =>
    new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''));

/** Its words, one a token, up to what `max_tokens` leaves after thinking; the last is "end". */
function answer(body: Body): Response {
    const thought = thinks(body) ? THINKS : 0;
    const left = Math.min(REPLY, body.max_tokens - thought);
    const words = left === REPLY ? `${'w '.repeat(REPLY - 1)}end` : 'w '.repeat(Math.max(0, left));
    return sse([
        { type: 'message_start', message: { usage: { input_tokens: 2900, output_tokens: 1 } } },
        ...(thought === 0
            ? []
            : [
                  {
                      type: 'content_block_start',
                      content_block: { type: 'thinking', thinking: '' },
                  },
                  {
                      type: 'content_block_delta',
                      delta: { type: 'signature_delta', signature: 's' },
                  },
              ]),
        ...(words === ''
            ? []
            : [{ type: 'content_block_delta', delta: { type: 'text_delta', text: words } }]),
        {
            type: 'message_delta',
            delta: { stop_reason: left === REPLY ? 'end_turn' : 'max_tokens' },
            usage: { output_tokens: thought + left },
        },
    ]);
}

/** The API; `bodies` is every request it was sent. */
export function fakeAnthropic() {
    const bodies: Body[] = [];
    const fetchFn: FetchFn = (_url, init) => {
        guard(typeof init?.body === 'string', 'a question is sent as JSON text');
        const raw = z.record(z.string(), z.unknown()).parse(JSON.parse(init.body));
        const body = Body.parse(raw);
        bodies.push(body);
        const why = refusal(body, raw);
        return Promise.resolve(
            why === null
                ? answer(body)
                : Response.json(
                      { type: 'error', error: { type: 'invalid_request_error', message: why } },
                      { status: 400 },
                  ),
        );
    };
    return { fetchFn, bodies };
}
