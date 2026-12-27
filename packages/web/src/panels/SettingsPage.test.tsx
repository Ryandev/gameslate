import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SECURITY_NOTICE, type NetworkAccessResponse, type UpdatesResponse } from '@gameslate/sdk';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { pairingApi } from '../testing/pairing.js';
import { render, spokenText } from '../testing/render.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const plugins: PluginsApi = {
    data: null,
    error: null,
    setFeature: vi.fn(async () => {}),
    startJob: vi.fn(async () => {}),
    cancelJob: vi.fn(async () => {}),
    blockGame: vi.fn(async () => {}),
    blockFolder: vi.fn(async () => {}),
    preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
    install: vi.fn(() => Promise.resolve()),
    update: vi.fn(async () => {}),
    installKnown: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    setHidden: vi.fn(async () => {}),
    setAutoUpdate: vi.fn(async () => {}),
    acceptFiles: vi.fn(async () => {}),
    answerFolder: vi.fn(async () => {}),
    enableMaps: vi.fn(async () => {}),
    buildAnswer: vi.fn(async () => {}),
};

/* the PC's own page with nothing paired */
const pairing = pairingApi();

function props(over: Partial<SettingsPageProps> = {}): SettingsPageProps {
    return {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: true,
        gameId: 'doom',
        gameTitle: 'Doom',
        connectedClients: 1,
        stayAwakeOn: false,
        onToggleStayAwake: () => undefined,
        llmSettings: settingsForKind('anthropic', 'pc.local'),
        onChangeLlmSettings: () => undefined,
        aiUsage: emptyUsage(new Date()),
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        plugins,
        pairing,
        spoilers: {
            gameTitle: 'Doom',
            level: 'left',
            revealed: 0,
            onLevel: () => undefined,
            onHideRevealed: () => undefined,
        },
        ...over,
    };
}

function settings(over: Partial<SettingsPageProps> = {}) {
    return render(<SettingsPage {...props(over)} />);
}

/** Settings with the PC letting other devices connect (NETWORK-09): Share then has its QR code. */
async function sharing() {
    const on: NetworkAccessResponse = {
        lan: true,
        fixed: false,
        link: 'http://chimeraos.local:4310/',
        addressLink: 'http://192.168.1.250:4310/',
        secureLink: 'https://chimeraos.local:4310/',
        authority: null,
        checkProblem: null,
        pcOs: 'other',
        here: true,
        problem: null,
    };
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) =>
            Promise.resolve(
                url === '/api/network'
                    ? new Response(JSON.stringify(on))
                    : new Response('{}', { status: 404 }),
            ),
        ),
    );
    const r = settings();
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return r;
}

const heads = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll<HTMLButtonElement>('.settings-card > .ref-acc-head')].map(
        b => [b.querySelector('.ref-acc-title')?.textContent, b.getAttribute('aria-expanded')],
    );

