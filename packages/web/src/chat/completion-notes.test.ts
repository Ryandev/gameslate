import type { CustomMapPin, GameManifest } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind } from '../ai/ai-settings.js';
import type { ChatTurn } from '../ai/llm.js';
import { emptyUsage } from '../ai/llm-usage.js';
import * as prompts from '../prompt/system-prompt.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { oneLayerMap, state } from '../testing/fixtures.js';
import { runCompletion, type CompletionRequest } from './completion.js';

/* What a question leaves behind: notes that hold a key (CHAT-30), and what is over the limits
 * (CHAT-24), read from the request the AI receives. */

const NOW = new Date(2026, 11, 30, 10);
/* put together, so no scan takes it for a real one */
const KEY = `AIza${'aB3'.repeat(12).slice(0, 35)}`;
/* this device's own: no shape of a key, so only the settings tell */
const OWN_KEY = 'plain-words-9';
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { temple: { name: 'Temple', map: oneLayerMap([]) }, well: { name: 'Well' } },
    items: {},
};
const note = (id: string, over: Partial<CustomMapPin> = {}): CustomMapPin => ({
    id,
    locationId: 'temple',
    label: `Label ${id}`,
    note: `Text ${id}`,
    world: [0, 0, 0],
    layerId: 'f1',
    u: 0,
    v: 0,
    createdAt: 0,
    ...over,
});

afterEach(() => vi.unstubAllGlobals());

async function ask(
    notes: CustomMapPin[],
    over: Partial<CompletionRequest> = {},
    game: GameManifest = manifest,
) {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
        bodies.push(init.body);
        const text = JSON.stringify({ choices: [{ delta: { content: 'Go left.' } }] });
        return Promise.resolve(new Response(`data: ${text}\n\n`, { status: 200 }));
    });
    const reply = await runCompletion(
        {
            pack: undefined,
            packViews: null,
            manifest: game,
            hintGraph: null,
            gameState: state({ locationId: 'temple' }),
            events: [],
            diffRanks: undefined,
            objectives: new Map(),
            manualDoneForGame: new Set(),
            customPinsForGame: notes,
            chatOptions: { hintTier: 2, drawMapTrails: true },
            llmSettings: {
                ...settingsForKind('openrouter', 'pc.local'),
                apiKey: OWN_KEY,
                model: 'x/y',
                tokensPerMonth: 1_000_000,
            },
            aiUsage: emptyUsage(NOW),
            onReplyUsage: vi.fn(),
            now: () => NOW,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        },
        { prompt: 'Where now?', asked: 'typed', tier: 2, priorTurns: [], ...over },
    );
    return { reply, sent: bodies.join('\n'), questions: bodies.length };
}

describe('CHAT-30: a note that looks like it holds a key', () => {
    it('CHAT-30: is left out whole, here and elsewhere, and Chat says how many', async () => {
        const { reply, sent } = await ask([
            note('kept'),
            note('text', { note: `my ai key ${KEY}` }),
            note('label', { label: KEY, locationId: 'well' }),
        ]);
        expect(sent).toContain('Text kept');
        for (const gone of [KEY, 'Label text', 'Text label']) expect(sent).not.toContain(gone);
        expect(reply.metaNote).toContain('2 notes were not sent: they look like they hold a key');
    });

    it('CHAT-30: one such note is counted in the singular, and none says nothing', async () => {
        const one = await ask([note('a', { note: KEY })]);
        expect(one.reply.metaNote).toBe('1 note was not sent: it looks like it holds a key');
        expect((await ask([note('a')])).reply.metaNote).toBeUndefined();
    });

    it('CHAT-30: Ask AI on it sends nothing; what the player types goes as written', async () => {
        const prompt = `Tell me about my note "${KEY}"`;
        const asked = await ask([], { prompt, asked: 'suggested' });
        expect(asked.questions).toBe(0);
        expect(asked.reply.cleanText).toContain('looks like it holds a key');
        expect((await ask([], { prompt })).sent).toContain(KEY);
    });

    it('CHAT-30: an earlier Ask on one stays behind with its reply', async () => {
        const priorTurns: ChatTurn[] = [
            { role: 'user', content: 'first', asked: 'typed' },
            { role: 'assistant', content: 'one' },
            { role: 'user', content: `note ${KEY}`, asked: 'suggested' },
            { role: 'assistant', content: `it says ${KEY}` },
        ];
        const { sent } = await ask([], { priorTurns });
        expect(sent).toContain('first');
        expect(sent).not.toContain(KEY);
    });

    it('CHAT-30: an earlier reply that quotes a key stays behind, whoever asked for it', async () => {
        const priorTurns: ChatTurn[] = [
            { role: 'user', content: 'what does my note say?', asked: 'typed' },
            { role: 'assistant', content: `it says ${KEY}` },
            { role: 'user', content: 'and the door?', asked: 'typed' },
            { role: 'assistant', content: 'It opens.' },
        ];
        const { sent } = await ask([], { priorTurns });
        expect(sent).not.toContain(KEY);
        for (const kept of ['and the door?', 'It opens.']) expect(sent).toContain(kept);
    });

    it('CHAT-30: the key saved on this device is one, whatever its shape', async () => {
        const { reply, sent } = await ask([note('a', { note: `it is ${OWN_KEY}` })]);
        expect(sent).not.toContain(OWN_KEY);
        expect(reply.metaNote).toContain('1 note was not sent');
    });
});

describe('CHAT-24: what a question may carry', () => {
    it('CHAT-24: instructions over 30,000 characters are not sent, and Chat says why', async () => {
        const said = vi.spyOn(prompts, 'buildSpoilerSafeSystemPrompt');
        said.mockReturnValueOnce('x'.repeat(30_001)).mockReturnValueOnce('x'.repeat(30_000));
        const over = await ask([]);
        expect(over.questions).toBe(0);
        expect(over.reply.cleanText).toContain('Not sent: there is more to tell your AI');
        expect((await ask([])).questions).toBe(1);
        said.mockRestore();
    });

    it('CHAT-24: the earlier messages hold 12,000 characters, the oldest left out first', async () => {
        const priorTurns: ChatTurn[] = ['a', 'b', 'c'].flatMap(c => [
            { role: 'user' as const, content: `${c}-question`, asked: 'typed' as const },
            { role: 'assistant' as const, content: `${c}-reply ${c.repeat(5_000)}` },
        ]);
        const { sent } = await ask([], { priorTurns });
        expect(sent).toContain('b-question');
        expect(sent).toContain('c-reply');
        expect(sent).not.toContain('a-reply');
        expect(sent).not.toContain('a-question');
    });

    it('CHAT-24: a title or place name over 200 characters is not sent', async () => {
        const long = 'L'.repeat(201);
        const { sent } = await ask(
            [],
            {},
            {
                ...manifest,
                title: long,
                locations: { temple: { name: long, map: oneLayerMap([]) } },
            },
        );
        expect(sent).not.toContain(long);
    });
});
