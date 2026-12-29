import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    AiBusyError,
    busyTitle,
    busyWords,
    FIRST_WORDS_CAP_MS,
    FIRST_WORDS_MS,
    FREE_REQUEST_MS,
    OWN_SERVER_FIRST_WORDS_MS,
} from './ai-busy.js';
import { settingsForKind, type AiKind } from './ai-settings.js';
import { listModels, streamLlmReply, type FetchFn } from './llm-stream.js';
import { emptyUsage } from './llm-usage.js';

/* a model that can't answer now, and how long a chat waits for one (SETTINGS-839, 840) */

const HOST = 'gamingpc.local';
const KEY = 'a-made-up-key';
const settingsOf = (kind: AiKind) => ({
    ...settingsForKind(kind, HOST),
    apiKey: KEY,
    model: 'm',
    tokensPerDay: 1_000_000,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** asks one question; `failed` holds what it ended with, null while it is still waiting */
function ask(kind: AiKind, fetchFn: FetchFn, signal?: AbortSignal) {
    const out: { text: string; failed: unknown } = { text: '', failed: null };
    void streamLlmReply({
        settings: settingsOf(kind),
        systemPrompt: 's',
        history: [],
        userMessage: 'u',
        spend: { usage: emptyUsage(new Date()), now: new Date() },
        onChunk: d => (out.text += d),
        fetchFn,
        ...(signal === undefined ? {} : { signal }),
    }).catch((err: unknown) => (out.failed = err));
    return out;
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** a reply whose stream the test writes to */
function openStream() {
    let ctl: ReadableStreamDefaultController<Uint8Array> | null = null;
    const body = new ReadableStream<Uint8Array>({ start: c => void (ctl = c) });
    return {
        fetchFn: vi.fn<FetchFn>(() => Promise.resolve(new Response(body))),
        say: (line: string) => ctl?.enqueue(new TextEncoder().encode(`${line}\n`)),
    };
}
const EVENT = 'data: {"choices":[{"delta":{}}]}';
const TEXT = 'data: {"choices":[{"delta":{"content":"Hi"}}]}';

describe('the wait for the first words (SETTINGS-839)', () => {
    it.each<[AiKind, number]>([
        ['gemini', FIRST_WORDS_MS],
        ['litellm', OWN_SERVER_FIRST_WORDS_MS],
    ])(
        'SETTINGS-839: %s is given up on after its time in silence, and not before',
        async (kind, ms) => {
            const fetchFn = vi.fn<FetchFn>(() => new Promise<Response>(() => undefined));
            const out = ask(kind, fetchFn);
            await pass(ms - 1);
            expect(out.failed).toBeNull();
            await pass(1);
            expect(out.failed).toBeInstanceOf(AiBusyError);
            /* the request itself is stopped, not left running */
            expect(fetchFn.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
        },
    );

    it('SETTINGS-839: an answer that opens and then says nothing is given up on too', async () => {
        const { fetchFn } = openStream();
        const out = ask('gemini', fetchFn);
        await pass(FIRST_WORDS_MS);
        expect(out.failed).toBeInstanceOf(AiBusyError);
    });

    it.each([
        ['a thinking event', EVENT],
        ['a keep-alive comment', ': keep-alive'],
        ["Anthropic's ping", 'data: {"type":"ping"}'],
    ])('SETTINGS-839: %s starts the wait again', async (_what, line) => {
        const { fetchFn, say } = openStream();
        const out = ask('gemini', fetchFn);
        await pass(FIRST_WORDS_MS - 1000);
        say(line);
        await pass(FIRST_WORDS_MS - 1000);
        expect(out.failed).toBeNull();
        await pass(1000);
        expect(out.failed).toBeInstanceOf(AiBusyError);
        expect(String(out.failed)).toContain('Google was still at work');
    });

    it('SETTINGS-839: a slow answer that comes after 100 seconds of silence is kept', async () => {
        const { fetchFn, say } = openStream();
        const out = ask('gemini', fetchFn);
        await pass(100_000);
        say(TEXT);
        await pass(0);
        expect(out).toEqual({ text: 'Hi', failed: null });
    });

    it.each<[AiKind, string]>([
        ['gemini', ': keep-alive'],
        ['anthropic', 'data: {"type":"ping"}'],
    ])(
        'SETTINGS-839: %s sending only "%s" is waited on for ten minutes in all, and no longer',
        async (kind, line) => {
            const { fetchFn, say } = openStream();
            const out = ask(kind, fetchFn);
            for (let waited = 0; waited < FIRST_WORDS_CAP_MS - 60_000; waited += 60_000) {
                say(line);
                await pass(60_000);
            }
            say(line);
            await pass(59_999);
            expect(out.failed).toBeNull();
            await pass(1);
            expect(out.failed).toBeInstanceOf(AiBusyError);
            /* signs of life came, so "sent nothing back" would be untrue */
            expect(String(out.failed)).toContain(
                'was still at work, but no words of an answer came',
            );
            expect(String(out.failed)).not.toContain('nothing back');
            expect(FIRST_WORDS_CAP_MS).toBe(600_000);
        },
    );

    it('SETTINGS-839: silence says the model did not answer in time, never that requests are turned away', async () => {
        const out = ask('gemini', () => new Promise(() => undefined));
        await pass(FIRST_WORDS_MS);
        expect(String(out.failed)).toContain("m didn't answer in time");
        expect(String(out.failed)).toContain('Google sent nothing back');
        expect(String(out.failed)).not.toMatch(/turning requests away|is busy/);
    });

    it('SETTINGS-839: once the words have started a pause ends nothing', async () => {
        const { fetchFn, say } = openStream();
        const out = ask('gemini', fetchFn);
        await pass(10);
        say(TEXT);
        await pass(FIRST_WORDS_MS * 3);
        expect(out).toEqual({ text: 'Hi', failed: null });
    });

    it("SETTINGS-839: the player's own stop still stops it, and isn't called busy", async () => {
        const ctl = new AbortController();
        const fetchFn = vi.fn<FetchFn>(
            (_url, init) =>
                new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(new Error('stopped')));
                }),
        );
        const out = ask('gemini', fetchFn, ctl.signal);
        await pass(10);
        ctl.abort();
        await pass(10);
        expect(out.failed).not.toBeNull();
        expect(out.failed).not.toBeInstanceOf(AiBusyError);
    });

    it('SETTINGS-839: the free model list gives up sooner, saying who did not answer', async () => {
        const list = listModels(settingsOf('gemini'), () => new Promise(() => undefined));
        await pass(FREE_REQUEST_MS);
        expect(await list).toEqual({ kind: 'unlisted', reason: "Google didn't answer." });
    });
});

describe('what counts as busy (SETTINGS-840)', () => {
    const answered = (status: number) =>
        vi.fn<FetchFn>(() =>
            Promise.resolve(new Response('{"error":{"message":"Their words."}}', { status })),
        );

    it.each([503, 504, 529])('SETTINGS-840: %d is busy', async status => {
        const out = ask('gemini', answered(status));
        await pass(0);
        expect(out.failed).toBeInstanceOf(AiBusyError);
    });

    it.each([400, 401, 429, 500])("SETTINGS-840: %d keeps the provider's words", async status => {
        const out = ask('gemini', answered(status));
        await pass(0);
        expect(out.failed).not.toBeInstanceOf(AiBusyError);
        expect(String(out.failed)).toContain('Their words.');
    });

    it.each<[AiKind, string]>([
        [
            'anthropic',
            '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
        ],
        ['openrouter', '{"error":{"code":503,"message":"x"}}'],
        ['openai', '{"error":{"code":"server_is_overloaded","message":"x"}}'],
        ['openai', '{"error":{"type":"service_unavailable_error","message":"x"}}'],
    ])('SETTINGS-840: %s sending %s inside the stream is busy', async (kind, error) => {
        const { fetchFn, say } = openStream();
        const out = ask(kind, fetchFn);
        await pass(0);
        say(`data: ${error}`);
        await pass(0);
        expect(out.failed).toBeInstanceOf(AiBusyError);
    });

    it("SETTINGS-840: the words name the model and the provider, never the key; a server that needs none isn't told its key is fine", () => {
        const gemini = { kind: 'gemini', model: 'gemini-3.8-flash', why: 'turned-away' } as const;
        expect(busyTitle(gemini)).toBe('Gemini 3.8 Flash is busy');
        expect(busyWords(gemini)).toBe(
            'Google is turning requests away for now. Your key is fine.',
        );
        expect(busyWords({ kind: 'local', model: 'm', why: 'turned-away' })).toBe(
            'Your AI server is turning requests away for now.',
        );
        const silent = { ...gemini, why: 'silent' } as const;
        expect(busyTitle(silent)).toBe("Gemini 3.8 Flash didn't answer in time");
        expect(busyWords(silent)).toBe(
            'Google sent nothing back. It may still charge for the question.',
        );
        const wordless = { ...gemini, why: 'wordless' } as const;
        expect(busyTitle(wordless)).toBe("Gemini 3.8 Flash didn't answer in time");
        expect(busyWords(wordless)).toBe(
            'Google was still at work, but no words of an answer came. It may still charge for the question.',
        );
        expect(busyWords({ kind: 'local', model: 'm', why: 'silent' })).toBe(
            'Your AI server sent nothing back.',
        );
    });
});