describe('SettingsPage', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.unstubAllGlobals());

    /* the PC answers /api/updates with `body`, and every other request with a 404 */
    async function withUpdates(body: UpdatesResponse) {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    url === '/api/updates'
                        ? new Response(JSON.stringify(body))
                        : new Response('{}', { status: 404 }),
                ),
            ),
        );
        const r = settings();
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        return r;
    }

    it('UPDATES-08: an Updates card, before About, only when the PC has an updater', async () => {
        const none = await withUpdates({ updater: false });
        expect(heads(none).map(h => h[0])).not.toContain('Updates');
        none.unmount();
        const tester = await withUpdates({
            updater: true,
            installed: '2.4.0',
            on: false,
            lastCheckAt: null,
            status: { kind: 'not-checked' },
            staged: null,
        });
        expect(heads(tester).slice(-3)).toEqual([
            ['Updates', 'false'],
            ['About', 'false'],
            ['Uninstall GameSlate', 'false'],
        ]);
        tester.unmount();
        /* a PC that doesn't answer: the card says so, rather than vanish as if there were no updater */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 500 }))),
        );
        const unread = settings();
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(heads(unread).map(h => h[0])).toContain('Updates');
        unread.click(unread.button(/^Updates/));
        expect(unread.text()).toContain("The PC's update status couldn't be read.");
    });

    it('SETTINGS-01: lists its sections in order, closed while connected', () => {
        expect(heads(settings())).toEqual([
            ['Connection', 'false'],
            ['Plugins', 'false'],
            ['Share with another device', 'false'],
            ['This screen', 'false'],
            ['Spoilers', 'false'],
            ['Chat AI', 'false'],
            ['How to read GameSlate', 'false'],
            ['About', 'false'],
            ['Uninstall GameSlate', 'false'],
        ]);
    });

    it('MAP-29, MAP-30: explains the map’s veil, dashed edge and gold edge, by the map’s own classes', () => {
        const r = settings();
        r.click(r.button('How to read GameSlate'));
        const marks = [...r.container.querySelectorAll('#settings-reading .reading-key-mark')];
        expect(
            marks.slice(11, 14).map(m => m.querySelector('rect')?.getAttribute('class')),
        ).toEqual(['map-cell-left', 'map-cell-unread', 'map-cell-picked']);
    });

    it('MAP-19: explains the map’s fog over places not explored, by the map’s own class', () => {
        const r = settings();
        r.click(r.button('How to read GameSlate'));
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        expect(rows[14]?.querySelector('.reading-key-mark g.map-unexplored rect')).not.toBeNull();
        expect(rows[14]?.textContent).toBe(
            'A grey shadow on the map: a place you haven’t been to yet.',
        );
    });

    it('COOP-05: explains a co-op partner by the Map’s own partner mark', () => {
        const r = settings();
        r.click(r.button('How to read GameSlate'));
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        expect(rows[15]?.querySelector('.reading-key-mark svg.partner-mark')).not.toBeNull();
        expect(rows[15]?.textContent).toBe(
            'A coloured arrow, Player 2 and up: another player in co-op.',
        );
    });

    it('MAP-50: says lighter ground is higher, beside a light and a dark swatch, not as the veil', () => {
        const r = settings();
        r.click(r.button('How to read GameSlate'));
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        const fills = [...(rows[16]?.querySelectorAll('.reading-key-mark rect') ?? [])].map(x =>
            x.getAttribute('fill'),
        );
        expect(fills).toHaveLength(2);
        expect(rows[16]?.textContent).toMatch(/^Lighter ground on the map is higher than you/);
        expect(rows[16]?.querySelector('.map-cell-left')).toBeNull();
    });

    it('SETTINGS-63: explains each mark beside the mark itself, drawn by the screens’ own code', () => {
        const r = settings();
        expect(r.container.querySelector('#settings-reading')).toBeNull();
        r.click(r.button('How to read GameSlate'));
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        const mark = (i: number) => rows[i]?.querySelector('.reading-key-mark') ?? null;
        const said = rows.map(li => {
            const m = li.querySelector('.reading-key-mark');
            return m ? spokenText(m) : '';
        });
        /* Missions' count is two lines: its parts are checked below */
        expect(said).toHaveLength(17);
        /* SPOILERS-08: the "?" a level keeps a thing back with, said by its name */
        expect(said[10]).toBe('[Not seen yet]');
        expect(said.slice(0, 9)).toEqual([
            '[Done]',
            '[To do]',
            '[Not tracked]',
            '',
            '',
            '',
            '',
            '?',
            '10/19 · 2 [Not tracked]',
        ]);
        /* the tick, the ring and the unknown mark are the screens' own */
        expect(mark(0)?.querySelector('.guide-mark.is-done')).not.toBeNull();
        expect(mark(1)?.querySelector('.guide-mark.is-not_done')).not.toBeNull();
        expect(mark(2)?.querySelector('.unknown-mark.is-mark[title="Not tracked"]')).not.toBeNull();
        /* the checklist's picture in each state, and its frame with no picture */
        expect([3, 4, 5, 7].map(i => mark(i)?.firstElementChild?.className)).toEqual([
            'collect-pic ',
            'collect-pic is-missing',
            'collect-pic is-untracked',
            'collect-pic collect-pic-none is-untracked',
        ]);
        /* the "?" stands for the picture, which is unnamed too: the line beside it says it */
        expect(mark(7)?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
        /* a neutral picture, no game's: drawn here, not fetched from a plugin's assets */
        expect(mark(3)?.querySelector('img')?.getAttribute('src')).toMatch(
            /^data:image\/svg\+xml,/,
        );
        /* both counts the screens draw: a slot grid's on one line, Missions' over its mark */
        expect(mark(8)?.querySelector('.kicker-count')).not.toBeNull();
        expect(mark(9)?.querySelector('.has-untracked > .count-figure')?.textContent).toBe('4/6');
        expect(
            mark(9)?.querySelector('.has-untracked > .is-untracked > .unknown-mark'),
        ).not.toBeNull();
        /* one short line each */
        for (const li of rows) expect(li.textContent?.length).toBeLessThan(70);
        /* no mark is a button: the card is the one place they're explained */
        expect(r.container.querySelector('#settings-reading button')).toBeNull();
    });

    it('SETTINGS-63: the empty slot, and count lines that say what the totals leave out', () => {
        const r = settings();
        r.click(r.button('How to read GameSlate'));
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        /* design rule 9: the empty slot level 1 draws (SPOILERS-08), as a slot grid's, and the "?"
         * level 2 draws, with how to reveal it */
        expect(rows[6]?.querySelector('.reading-key-mark')?.firstElementChild?.className).toBe(
            'mm-mask-slot is-blank reading-key-slot',
        );
        expect(rows[10]?.querySelector('.mm-mask-slot.is-unseen .unseen-mark')).not.toBeNull();
        expect(rows[10]?.textContent).toContain('Reveal');
        /* every count (slot grids, checklists, Missions) leaves the unread out of its total, and
         * the key says so: "2 more", not 2 of the 19 (ITEMS-21, ITEMS-25, MISSIONS-17) */
        expect(rows.slice(8, 10).map(li => li.lastElementChild?.textContent)).toEqual([
            '10 of 19 done, held or collected, and 2 more not tracked.',
            'In Missions: 4 of 6 done, and under it 2 more not tracked.',
        ]);
    });
    it('SETTINGS-03: opens Connection by itself while not connected', () => {
        expect(heads(settings({ connStatus: 'offline' }))[0]).toEqual(['Connection', 'true']);
    });

    it('PAIRING-23: asks for no token, and the PC with the network off speaks of no pairing, offline or connected', () => {
        for (const connStatus of ['offline', 'live'] as const) {
            localStorage.clear();
            const r = settings({ connStatus });
            for (const head of ['Connection', 'Plugins', 'Share']) {
                r.click(r.button(new RegExp(`^${head}`)));
            }
            expect(r.container.querySelector('input[type="password"]')).toBeNull();
            expect(r.container.textContent).not.toMatch(/token|paired|pair this/i);
        }
    });

    it('SETTINGS-36: opens Chat AI by itself, marked, while a set-up AI has no usage limit', () => {
        const keyed = { ...settingsForKind('anthropic', 'pc.local'), apiKey: 'sk-ant-api03-k' };
        const r = settings({ llmSettings: keyed });
        expect(heads(r)[5]).toEqual(['Chat AI', 'true']);
        const badge = r.container
            .querySelectorAll('.settings-card')[5]
            ?.querySelector('.ref-acc-badge');
        expect(badge?.textContent).toBe('Limit needed');
        localStorage.clear();
        const limited = settings({ llmSettings: { ...keyed, tokensPerDay: 1000 } });
        expect(heads(limited)[5]).toEqual(['Chat AI', 'false']);
        expect(limited.container.textContent).not.toContain('Limit needed');
    });

    it("REPORTS-25: a stopped line's Details opens About, again on a second tap, and isn't kept as the player's choice", () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
        );
        const about = (r: ReturnType<typeof settings>) => heads(r)[7];
        expect(about(settings())).toEqual(['About', 'false']);
        const r = settings({ problemFocus: { problemId: 3, seq: 1 } });
        expect(about(r)).toEqual(['About', 'true']);
        expect(localStorage.getItem(STORAGE_KEYS.settingsOpen)).toBeNull();
        r.click(r.button(/^Plugins/));
        expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settingsOpen) ?? '[]')).toEqual([
            'plugins',
        ]);
        r.click(r.button(/^About/));
        expect(about(r)).toEqual(['About', 'false']);
        r.rerender(<SettingsPage {...props()} problemFocus={{ problemId: 3, seq: 2 }} />);
        expect(about(r)).toEqual(['About', 'true']);
    });

    it("SETTINGS-115: a pause's link opens Plugins, each tap, and isn't kept as the player's choice", () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
        );
        const plugs = (r: ReturnType<typeof settings>) => heads(r)[1];
        expect(plugs(settings())).toEqual(['Plugins', 'false']);
        const r = settings({ pluginFocus: { pluginId: 'soh', seq: 1 } });
        expect(plugs(r)).toEqual(['Plugins', 'true']);
        expect(localStorage.getItem(STORAGE_KEYS.settingsOpen)).toBeNull();
        r.click(r.button(/^Plugins/));
        expect(plugs(r)).toEqual(['Plugins', 'false']);
        r.rerender(<SettingsPage {...props()} pluginFocus={{ pluginId: 'soh', seq: 2 }} />);
        expect(plugs(r)).toEqual(['Plugins', 'true']);
    });

    it('SETTINGS-03: opens Connection by itself while no game runs', () => {
        expect(heads(settings({ isGameRunning: false }))[0]).toEqual(['Connection', 'true']);
    });

    it('SETTINGS-03: remembers which sections were open, on this device', () => {
        const r = settings();
        r.click(r.button(/^Plugins/));
        expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settingsOpen) ?? '[]')).toEqual([
            'plugins',
        ]);
        expect(heads(settings())[1]).toEqual(['Plugins', 'true']);
    });

    it('SETTINGS-08: has no page switches, and shows the QR code in a pop-up that closes', async () => {
        const r = await sharing();
        expect(r.container.querySelector('.panel-toggle-row')).toBeNull();
        r.click(r.button(/^Share/));
        expect(r.container.querySelector('.share-qr')).toBeNull();
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        expect(sheet?.getAttribute('aria-label')).toBe('Share with another device');
        expect(sheet?.querySelector('.share-qr')).not.toBeNull();
        expect(sheet?.textContent).not.toContain('panels=');
        r.click(
            r.container.querySelector<HTMLElement>('[role="dialog"] [aria-label="Close"]') ??
                undefined,
        );
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('SETTINGS-08: offers Copy link, and closes the QR pop-up with Esc or a tap outside it', async () => {
        const r = await sharing();
        r.click(r.button(/^Share/));
        expect(r.button('Copy link')).toBeDefined();
        r.click(r.button('Show QR code'));
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        r.click(r.button('Show QR code'));
        /* a tap on the sheet itself keeps it */
        r.click(r.container.querySelector<HTMLElement>('[role="dialog"]') ?? undefined);
        expect(r.container.querySelector('[role="dialog"]')).not.toBeNull();
        r.click(r.container.querySelector<HTMLElement>('.settings-backdrop') ?? undefined);
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('PAIRING-21: says under the link, and under the QR code, what the connection protects and what it does not', async () => {
        const words = SECURITY_NOTICE;
        const r = await sharing();
        r.click(r.button(/^Share/));
        const share = r.container.querySelector('#settings-share');
        expect(share?.textContent?.replace(/\s+/g, ' ')).toContain(words);
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        const shown = [...(sheet?.children ?? [])].map(c => c.className);
        /* under the QR code and the link it shows */
        expect(shown.indexOf('qr-help share-security')).toBeGreaterThan(shown.indexOf('share-url'));
        expect(sheet?.textContent?.replace(/\s+/g, ' ')).toContain(words);
    });

    it("PAIRING-36: says under the link, and under the QR code, the PC's address for a device that can't open its name", async () => {
        const words = "If that doesn't open, use http://192.168.1.250:4310/";
        const r = await sharing();
        r.click(r.button(/^Share/));
        const share = r.container.querySelector('#settings-share .share-section');
        expect(share?.textContent).toContain(words);
        const parts = [...(share?.children ?? [])].map(c => c.className);
        /* right under the QR code and Copy link buttons */
        expect(parts.indexOf('qr-help share-address')).toBe(parts.indexOf('qr-actions-row') + 1);
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        expect(sheet?.textContent).toContain(words);
        const shown = [...(sheet?.children ?? [])].map(c => c.className);
        expect(shown.indexOf('qr-help share-address')).toBe(shown.indexOf('share-url') + 1);
    });

    it('SETTINGS-07: keeps the screen awake from its own section, and says so on its card', () => {
        const onToggleStayAwake = vi.fn();
        const r = settings({ onToggleStayAwake });
        r.click(r.button(/^This screen/));
        r.click(r.button(/Keep the screen awake/));
        expect(onToggleStayAwake).toHaveBeenCalledOnce();
        const awake = [
            ...settings({ stayAwakeOn: true }).container.querySelectorAll('.ref-acc-head'),
        ].find(h => h.textContent?.startsWith('This screen'));
        expect(awake?.querySelector('.ref-acc-badge')?.textContent).toBe('Awake');
    });

    it.each([
        ['the PC itself', pairingApi(), true],
        [
            'a paired device',
            pairingApi({ view: { asker: 'paired', name: 'iPad · Safari', hasMain: true } }),
            false,
        ],
        ['an unpaired device', pairingApi({ view: { asker: 'unpaired', hasMain: true } }), false],
        ["a page the PC hasn't answered yet", pairingApi({ view: undefined }), false],
    ])(
        "REPORTS-26: About on %s asks for a plugin's own words only if it is the PC",
        async (_who, asker, asks) => {
            const fetched = vi.fn((_url: string) =>
                Promise.resolve(new Response('{}', { status: 404 })),
            );
            vi.stubGlobal('fetch', fetched);
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const r = settings({ pairing: asker });
            const about = [
                ...r.container.querySelectorAll<HTMLButtonElement>(
                    '.settings-card > .ref-acc-head',
                ),
            ].find(b => b.querySelector('.ref-acc-title')?.textContent === 'About');
            if (about?.getAttribute('aria-expanded') === 'false') r.click(about);
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            const urls = fetched.mock.calls.map(c => c[0]);
            expect(urls).toContain('/api/problems');
            expect(urls.includes('/api/problems/messages')).toBe(asks);
        },
    );

    it.each([
        ['the PC itself', pairingApi(), true],
        [
            'a paired device',
            pairingApi({ view: { asker: 'paired', name: 'iPad · Safari', hasMain: true } }),
            true,
        ],
        ['an unpaired device', pairingApi({ view: { asker: 'unpaired', hasMain: true } }), false],
    ])(
        'SETTINGS-119: Plugins lists what was answered, with Forget, on %s: %s',
        async (_who, asker, lists) => {
            const fetched = vi.fn((_url: string) =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            problem: null,
                            answers: [
                                {
                                    plugin: { id: 'a', name: 'Plugin A' },
                                    game: { id: 'g', name: 'Majora' },
                                    answer: 'allow',
                                    offered: true,
                                },
                            ],
                        }),
                    ),
                ),
            );
            vi.stubGlobal('fetch', fetched);
            localStorage.setItem(STORAGE_KEYS.settingsOpen, JSON.stringify(['plugins']));
            const r = settings({ pairing: asker });
            await act(async () => {});
            expect(r.text().includes('Majora with Plugin A: Allowed to read')).toBe(lists);
            expect(r.text().includes('Forget answer')).toBe(lists);
            expect(fetched.mock.calls.some(c => c[0] === '/api/plugins/answers')).toBe(lists);
        },
    );
});
