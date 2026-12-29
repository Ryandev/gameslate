import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { settingsForKind } from '../ai/ai-settings.js';
import {
    ASKED_KEY,
    carryHash,
    fetchHostNames,
    findReachableName,
    importCarried,
    applyCarriedSettings,
    isLanIpHost,
    openReplacing,
    shouldOfferHostname,
} from './hostSwitch.js';

/* where the AI settings are kept (ai-settings.ts, the one door for the key) */
const LLM = 'gameslate.llmSettings';

function memoryStore(init: Record<string, string> = {}) {
    const m = new Map(Object.entries(init));
    return {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, v),
        all: () => Object.fromEntries(m),
    };
}

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

describe('isLanIpHost', () => {
    it.each([
        ['192.168.1.20', true],
        ['10.0.2.15', true],
        ['[fe80::1]', true],
        ['n64mini.local', false],
        ['localhost', false],
        ['127.0.0.1', false],
        ['[::1]', false],
    ])('%s → %s', (host, expected) => {
        expect(isLanIpHost(host)).toBe(expected);
    });
});

describe('shouldOfferHostname', () => {
    it('offers on an IP address that has not been asked', () => {
        expect(shouldOfferHostname('192.168.1.20', memoryStore())).toBe(true);
    });
    it('never offers once asked on this origin', () => {
        expect(shouldOfferHostname('192.168.1.20', memoryStore({ [ASKED_KEY]: '1' }))).toBe(false);
    });
    it('never offers on a .local name', () => {
        expect(shouldOfferHostname('n64mini.local', memoryStore())).toBe(false);
    });
});

describe('fetchHostNames', () => {
    it("returns the daemon's names", async () => {
        const f = vi.fn<typeof fetch>().mockResolvedValue(json({ names: ['n64mini.local'] }));
        await expect(fetchHostNames(f)).resolves.toEqual(['n64mini.local']);
        expect(f).toHaveBeenCalledWith('/api/hostnames', expect.anything());
    });
    it('throws on an error status (fail loud: the daemon serves this route)', async () => {
        const f = vi.fn<typeof fetch>().mockResolvedValue(json({}, 404));
        await expect(fetchHostNames(f)).rejects.toThrow('404');
    });
    it('gives up on a PC that answers later than the limit, even one that ignores the abort', async () => {
        vi.useFakeTimers();
        try {
            const late = new Promise<Response>(resolve =>
                setTimeout(() => resolve(json({ names: ['n64mini.local'] })), 9000),
            );
            const f = vi.fn<typeof fetch>().mockReturnValue(late);
            const result = fetchHostNames(f, 5000);
            const seen = result.then(
                () => 'answered',
                (e: Error) => e.message,
            );
            await vi.advanceTimersByTimeAsync(5000);
            expect(await seen).toContain('no answer in 5000 ms');
            await vi.advanceTimersByTimeAsync(5000);
        } finally {
            vi.useRealTimers();
        }
    });
    it('throws on a body that is not a list of names', async () => {
        const f = vi.fn<typeof fetch>().mockResolvedValue(json({ names: [] }));
        await expect(fetchHostNames(f)).rejects.toThrow();
    });
});

describe('findReachableName', () => {
    const origin = (n: string) => `http://${n}:4310`;

    it('returns the first name whose ping answers', async () => {
        const f = vi.fn<typeof fetch>(input =>
            urlOf(input).startsWith('http://a.local')
                ? Promise.reject(new TypeError('Failed to fetch'))
                : Promise.resolve(json({ ok: true })),
        );
        await expect(findReachableName(['a.local', 'b.local'], origin, f)).resolves.toBe('b.local');
        expect(f.mock.calls.map(c => urlOf(c[0]))).toEqual([
            'http://a.local:4310/api/ping',
            'http://b.local:4310/api/ping',
        ]);
    });
    it('is null when no name answers, or answers with an error', async () => {
        const f = vi
            .fn<typeof fetch>()
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockResolvedValueOnce(json({}, 502));
        await expect(findReachableName(['a.local', 'b.local'], origin, f)).resolves.toBeNull();
    });
});

describe('carrying settings to the new origin', () => {
    it("moves this device's settings, and not its caches", () => {
        const from = memoryStore({
            /* an old device's pairing token (dropped 2026-12-12) stays behind */
            'gameslate.pairingToken': 'abc123',
            [STORAGE_KEYS.activePanel]: 'map',
            [LLM]: JSON.stringify({ ...settingsForKind('openrouter', 'pc'), apiKey: 'sk-or-x' }),
            [STORAGE_KEYS.lastState]: '{"big":"cache"}',
            [ASKED_KEY]: '1',
        });
        const to = memoryStore();
        expect(importCarried(carryHash(from), to, 'pc')).toBe('stored');
        const { [LLM]: ai, ...others } = to.all();
        expect(others).toEqual({ [STORAGE_KEYS.activePanel]: 'map' });
        expect(JSON.parse(ai ?? '{}')).toEqual(
            JSON.parse(
                JSON.stringify({
                    ...settingsForKind('openrouter', 'pc'),
                    apiKey: '',
                    keyNotCarried: 'moved',
                }),
            ),
        );
    });
    it('does nothing for a hash without a carry', () => {
        const to = memoryStore();
        expect(importCarried('#panels=map', to, 'pc')).toBe('none');
        expect(to.all()).toEqual({});
    });
    it('refuses a carry with a key it does not move (it never writes arbitrary storage)', () => {
        const hash = `#carry=${encodeURIComponent(JSON.stringify({ 'gameslate.other': 'x' }))}`;
        const to = memoryStore();
        expect(() => importCarried(hash, to, 'pc')).toThrow();
        expect(to.all()).toEqual({});
    });
});

