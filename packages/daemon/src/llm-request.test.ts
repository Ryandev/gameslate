import { describe, expect, it } from 'vitest';
import { cleanHistory, parseChatRequest, relayUpstreamSse } from './llm-request.js';

const u = (content: string) => ({ role: 'user' as const, content });
const a = (content: string) => ({ role: 'assistant' as const, content });

describe('cleanHistory', () => {
    it('keeps a clean alternating history', () => {
        expect(cleanHistory([u('q1'), a('r1'), u('q2'), a('r2')])).toEqual([
            u('q1'),
            a('r1'),
            u('q2'),
            a('r2'),
        ]);
    });
    it.each(['', '…', '(Empty response)', 'Error: boom'])(
        'a dead reply %j drops its question',
        dead => {
            expect(cleanHistory([u('q1'), a('r1'), u('q2'), a(dead)])).toEqual([u('q1'), a('r1')]);
        },
    );
    it('a trailing question without a reply is dropped (the new message follows)', () => {
        expect(cleanHistory([u('q1'), a('r1'), u('q2')])).toEqual([u('q1'), a('r1')]);
    });
    it('consecutive turns of one role keep the last; a leading reply is dropped', () => {
        expect(cleanHistory([a('orphan'), u('q1'), u('q1 again'), a('r1')])).toEqual([
            u('q1 again'),
            a('r1'),
        ]);
    });
    it('keeps the last 8 turns, starting on a user turn', () => {
        const long = Array.from({ length: 6 }, (_, i) => [u(`q${i}`), a(`r${i}`)]).flat();
        const out = cleanHistory(long);
        expect(out).toHaveLength(8);
        expect(out[0]).toEqual(u('q2'));
    });
    it('trims text', () => {
        expect(cleanHistory([u(' q '), a(' r ')])).toEqual([u('q'), a('r')]);
    });
});

describe('parseChatRequest', () => {
    it('reads a request', () => {
        expect(
            parseChatRequest(
                JSON.stringify({
                    systemPrompt: ' s ',
                    userMessage: ' m ',
                    history: [u('q'), a('r'), 7],
                    fast: 1,
                }),
            ),
        ).toEqual({
            kind: 'ok',
            systemPrompt: 's',
            userMessage: 'm',
            history: [u('q'), a('r')],
            fast: true,
        });
    });
    it.each([
        ['not JSON', '{', 'Invalid JSON.'],
        ['not an object', '[1]', 'Invalid JSON.'],
        ['no message', JSON.stringify({ systemPrompt: 's' }), 'Missing prompt.'],
        [
            'object message',
            JSON.stringify({ systemPrompt: 's', userMessage: { a: 1 } }),
            'Missing prompt.',
        ],
    ])('%s → %s', (_name, body, message) => {
        expect(parseChatRequest(body)).toEqual({ kind: 'error', message });
    });
});

const stream = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
        start(c) {
            for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
            c.close();
        },
    });

describe('relayUpstreamSse', () => {
    it('relays text deltas across chunk boundaries and counts characters', async () => {
        const out: string[] = [];
        const outcome = await relayUpstreamSse(
            stream([
                'data: {"type":"content_block_delta","delta":{"te',
                'xt":"Hi"}}\n\ndata: {"type":"ping"}\n',
                'data: {"type":"content_block_delta","delta":{"text":" there"}}',
            ]),
            e => out.push(e),
        );
        expect(out).toEqual(['data: {"text":"Hi"}\n\n', 'data: {"text":" there"}\n\n']);
        expect(outcome).toEqual({ chars: 8, streamError: null });
    });
    it('reports a stream error without relaying it', async () => {
        const out: string[] = [];
        const outcome = await relayUpstreamSse(
            stream(['data: {"type":"error","error":{"message":"overloaded"}}\n']),
            e => out.push(e),
        );
        expect(out).toEqual([]);
        expect(outcome).toEqual({ chars: 0, streamError: 'overloaded' });
    });
});
