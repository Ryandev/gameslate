// @vitest-environment jsdom
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
    CARRIED_AI_KINDS,
    CARRIED_STORAGE_KEYS,
    CARRY_SENT_KEY,
    landingPage,
} from '../packages/daemon/src/tls/landing-page.js';
import {
    AI_KINDS,
    loadLlmSettings,
    saveLlmSettings,
    settingsForKind,
} from '../packages/web/src/ai/ai-settings.js';
import { applyCarriedSettings, CARRIED_KEYS } from '../packages/web/src/banners/hostSwitch.js';

/*
 * The landing page's carry (PAIRING-06, 24), from the http address's storage into the web app
 * on https, end to end: the daemon's page script runs as a device would (its own globals: the
 * device's storage, a location that records where it went), and what it sent goes through the
 * web app's own reader. The page keeps copies of the web app's storage names, since the daemon
 * can't import the web app: these tests fail when the copies drift.
 */

const HOST = 'chimeraos.local:4310';
const ADDRESS_HOST = '192.168.1.250:4310';
const SECURE = `https://${HOST}/`;
const KEY = 'sk-ant-api03-fakekey';
const UA = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    android:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
} as const;

interface MemoryStore extends Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
    all(): Record<string, string>;
}

function memoryStore(seed: Record<string, string> = {}): MemoryStore {
    const items = new Map(Object.entries(seed));
    return {
        getItem: k => items.get(k) ?? null,
        setItem: (k, v) => void items.set(k, v),
        removeItem: k => void items.delete(k),
        all: () => Object.fromEntries(items),
    };
}

/** The probe images the page made, to load or fail. */
let probes: FakeImage[] = [];
class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = '';
    constructor() {
        probes.push(this);
    }
}

/** A script element of a current browser: it has `noModule` (the feature test asks for it) */
class FakeScript {
    noModule = false;
}
Object.defineProperty(FakeScript.prototype, 'noModule', { value: false });

/** Opens the landing page on a device whose storage for this http address is `store`
 * ('refused': the browser keeps nothing), and returns where it went. */
function openLanding(
    store: MemoryStore | 'refused',
    userAgent: string,
    byAddress = false,
): { navigated: string[] } {
    probes = [];
    const html = landingPage(
        byAddress
            ? {
                  authorityName: 'GameSlate on chimeraos 2026-12-18',
                  host: ADDRESS_HOST,
                  hostname: '192.168.1.250',
                  namedHost: HOST,
              }
            : {
                  authorityName: 'GameSlate on chimeraos 2026-12-18',
                  host: HOST,
                  hostname: 'chimeraos.local',
                  namedHost: null,
              },
    );
    const page = new DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = page.body.innerHTML;
    for (const attr of Array.from(page.body.attributes))
        document.body.setAttribute(attr.name, attr.value);
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
    if (script === undefined) throw new Error('the page has no script');
    const navigated: string[] = [];
    const device: Record<string, unknown> = {
        document,
        navigator: { userAgent, maxTouchPoints: 5 },
        Image: FakeImage,
        /* a current browser: what the page's feature test (BROWSER-07) asks for, so it carries on */
        HTMLScriptElement: FakeScript,
        fetch: () => undefined,
        WebSocket: class {},
        ResizeObserver: class {},
        /* the next try never comes: each test loads or fails the probes it names */
        setTimeout: () => 0,
        location: { replace: (url: string) => void navigated.push(url) },
    };
    if (store === 'refused') {
        Object.defineProperty(device, 'localStorage', {
            get() {
                throw new Error('SecurityError: the operation is insecure');
            },
        });
    } else device.localStorage = store;
    vm.runInNewContext(script, device);
    return { navigated };
}

/** What the https app on the name stores from where the page went. */
function arriveOnHttps(url: string): MemoryStore {
    const { hash, pathname, search, hostname } = new URL(url);
    const https = memoryStore();
    const result = applyCarriedSettings(
        { hash, pathname, search, hostname },
        { replaceState: () => undefined },
        https,
    );
    expect(result).toBe('stored');
    return https;
}

/** The carry the page sent, as the web app's link holds it. */
function carriedIn(url: string): Record<string, string> {
    const raw = new URLSearchParams(new URL(url).hash.slice(1)).get('carry');
    if (raw === null) throw new Error(`no carry in ${url}`);
    return z.record(z.string(), z.string()).parse(JSON.parse(raw));
}