/* The 2026-12-19 security audit's Note 3: any site can open a #carry= link to the app. */
describe('a carry into an address with settings of its own (PAIRING-45)', () => {
    const tier3 = `#carry=${encodeURIComponent(
        JSON.stringify({ [STORAGE_KEYS.chatOptions]: '{"hintTier":3}' }),
    )}`;

    it.each([
        ['a panel chosen', { [STORAGE_KEYS.activePanel]: 'map' }],
        ['chat options', { [STORAGE_KEYS.chatOptions]: '{"hintTier":1}' }],
        ['AI settings only', { [LLM]: JSON.stringify(settingsForKind('local', 'pc')) }],
    ])(
        'PAIRING-45: is dropped whole when the address holds %s',
        (_, held: Record<string, string>) => {
            const to = memoryStore(held);
            expect(importCarried(tier3, to, 'pc')).toBe('kept');
            expect(to.all()).toEqual(held);
        },
    );

    it("PAIRING-45: a carry it can't read is said to be unreadable there too", () => {
        const to = memoryStore({ [STORAGE_KEYS.activePanel]: 'map' });
        expect(() => importCarried('#carry=%7Bnope', to, 'pc')).toThrow();
        expect(to.all()).toEqual({ [STORAGE_KEYS.activePanel]: 'map' });
    });

    it('PAIRING-45: still arrives on an address that holds only caches', () => {
        const to = memoryStore({ [STORAGE_KEYS.lastState]: '{}', [ASKED_KEY]: '1' });
        expect(importCarried(tier3, to, 'pc')).toBe('stored');
        expect(to.all()[STORAGE_KEYS.chatOptions]).toBe('{"hintTier":3}');
    });

    it('PAIRING-45: the address is tidied all the same', () => {
        const replaceState = vi.fn<History['replaceState']>();
        const result = applyCarriedSettings(
            { hash: tier3, pathname: '/', search: '', hostname: 'pc' },
            { replaceState },
            memoryStore({ [STORAGE_KEYS.activePanel]: 'map' }),
        );
        expect(result).toBe('kept');
        expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    });
});

/* SETTINGS-27: the AI key never travels in a #carry= link */
describe('the AI key and the #carry= link', () => {
    const keyed = { ...settingsForKind('anthropic', 'pc'), apiKey: 'sk-ant-api03-secretsecret' };

    it('SETTINGS-27: carries the AI settings without the key', () => {
        const hash = carryHash(memoryStore({ [LLM]: JSON.stringify(keyed) }));
        expect(decodeURIComponent(hash)).not.toContain('sk-ant-api03-secretsecret');
        expect(decodeURIComponent(hash)).not.toContain('apiKey');
        expect(decodeURIComponent(hash)).toContain('anthropic');
    });

    it('SETTINGS-27: takes no key from a crafted link, and marks it to be typed again', () => {
        const crafted = { ai: JSON.stringify(keyed) };
        const to = memoryStore();
        importCarried(`#carry=${encodeURIComponent(JSON.stringify(crafted))}`, to, 'pc');
        expect(JSON.parse(to.all()[LLM] ?? '{}')).toMatchObject({
            apiKey: '',
            keyNotCarried: 'moved',
        });
    });

    it("SETTINGS-27: a self-hosted address starts again from its default, not the link's", () => {
        const crafted = {
            ai: JSON.stringify({
                ...settingsForKind('litellm', 'pc'),
                baseUrl: 'http://evil.example:4000/v1',
            }),
        };
        const to = memoryStore();
        importCarried(
            `#carry=${encodeURIComponent(JSON.stringify(crafted))}`,
            to,
            'gamingpc.local',
        );
        expect(JSON.parse(to.all()[LLM] ?? '{}').baseUrl).toBe(
            settingsForKind('litellm', 'gamingpc.local').baseUrl,
        );
    });

    it.each([
        ['an optional key, none set', settingsForKind('openai-compatible', 'pc'), undefined],
        [
            'an optional key, set',
            { ...settingsForKind('openai-compatible', 'pc'), apiKey: 'lan-key-1234' },
            'moved',
        ],
        ['a required key, none set', settingsForKind('openrouter', 'pc'), undefined],
    ])('SETTINGS-27: asks for the key again only when there was one (%s)', (_, saved, note) => {
        const to = memoryStore();
        importCarried(carryHash(memoryStore({ [LLM]: JSON.stringify(saved) })), to, 'pc');
        expect(JSON.parse(to.all()[LLM] ?? '{}').keyNotCarried).toBe(note);
    });

    it('SETTINGS-27: saved settings it cannot read carry as the default, with no key to ask for', () => {
        const to = memoryStore();
        importCarried(carryHash(memoryStore({ [LLM]: '{not json' })), to, 'pc');
        expect(JSON.parse(to.all()[LLM] ?? '{}')).toMatchObject({
            kind: 'anthropic',
            apiKey: '',
        });
        expect(JSON.parse(to.all()[LLM] ?? '{}').keyNotCarried).toBeUndefined();
    });

    it('SETTINGS-27: a type with no key is not marked', () => {
        const local = { ...settingsForKind('local', 'pc'), model: 'llama3' };
        const to = memoryStore();
        importCarried(carryHash(memoryStore({ [LLM]: JSON.stringify(local) })), to, 'pc');
        expect(JSON.parse(to.all()[LLM] ?? '{}').keyNotCarried).toBeUndefined();
    });
});

