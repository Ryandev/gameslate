import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { settingsForKind } from '../ai/ai-settings.js';
import {
    STAYED_KEY,
    carryHash,
    LOOK_LIMIT_MS,
    lookForName,
    importCarried,
    applyCarriedSettings,
    isLanIpHost,
    shouldOfferHostname,
} from './hostSwitch.js';

/* where the AI settings are kept (ai-settings.ts, the one door for the key) */
const LLM = 'mabel.llmSettings';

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
        expect(shouldOfferHostname('192.168.1.20', memoryStore({ [STAYED_KEY]: '1' }))).toBe(false);
    });
    it('PAIRING-100: still offers where an older page’s Check or × was pressed', () => {
        const old = memoryStore({ 'mabel.hostnameAsked': '1' });
        expect(shouldOfferHostname('192.168.1.20', old)).toBe(true);
    });
    it('never offers on a .local name', () => {
        expect(shouldOfferHostname('n64mini.local', memoryStore())).toBe(false);
    });
});

describe('lookForName', () => {
    const origin = (n: string) => `https://${n}:4310`;
    /** A PC whose https name isn't its host name's (avahi's, when another PC has that one); `ping`
     * answers at whatever is tried. */
    const pc = (ping: () => Promise<Response>, httpsName: string | null = 'pc-2.local') =>
        vi.fn<typeof fetch>(input =>
            urlOf(input) === '/api/hostnames'
                ? Promise.resolve(json({ names: ['pc.local', 'mabel-pc.local'], httpsName }))
                : ping(),
        );
    const answers = () => Promise.resolve(json({ ok: true }));
    const refused = () => Promise.reject(new TypeError('Failed to fetch'));
    const never = () => new Promise<Response>(() => {});
    const look = (f: typeof fetch) => lookForName(origin, f, new AbortController());
    const asked = (f: ReturnType<typeof pc>) => f.mock.calls.map(c => urlOf(c[0]));

    it('PAIRING-100: tries the PC’s one https name, and never another PC’s that has its host name', async () => {
        const f = pc(answers);
        await expect(look(f)).resolves.toBe('pc-2.local');
        expect(asked(f)).toEqual(['/api/hostnames', 'https://pc-2.local:4310/api/ping']);
    });

    it('PAIRING-101: the try carries no cookie, no header and no body', async () => {
        const f = pc(answers);
        await look(f);
        const init = f.mock.calls[1]?.[1];
        expect(init?.credentials).toBe('omit');
        expect(init?.body).toBeUndefined();
        expect(init?.headers).toBeUndefined();
    });

    it.each<[string, () => Response]>([
        ['has no https name yet', () => json({ names: ['pc.local'], httpsName: null })],
        ['sends none', () => json({ names: ['pc.local'] })],
        ['has no such route', () => json({}, 404)],
    ])('PAIRING-100: tries nothing when the PC %s', async (_why, answer) => {
        const f = vi.fn<typeof fetch>(() => Promise.resolve(answer()));
        await expect(look(f)).resolves.toBeNull();
        expect(f).toHaveBeenCalledOnce();
    });

    it.each<[string, typeof fetch]>([
        ['the name can’t be opened', pc(refused)],
        ['the name answers with an error', pc(() => Promise.resolve(json({}, 502)))],
        ['the PC is gone', refused],
    ])('PAIRING-100: is null when %s', async (_why, f) => {
        await expect(look(f)).resolves.toBeNull();
    });

    it.each<[string, typeof fetch]>([
        ['the PC', never],
        ['the name', pc(never)],
    ])(
        'PAIRING-100: gives up at the limit, waiting for %s, even on a request that ignores the abort',
        async (_what, f) => {
            vi.useFakeTimers();
            try {
                let found: string | null | undefined;
                const stop = new AbortController();
                void lookForName(origin, f, stop).then(name => (found = name));
                await vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS - 1);
                expect(found).toBeUndefined();
                expect(stop.signal.aborted).toBe(false);
                await vi.advanceTimersByTimeAsync(1);
                expect(found).toBeNull();
                expect(stop.signal.aborted).toBe(true);
            } finally {
                vi.useRealTimers();
            }
        },
    );
});

describe('carrying settings to the new origin', () => {
    it("moves this device's settings, and not its caches", () => {
        const from = memoryStore({
            /* an old device's pairing token (dropped 2026-12-12) stays behind */
            'mabel.pairingToken': 'abc123',
            [STORAGE_KEYS.activePanel]: 'map',
            [LLM]: JSON.stringify({ ...settingsForKind('openrouter', 'pc'), apiKey: 'sk-or-x' }),
            [STORAGE_KEYS.lastState]: '{"big":"cache"}',
            [STAYED_KEY]: '1',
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
        const hash = `#carry=${encodeURIComponent(JSON.stringify({ 'mabel.other': 'x' }))}`;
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
        const to = memoryStore({ [STORAGE_KEYS.lastState]: '{}', [STAYED_KEY]: '1' });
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
            'mabel.pairingToken': 'abc123',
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
        ['an unknown key', old({ 'mabel.other': 'x' })],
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
