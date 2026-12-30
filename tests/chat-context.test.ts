import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardNotNull } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { promptParts } from '../packages/web/src/testing/chatCase.js';
import { CHAT_CASES } from '../packages/web/src/testing/chatCases.js';
import { builtRequest, describeRequest, main, planRun } from '../tools/chat-context-main.js';

/* The tool that builds a chat question's message (#1153). */

afterEach(() => vi.unstubAllGlobals());

const caseNamed = (name: string) => {
    const found = CHAT_CASES[name];
    guardNotNull(found, name);
    return found;
};

const sentText = async (name: string) =>
    (await builtRequest(caseNamed(name))).messages.map(m => m.content).join('\n');

describe('the message for a made-up state', () => {
    it('CHAT-29: is the app’s own: its instructions, then the question as typed', async () => {
        const { messages } = await builtRequest(caseNamed('what-now'));
        expect(messages.map(m => m.role)).toEqual(['system', 'user']);
        expect(messages[1]?.content).toBe('What now?');
        const names = promptParts(messages[0]?.content ?? '').map(p => p.name);
        expect(names).toEqual(
            expect.arrayContaining(['RULES', 'GAME', 'LIVE_STATE', 'MAP_LANDMARKS']),
        );
    });

    it.each(Object.keys(CHAT_CASES))(
        'CHAT-29: %s holds nothing its level keeps back',
        async name => {
            const text = await sentText(name);
            const question = caseNamed(name).question;
            const kept = caseNamed(name).keepsBack.filter(k => !question.includes(k));
            expect(kept.length).toBeGreaterThan(0);
            expect(kept.filter(k => text.includes(k))).toEqual([]);
        },
    );

    it.each(Object.keys(CHAT_CASES))('CHAT-29: %s holds what a right answer needs', async name => {
        const text = await sentText(name);
        expect(caseNamed(name).needs.filter(n => !text.includes(n))).toEqual([]);
    });

    it('CHAT-29: prints each part with its size, and what it says only when asked', async () => {
        const request = await builtRequest(caseNamed('item-use'));
        const sizes = describeRequest(request, false);
        const total = request.messages.reduce((n, m) => n + m.content.length, 0);
        expect(sizes).toContain(`${total}  in all`);
        expect(sizes).toMatch(/\d+ {2}LIVE_STATE/);
        expect(sizes).not.toContain('Lantern Keep');
        expect(describeRequest(request, true)).toContain('Lantern Keep');
    });
});