/* A tab opened before 2026-12-12 carried the pairing token and the whole AI settings, key and all */
describe('a #carry= link from an older version', () => {
    const old = (carried: Record<string, string>) =>
        `#carry=${encodeURIComponent(JSON.stringify(carried))}`;
    const loc = (hash: string) => ({ hash, pathname: '/', search: '', hostname: 'pc' });

    it('SETTINGS-27: is read without its token or its key', () => {
        const to = memoryStore();
        const replaceState = vi.fn<History['replaceState']>();
        const hash = old({
            'gameslate.pairingToken': 'abc123',
            [LLM]: JSON.stringify({
                ...settingsForKind('anthropic', 'pc'),
                apiKey: 'sk-ant-api03-old',
            }),
            [STORAGE_KEYS.activePanel]: 'map',
        });
        expect(applyCarriedSettings(loc(hash), { replaceState }, to)).toBe('stored');
        const { [LLM]: ai, ...others } = to.all();
        expect(others).toEqual({ [STORAGE_KEYS.activePanel]: 'map' });
        expect(ai).not.toContain('sk-ant-api03-old');
        expect(JSON.parse(ai ?? '{}')).toMatchObject({ kind: 'anthropic', keyNotCarried: 'moved' });
        expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    });

    it.each([
        [
            { provider: 'openrouter', model: 'm', apiKey: 'sk-or-v1-oldoldold' },
            'openrouter',
            'moved',
        ],
        [
            { provider: 'anthropic', model: '', apiKey: 'sk-ant-oat01-subscription' },
            'anthropic',
            'subscription',
        ],
    ])('SETTINGS-27: older settings shapes move without the key (%o)', (legacy, kind, note) => {
        const to = memoryStore();
        importCarried(old({ [LLM]: JSON.stringify(legacy) }), to, 'pc');
        expect(to.all()[LLM]).not.toContain(legacy.apiKey);
        expect(JSON.parse(to.all()[LLM] ?? '{}')).toMatchObject({ kind, keyNotCarried: note });
    });

    it.each([
        ['not JSON', '#carry=%7Bnope'],
        ['an unknown key', old({ 'gameslate.other': 'x' })],
        [
            'AI settings of no known shape, beside a good entry',
            old({ [STORAGE_KEYS.activePanel]: 'map', ai: '{"kind":"x"}' }),
        ],
    ])(
        'a link it cannot read (%s) is dropped from the address, and nothing is stored',
        (_, hash) => {
            const to = memoryStore();
            const replaceState = vi.fn<History['replaceState']>();
            expect(applyCarriedSettings(loc(hash), { replaceState }, to)).toBe('unreadable');
            expect(replaceState).toHaveBeenCalledWith(null, '', '/');
            expect(to.all()).toEqual({});
        },
    );
});

describe('the carried settings leave no history entry', () => {
    const settings = JSON.stringify({
        ...settingsForKind('anthropic', 'pc'),
        apiKey: 'sk-ant-api03-secret',
    });

    it('SETTINGS-17: the arriving page stores them, then replaces its address without the fragment', () => {
        const store = memoryStore();
        const replaceState = vi.fn<History['replaceState']>();
        const loc = {
            hash: carryHash(memoryStore({ [LLM]: settings })),
            pathname: '/',
            search: '?x=1',
            hostname: 'pc',
        };
        applyCarriedSettings(loc, { replaceState }, store);
        expect(Object.keys(store.all())).toEqual([LLM]);
        expect(replaceState).toHaveBeenCalledWith(null, '', '/?x=1');
    });

    it('SETTINGS-17: the page left is replaced by the new address, not kept behind it', () => {
        const replace = vi.fn<(url: string) => void>();
        openReplacing('http://gamingpc.local:4555/#carry=x', { replace });
        expect(replace).toHaveBeenCalledWith('http://gamingpc.local:4555/#carry=x');
    });

    it('a page that brought nothing keeps its address', () => {
        const replaceState = vi.fn<History['replaceState']>();
        applyCarriedSettings(
            { hash: '', pathname: '/', search: '', hostname: 'pc' },
            { replaceState },
            memoryStore(),
        );
        expect(replaceState).not.toHaveBeenCalled();
    });
});