/** This http address's storage on a device that used the app here, with an AI key. */
function usedHere(): MemoryStore {
    const store = memoryStore({
        'gameslate.lastState': '{"big":"cache"}',
        'gameslate.pairingToken': 'abc123',
    });
    for (const key of CARRIED_KEYS) store.setItem(key, `saved ${key}`);
    saveLlmSettings(
        {
            ...settingsForKind('openrouter', 'chimeraos.local'),
            apiKey: KEY,
            model: 'some/model',
            baseUrl: 'http://192.168.1.66:9999/v1',
            tokensPerDay: 5000,
        },
        store,
    );
    return store;
}

const hasKey = (store: MemoryStore) => JSON.stringify(store.all()).includes(KEY);
const LLM = 'gameslate.llmSettings';
const sent = (store: MemoryStore) => store.getItem(CARRY_SENT_KEY) !== null;
const continueLink = () =>
    document.querySelector<HTMLAnchorElement>('[data-for="android computer"] a[data-go]');

afterEach(() => {
    document.body.innerHTML = '';
});

describe("the landing page carries this address's settings to the https app", () => {
    it('PAIRING-06: carries the same settings, and reads the same AI types, as the web app', () => {
        expect([...CARRIED_STORAGE_KEYS]).toEqual([...CARRIED_KEYS]);
        expect([...CARRIED_AI_KINDS]).toEqual([...AI_KINDS]);
    });

    it('PAIRING-24: on opening, the AI key leaves this address at once; the type and model wait for the carry', () => {
        const http = usedHere();
        const { navigated } = openLanding(http, UA.android);
        expect(navigated).toEqual([]);
        expect(hasKey(http)).toBe(false);
        expect(JSON.parse(http.getItem(LLM) ?? 'null')).toEqual({
            model: 'some/model',
            kind: 'openrouter',
            hadKey: true,
        });
    });

    it('PAIRING-06, PAIRING-24: once https loads, the settings arrive there without the key, and the AI settings are gone here', () => {
        const http = usedHere();
        const { navigated } = openLanding(http, UA.iphone);
        probes[0]?.onload?.();
        expect(navigated).toHaveLength(1);
        const [url = ''] = navigated;
        expect(url.startsWith(`${SECURE}#carry=`)).toBe(true);
        expect(decodeURIComponent(url)).not.toContain(KEY);

        const https = arriveOnHttps(url);
        for (const key of CARRIED_KEYS) expect(https.getItem(key)).toBe(`saved ${key}`);
        expect(https.getItem('gameslate.lastState')).toBeNull();
        expect(https.getItem('gameslate.pairingToken')).toBeNull();
        /* the https app says the key needs typing again (SETTINGS-27) */
        expect(loadLlmSettings('chimeraos.local', https)).toMatchObject({
            kind: 'openrouter',
            model: 'some/model',
            apiKey: '',
            keyNotCarried: 'moved',
        });

        expect(http.getItem(LLM)).toBeNull();
        expect(sent(http)).toBe(true);
    });

    it.each([
        ['a key', KEY, true],
        ['a blank key', '   ', false],
        ['no key', '', false],
    ])(
        'PAIRING-06: with %s, carries the AI type and model and whether there was a key, never the key, the address or the limits',
        (_, apiKey, hadKey) => {
            const http = usedHere();
            saveLlmSettings(
                {
                    ...settingsForKind('openrouter', 'chimeraos.local'),
                    apiKey,
                    model: 'some/model',
                    baseUrl: 'http://192.168.1.66:9999/v1',
                    tokensPerDay: 5000,
                },
                http,
            );
            const { navigated } = openLanding(http, UA.iphone);
            probes[0]?.onload?.();
            expect(JSON.parse(carriedIn(navigated[0] ?? '').ai ?? 'null')).toEqual({
                kind: 'openrouter',
                model: 'some/model',
                hadKey,
            });
        },
    );

    it('PAIRING-06: settings saved before 2026-12-12 arrive too, still without the key', () => {
        const http = memoryStore({
            [LLM]: JSON.stringify({ provider: 'openrouter', model: 'old/model', apiKey: KEY }),
        });
        const { navigated } = openLanding(http, UA.iphone);
        probes[0]?.onload?.();
        const [url = ''] = navigated;
        expect(decodeURIComponent(url)).not.toContain(KEY);
        expect(loadLlmSettings('chimeraos.local', arriveOnHttps(url))).toMatchObject({
            kind: 'openrouter',
            model: 'old/model',
            apiKey: '',
            keyNotCarried: 'moved',
        });
        expect(hasKey(http)).toBe(false);
    });

    it('PAIRING-06: a Claude subscription token saved before 2026-12-12 arrives as one, not as a key to type again (SETTINGS-18)', () => {
        const token = 'sk-ant-oat01-faketoken';
        const http = memoryStore({
            [LLM]: JSON.stringify({ provider: 'anthropic', model: '', apiKey: token }),
        });
        const { navigated } = openLanding(http, UA.iphone);
        expect(JSON.stringify(http.all())).not.toContain(token);
        probes[0]?.onload?.();
        const [url = ''] = navigated;
        expect(decodeURIComponent(url)).not.toContain(token);
        expect(loadLlmSettings('chimeraos.local', arriveOnHttps(url))).toMatchObject({
            kind: 'anthropic',
            apiKey: '',
            keyNotCarried: 'subscription',
        });
    });

    it.each([
        ['an empty object', '{}'],
        ['a type this version has no name for', '{"kind":"someday","model":"m","apiKey":"k"}'],
        ['no model', '{"kind":"openrouter","apiKey":"k"}'],
        ['an old provider with no model', '{"provider":"anthropic","apiKey":"k"}'],
        ['a list', '["openrouter"]'],
        ['a number', '42'],
        ['not JSON', '{not json'],
    ])(
        "PAIRING-06: AI settings the web app couldn't read (%s) stay behind; the rest arrive",
        (_, saved) => {
            const http = usedHere();
            http.setItem(LLM, saved);
            const { navigated } = openLanding(http, UA.iphone);
            probes[0]?.onload?.();
            const https = arriveOnHttps(navigated[0] ?? '');
            for (const key of CARRIED_KEYS) expect(https.getItem(key)).toBe(`saved ${key}`);
            expect(https.getItem(LLM)).toBeNull();
            expect(http.getItem(LLM)).toBeNull();
        },
    );

    it('PAIRING-24: Continue before https has loaded here carries the settings and keeps them for the next try, and a later carry keeps what the player set on https', () => {
        const http = usedHere();
        const first = openLanding(http, UA.android);
        continueLink()?.click();
        expect(first.navigated).toHaveLength(1);
        const [url = ''] = first.navigated;
        expect(url.startsWith(`${SECURE}#carry=`)).toBe(true);
        /* the device may turn back at the warning: the type and model stay, not marked carried */
        expect(http.getItem(LLM)).not.toBeNull();
        expect(sent(http)).toBe(false);

        /* it went on past the warning, and the player typed a key on https */
        const https = arriveOnHttps(url);
        const typed = { ...loadLlmSettings('chimeraos.local', https), apiKey: 'typed-on-https' };
        saveLlmSettings(typed, https);

        /* back later with https loading: carried again, and deleted here */
        const second = openLanding(http, UA.android);
        probes[0]?.onload?.();
        expect(second.navigated[0]?.startsWith(`${SECURE}#carry=`)).toBe(true);
        expect(http.getItem(LLM)).toBeNull();
        expect(sent(http)).toBe(true);
        const { hash, pathname, search, hostname } = new URL(second.navigated[0] ?? '');
        applyCarriedSettings(
            { hash, pathname, search, hostname },
            { replaceState: () => undefined },
            https,
        );
        expect(loadLlmSettings('chimeraos.local', https).apiKey).toBe('typed-on-https');

        /* and after that, nothing goes again */
        const third = openLanding(http, UA.android);
        probes[0]?.onload?.();
        expect(third.navigated).toEqual([SECURE]);
    });

    it('PAIRING-06: a probe loading after Continue was tapped leaves the carry on its way', () => {
        const http = usedHere();
        const { navigated } = openLanding(http, UA.android);
        continueLink()?.click();
        probes[0]?.onload?.();
        expect(navigated).toHaveLength(1);
        expect(navigated[0]?.startsWith(`${SECURE}#carry=`)).toBe(true);
    });

    it.each([
        ['the name', HOST, () => probes[0]?.onload?.()],
        [
            'the address',
            ADDRESS_HOST,
            () => {
                probes[0]?.onerror?.();
                probes[1]?.onload?.();
            },
        ],
    ])(
        'PAIRING-06, PAIRING-24: opened by address, carries to %s when it loads first, and deletes the AI settings',
        (_, host, load) => {
            const http = usedHere();
            const { navigated } = openLanding(http, UA.android, true);
            load();
            expect(navigated[0]?.startsWith(`https://${host}/#carry=`)).toBe(true);
            expect(http.getItem(LLM)).toBeNull();
            expect(sent(http)).toBe(true);
        },
    );

    it('PAIRING-06: with nothing saved here, goes on with no carry and marks nothing', () => {
        const http = memoryStore();
        const { navigated } = openLanding(http, UA.iphone);
        probes[0]?.onload?.();
        expect(navigated).toEqual([SECURE]);
        expect(http.all()).toEqual({});
    });

    it('PAIRING-06: where the browser keeps nothing, goes on with no carry', () => {
        const { navigated } = openLanding('refused', UA.iphone);
        probes[0]?.onload?.();
        expect(navigated).toEqual([SECURE]);
    });
});