describe('sending', () => {
    const send = ['--case', 'item-use', '--send', '--key-env', 'CHAT_TEST_KEY'];

    it('CHAT-29: refuses more questions than --max before any is sent', () => {
        expect(() => planRun([...send, '--model', 'a', '--model', 'b'])).toThrow(/2 questions/);
        expect(planRun([...send, '--model', 'a', '--model', 'b', '--max', '2']).models).toEqual([
            'a',
            'b',
        ]);
    });

    it('CHAT-29: needs --send, a model and a key file together', () => {
        expect(() => planRun(['--case', 'item-use', '--model', 'a'])).toThrow(/go together/);
        expect(() => planRun(['--case', 'item-use', '--send'])).toThrow(/go together/);
        expect(() => planRun(['--case', 'item-use', '--send', '--model', 'a'])).toThrow(/key-env/);
    });

    it('CHAT-29: refuses an unset key variable before anything is sent', async () => {
        const fetched = vi.fn();
        vi.stubGlobal('fetch', fetched);
        await expect(main([...send, '--model', 'a'])).rejects.toThrow(
            'the variable --key-env names is not set',
        );
        expect(fetched).not.toHaveBeenCalled();
    });

    it('CHAT-29: caps the reply, stops at a refusal, and shows it without the key it echoes', async () => {
        const KEY = 'made-up-key-for-this-test';
        vi.stubEnv('CHAT_TEST_KEY', KEY);
        const bodies: string[] = [];
        vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
            bodies.push(init.body);
            return Promise.resolve(new Response(`bad key ${KEY}`, { status: 400 }));
        });
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const why = await main([...send, '--model', 'a', '--model', 'b', '--max', '2']).catch(
            (err: unknown) => String(err),
        );
        log.mockRestore();
        vi.unstubAllEnvs();
        expect(bodies).toHaveLength(1);
        expect(JSON.parse(bodies[0] ?? '')).toMatchObject({ max_tokens: 6000 });
        expect(why).toContain('nothing more is asked');
        expect(why).not.toContain(KEY);
    });

    /* a key typed in the wrong place comes back in no error, whatever its shape */
    it.each([
        ['--key-env', '--case', 'item-use', '--send', '--model', 'a', '--key-env', 'TYPED'],
        ['--case', '--case', 'TYPED'],
        ['an argument of its own', 'TYPED'],
        ['an unknown option', '--TYPED'],
        ['--level', '--case', 'item-use', '--level', 'TYPED'],
        ['--max', '--case', 'item-use', '--max', 'TYPED'],
        ['--folder', '--folder', 'TYPED', '--question', 'q'],
    ])('CHAT-29: %s: what was typed is not said back', async (_name, ...args) => {
        const why = await main(args).catch((err: unknown) => String(err));
        expect(why).toContain('Error');
        expect(why).not.toContain('TYPED');
    });

    it('CHAT-29: a file’s own words are not said back', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-context-'));
        fs.writeFileSync(path.join(dir, 'live-state.json'), 'PLAYERS-WORDS');
        const why = await main(['--folder', dir, '--question', 'q']).catch(String);
        expect(why).toContain('live-state.json is missing or is not JSON');
        expect(why).not.toContain('PLAYERS');
        const { state } = caseNamed('what-now');
        fs.writeFileSync(
            path.join(dir, 'pack.json'),
            JSON.stringify({ catalogue: 'PLAYERS-WORDS' }),
        );
        const full = {
            type: 'state:full',
            sessionId: 's',
            seq: 1,
            stateSchemaVersion: 1,
            timestamp: 1,
            gameId: 'game',
            capabilities: ['location'],
            state,
        };
        fs.writeFileSync(path.join(dir, 'live-state.json'), JSON.stringify([full]));
        const odd = await main(['--folder', dir, '--question', 'q']).catch(String);
        expect(odd).toContain('pack.json is not what the app reads');
        expect(odd).not.toContain('PLAYERS');
        fs.rmSync(dir, { recursive: true });
    });

    it('CHAT-29: anything shaped like a key is taken out of any error', async () => {
        const shaped = `sk-${'aB3'.repeat(8)}`;
        vi.stubGlobal('JSON', {
            ...JSON,
            stringify: () => {
                throw new Error(`odd ${shaped}`);
            },
        });
        const why = await main(['--case', 'item-use']).catch(String);
        vi.unstubAllGlobals();
        expect(why).toContain('odd [key hidden]');
    });

    it('CHAT-29: --help says how it is used', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await main(['--help']);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('usage: node tools/chat-context'));
        log.mockRestore();
    });

    it('CHAT-29: sends nothing without --send', async () => {
        const fetched = vi.fn();
        vi.stubGlobal('fetch', fetched);
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        await main(['--case', 'item-use']);
        log.mockRestore();
        expect(fetched).not.toHaveBeenCalled();
    });
});

describe('a saved state in a folder', () => {
    const SECRET = 'words of the player’s own note';

    function savedFolder(): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-context-'));
        const { pack, manifest, state } = caseNamed('what-now');
        const envelope = { sessionId: 's', seq: 1, stateSchemaVersion: 1 };
        const note = {
            id: 'n1',
            locationId: 'keep',
            layerId: 'f1',
            u: 1,
            v: 1,
            world: [1, 0, 1],
            label: 'Mine',
            note: SECRET,
            createdAt: 1,
        };
        const live = [
            {
                ...envelope,
                type: 'hello',
                protocolVersion: 1,
                hostname: 'pc',
                activeGameId: 'game',
                connectedClients: 1,
                customPins: { game: [note] },
            },
            {
                ...envelope,
                type: 'state:full',
                timestamp: 1,
                gameId: 'game',
                capabilities: ['location'],
                state,
            },
        ];
        fs.writeFileSync(path.join(dir, 'live-state.json'), JSON.stringify(live));
        fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(pack));
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
        return dir;
    }

    it('CHAT-29: leaves the player’s notes out unless asked', async () => {
        const dir = savedFolder();
        const textFor = async (...more: string[]) => {
            const [c] = planRun(['--folder', dir, '--question', 'What now?', ...more]).cases;
            guardNotNull(c, 'no case');
            return describeRequest(await builtRequest(c), true);
        };
        expect(await textFor('--notes')).toContain(SECRET);
        expect(await textFor()).not.toContain(SECRET);
        fs.rmSync(dir, { recursive: true });
    });
});
