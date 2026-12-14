import { describe, expect, it } from 'vitest';
import {
    CREDIT_FOR_MAX,
    CREDIT_HOST_MAX,
    CREDIT_NAME_MAX,
    CREDIT_URL_MAX,
    CREDITS_MAX,
    creditHost,
    creditUrlProblem,
    plainTextProblem,
    PluginCreditSchema,
} from './plugin-credits.js';
import { PluginManifestSchema } from './plugin-manifest.js';
import { PluginViewSchema } from './plugins-api.js';

/* #32 and its security review (2026-12-14): every field is the plugin author's, so hostile */

const sha = 'a'.repeat(64);
const manifest = (extra: Record<string, unknown> = {}) => ({
    id: 'demo',
    name: 'Demo',
    version: '1.0.0',
    sdkApi: 5,
    code: { file: 'live.js', sha256: sha },
    games: [{ id: 'g', title: 'Game' }],
    ...extra,
});
const manifestIssues = (raw: unknown) => {
    const parsed = PluginManifestSchema.safeParse(raw);
    return parsed.success ? [] : parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`);
};
const credit = (extra: Record<string, unknown> = {}) => ({
    name: 'zeldaret/oot',
    for: 'struct layouts and symbol addresses',
    url: 'https://github.com/zeldaret/oot',
    ...extra,
});

describe('plainTextProblem', () => {
    it.each(['a', 'Freedoom project', 'Ōkami fans', 'x'.repeat(CREDIT_NAME_MAX)])(
        'SETTINGS-53: takes one plain line: %s',
        text => expect(plainTextProblem(text, CREDIT_NAME_MAX)).toBeNull(),
    );

    it.each([
        ['', /empty/],
        ['x'.repeat(CREDIT_NAME_MAX + 1), /longer than 80/],
        [' leading', /space/],
        ['trailing ', /space/],
        ['two\nlines', /one plain line/],
        ['a\ttab', /one plain line/],
        ['nul\u0000', /one plain line/],
        ['bidi ‮gnp.exe', /one plain line/] /* Cf: right-to-left override */,
        ['zero​width', /one plain line/] /* Cf: zero-width space */,
        ['soft­hyphen', /one plain line/] /* Cf */,
        ['line sep', /one plain line/] /* Zl */,
        ['para sep', /one plain line/] /* Zp */,
    ])('SETTINGS-53: refuses %j', (text, why) => {
        expect(plainTextProblem(text, CREDIT_NAME_MAX)).toMatch(why);
    });
});

const hostOf = (n: number) => `${'a'.repeat(50)}.${'b'.repeat(n - 55)}.com`;

describe('creditUrlProblem', () => {
    it.each([
        'https://github.com/zeldaret/oot',
        'https://freedoom.github.io/',
        'https://tasvideos.org/1234M',
        /* a punycode host as written: shown so, never decoded */
        'https://xn--80ak6aa92e.com/',
        `https://${hostOf(CREDIT_HOST_MAX)}/`,
        `https://example.com/${'p'.repeat(CREDIT_URL_MAX - 'https://example.com/'.length)}`,
    ])('SETTINGS-53: takes %s', url => {
        expect(creditUrlProblem(url)).toBeNull();
    });

    it('SETTINGS-53: the bounds are where they say', () => {
        expect(hostOf(CREDIT_HOST_MAX)).toHaveLength(CREDIT_HOST_MAX);
        expect(
            `https://example.com/${'p'.repeat(CREDIT_URL_MAX - 'https://example.com/'.length)}`,
        ).toHaveLength(CREDIT_URL_MAX);
    });

    it.each([
        [`https://example.com/${'p'.repeat(CREDIT_URL_MAX - 19)}`, /at most 300/],
        [`https://${hostOf(CREDIT_HOST_MAX + 1)}/`, /host is at most 100/],
        ['not a url', /not a URL/],
        ['http://example.com/', /https only/],
        ['javascript:alert(1)', /https only/],
        ['https://user:pw@example.com/', /no credentials/],
        ['https://example.com/?ref=plugin', /no query/],
        ['https://example.com/?', /no query/],
        ['https://example.com/#readme', /fragment/],
        ['https://example.com/#', /fragment/],
        ['https://example.com:8443/', /no port/],
        ['https://github.com', /exactly as https:\/\/github.com\//],
        ['https://GitHub.com/', /exactly as/],
        /* a Unicode host is written in punycode, so the host shown is the one written */
        ['https://аpple.com/', /exactly as https:\/\/xn--/],
        /* IP literals, IPv4 in any spelling */
        ['https://8.8.8.8/', /IP address/],
        ['https://127.0.0.1/', /IP address/],
        ['https://0x7f.1/', /127\.0\.0\.1 is an IP address/],
        ['https://2130706433/', /IP address/],
        ['https://0177.0.0.1/', /IP address/],
        ['https://192.168.1.1./', /IP address/],
        ['https://[::1]/', /IP address/],
        ['https://[2001:4860:4860::8888]/', /IP address/],
        /* this machine and the home network */
        ['https://localhost/', /this machine/],
        ['https://router.localhost/', /this machine/],
        ['https://intranet/', /local network name/],
        ['https://nas.local/', /local network name/],
        ['https://nas.local./', /local network name/],
        ['https://nas.lan/', /local network name/],
        ['https://printer.home.arpa/', /local network name/],
        ['https://build.internal/', /local network name/],
    ])('SETTINGS-53: refuses %s', (url, why) => {
        expect(creditUrlProblem(url)).toMatch(why);
    });

    it("SETTINGS-53: shows a link's host as the URL's own hostname, punycode left as it is", () => {
        expect(creditHost('https://xn--80ak6aa92e.com/')).toBe('xn--80ak6aa92e.com');
        expect(creditHost('https://github.com/zeldaret/oot')).toBe('github.com');
    });
});

describe("the manifest's credits", () => {
    it('SETTINGS-53: are optional, and taken with or without a link', () => {
        expect(manifestIssues(manifest())).toEqual([]);
        expect(
            manifestIssues(manifest({ credits: [credit(), credit({ url: undefined })] })),
        ).toEqual([]);
        expect(manifestIssues(manifest({ credits: [] }))).toEqual([]);
    });

    it('SETTINGS-53: hold at most 40 entries', () => {
        const many = (n: number) =>
            manifest({ credits: Array.from({ length: n }, () => credit()) });
        expect(manifestIssues(many(CREDITS_MAX))).toEqual([]);
        expect(manifestIssues(many(CREDITS_MAX + 1))).toEqual([
            expect.stringMatching(/^credits: /),
        ]);
    });

    it.each([
        ['name', CREDIT_NAME_MAX],
        ['for', CREDIT_FOR_MAX],
    ])("SETTINGS-53: a credit's %s is plain text of at most %i characters", (field, max) => {
        const at = (text: string) =>
            manifestIssues(manifest({ credits: [credit({ [field]: text })] }));
        expect(at('x'.repeat(max))).toEqual([]);
        expect(at('x'.repeat(max + 1))).toEqual([
            `credits.0.${field}: longer than ${max} characters`,
        ]);
        expect(at('')).toEqual([`credits.0.${field}: empty`]);
        expect(at('two\nlines')).toHaveLength(1);
    });

    it('SETTINGS-53: a credit refuses a bad link and a key it does not know', () => {
        expect(
            manifestIssues(manifest({ credits: [credit({ url: 'https://nas.lan/' })] })),
        ).toEqual(['credits.0.url: nas.lan is a local network name']);
        expect(PluginCreditSchema.safeParse(credit({ licence: 'MIT' })).success).toBe(false);
    });

    it("SETTINGS-53: the author and the plugin's own name are plain text of at most 80 characters", () => {
        for (const field of ['author', 'name']) {
            const at = (text: string) => manifestIssues(manifest({ [field]: text }));
            expect(at('x'.repeat(CREDIT_NAME_MAX))).toEqual([]);
            expect(at('x'.repeat(CREDIT_NAME_MAX + 1))).toEqual([
                `${field}: longer than 80 characters`,
            ]);
            expect(at('')).toEqual([`${field}: empty`]);
            expect(at('A‮B')).toHaveLength(1);
            expect(at(' padded')).toHaveLength(1);
        }
    });
});

describe("the web's plugin view", () => {
    const view = (extra: Record<string, unknown>) => ({
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        untested: false,
        updateNotices: [],
        installed: null,
        notices: false,
        author: null,
        credits: [],
        features: {
            live: { available: false, on: false },
            assets: { available: false, on: false },
        },
        games: [],
        ...extra,
    });

    it("SETTINGS-53: re-checks the credits by the manifest's own rule", () => {
        expect(PluginViewSchema.safeParse(view({ credits: [credit()] })).success).toBe(true);
        for (const bad of [
            credit({ url: 'https://192.168.1.1/' }),
            credit({ url: 'https://example.com/?q' }),
            credit({ name: 'a​b' }),
            credit({ for: 'x'.repeat(CREDIT_FOR_MAX + 1) }),
        ])
            expect(PluginViewSchema.safeParse(view({ credits: [bad] })).success).toBe(false);
        expect(
            PluginViewSchema.safeParse(
                view({ credits: Array.from({ length: CREDITS_MAX + 1 }, () => credit()) }),
            ).success,
        ).toBe(false);
        expect(PluginViewSchema.safeParse(view({ author: 'x\ny' })).success).toBe(false);
    });
});
