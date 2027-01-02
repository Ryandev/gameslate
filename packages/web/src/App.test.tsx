import { act, useLayoutEffect, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDeviceIn } from './panels/ConnectThen.js';
import { LINK_GRACE_MS, useStreamStatus } from './banners/NoGameBanner.js';
import type { AppModel } from './hooks/useAppModel.js';
import { EVERYTHING_SCOPE } from './spoilers/spoiler-scope.js';
import { render } from './testing/render.js';
import { state } from './testing/fixtures.js';
import { scopeAt } from './testing/spoilers.js';
import { settingsForKind, type LlmSettings } from './ai/ai-settings.js';
import { questionData, questionGame, questionPlugin } from './testing/buildQuestion.js';
import type { ConsentState } from './session/consent-messages.js';
import { consentState, prompt } from './testing/consent.js';
import { SPOILER_WAIT_MS } from './hooks/useGivenUp.js';

/*
 * SHELL-23 to SHELL-27 through the whole shell: the App over a stand-in app model and stand-in
 * pages, so what is held is what the shell decides from the link's state alone.
 */

const model = vi.hoisted(() => ({ current: undefined as AppModel | undefined }));
/* whether the game's first-open spoiler question is due (SPOILERS-03) */
const spoiler = vi.hoisted(() => ({ due: false, mounts: 0 }));
/* a guide tab in front, or the add-a-guide pop-up up */
const guideNow = vi.hoisted(() => ({
    open: null as string | null,
    openId: null as string | null,
    /** the Chat message the shell hands over */
    draft: '',
    adding: false,
}));
/* the held stream status is the live session's, computed there once: the stand-in holds it too */
vi.mock('./hooks/useAppModel.js', () => ({
    useAppModel: () => {
        const m = model.current;
        if (!m) throw new Error('no model');
        const stream = useStreamStatus(m.live.connStatus, m.live.isGameRunning);
        return { ...m, live: { ...m.live, stream } };
    },
}));
vi.mock('./guides/useGuideTabs.js', () => ({
    useGuideTabs: (_game: string | null, _tick: number, draft: string) => {
        guideNow.draft = draft;
        return {
            guides: [
                { id: 'g1', name: 'IGN', url: 'https://ign.com/g', frame: 'allowed', icon: false },
            ],
            open: guideNow.open,
            openId: guideNow.openId,
            openGuide: () => undefined,
            adding: guideNow.adding,
            setAdding: () => undefined,
        };
    },
}));
vi.mock('./hooks/useHostSwitch.js', () => ({
    useHostSwitch: () => ({
        state: { kind: 'hidden' },
        check: () => undefined,
        dismiss: () => undefined,
    }),
}));
vi.mock('./map/MapSlot.js', () => ({
    MapHost: ({ shown }: { shown: boolean }) =>
        shown ? <div data-testid="map-page">the map</div> : null,
}));
vi.mock('./spoilers/SpoilerSlots.js', () => ({
    SpoilerQuestionSlot: () => {
        /* in the commit it is first drawn in: a frame the player could see */
        useLayoutEffect(() => {
            spoiler.mounts++;
        }, []);
        return <div data-testid="spoiler-question" />;
    },
    spoilerQuestionFor: () => (spoiler.due ? 'zelda-ish' : null),
    spoilerSettingsOf: () => ({}),
}));
vi.mock('./panels/ChatPanel.js', () => ({
    ChatPanel: () => <div data-testid="chat-page">the chat</div>,
}));
vi.mock('./panels/SettingsPage.js', () => ({
    SettingsPage: (p: { titleStrip: ReactElement }) => (
        <main data-testid="settings-page">
            {p.titleStrip}
            <button type="button">Build maps</button>
        </main>
    ),
    shellSettingsProps: () => ({}),
}));
vi.mock('./guides/GuideSlots.js', () => ({
    GuideInFront: () => <main />,
    GuideAddSlot: () => <div data-testid="guide-add" />,
}));
/* the Ref sections need the spoiler context; the notice above them is what is held here */
vi.mock('./widgets/ReferenceSections.js', () => ({ ReferenceSections: () => null }));
vi.mock('./panels/CollectiblesSheet.js', () => ({
    CollectiblesSheet: () => <div data-testid="collect-sheet" />,
}));

/* the existing tests are of the app a paired device gets; the door in front of it (PAIRING-72) has
 * its own tests below and in UnpairedPage.test.tsx */
const appModule = await import('./App.js');
const App = appModule.PairedApp;
const GatedApp = appModule.App;
const UNPAIRED_HEADING = 'Pair this device';

/* a PC that has no primary device until a claim, and the calls it was asked */
function stubUnclaimedPc() {
    const calls: string[] = [];
    let claimed = false;
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (init?.method === 'POST' && url === '/api/pairing/claim') claimed = true;
            const body = claimed
                ? { asker: 'primary', name: 'iPhone', devices: [], pending: [] }
                : { asker: 'unpaired', hasMain: false };
            return Promise.resolve(new Response(JSON.stringify(body)));
        }),
    );
    return calls;
}

const THEME = {
    logo: 'logo',
    tabIcons: { map: 'dungeon' },
    tabTitles: { inventory: 'Items' },
    colors: { appBg: '#123456' },
};

interface Link {
    /** the last game's pack failed to load */
    packError?: string;
    conn: 'live' | 'offline' | 'connecting';
    running: boolean;
    settingsOpen?: boolean;
    /** a checklist sheet is open on the game's one collectible set */
    sheetOpen?: boolean;
    /** the page shown, when not the Map (it is enabled too) */
    panel?: 'inventory' | 'reference' | 'missions' | 'chat';
    /** Chat is among the shown tabs (SETTINGS-868) */
    chatTab?: boolean;
    /** the device's AI settings (none set up unless a test gives them) */
    llm?: LlmSettings;
    /** the plugin whose newer asset code the game's maps lack (MAP-101) */
    olderBy?: string | null;
    /** what the PC asks or waits for (SHELL-60, SHELL-61) */
    consent?: ConsentState;
    /** the game's plugin failed a read (REPORTS-25) */
    readingStopped?: { gameId: string; plugin: string; game: string; problemId: number | null };
    /** the PC's line for a running game it does not read: Never, blocked, unsupported */
    unsupportedGame?: string;
    /** a known game in a version no plugin checked (SHELL-32) */
    unsupportedVersion?: {
        game: string | null;
        works: string[];
        supportUrl: string | null;
        buildId: string | null;
    };
}

/* the tabs the fake bar shows: the Map and one more, and Chat only when the test asks */
function shownTabsOf(link: Link): string[] {
    const tabs = link.panel ? ['map', link.panel] : ['map', 'inventory'];
    return link.chatTab === true ? [...tabs, 'chat'] : tabs;
}

function modelFor(link: Link): AppModel {
    const setActivePanel = vi.fn();
    return {
        toastMsg: null,
        prefs: {
            chatOptions: {},
            inventoryOptions: {},
            mapOptions: {},
            llmSettings: link.llm ?? settingsForKind('anthropic', 'host'),
            missionsOptions: {
                hideCompletedSideQuests: false,
                showPersonalNotes: false,
                hideFinishedChapters: false,
            },
            setMissionsOptions: vi.fn(),
            hiddenTabs: [],
            toggleTab: vi.fn(),
        },
        chat: { askCompanion: vi.fn(), inputDraft: 'where do I' },
        way: { sendSpotlight: vi.fn(), plotRouteToLandmark: vi.fn() },
        pins: { customPinsForGame: [] },
        /* the app always provides a scope (Spoilers.tsx); Ref reads its level */
        spoilers: {
            scope: link.panel === 'missions' ? scopeAt('all') : EVERYTHING_SCOPE,
            reveal: vi.fn(),
        },
        gameId: 'zelda-ish',
        gameState: link.panel === 'missions' ? state() : { phase: 'in_stage' },
        manifest: { title: 'The Game' },
        pack: {
            title: 'The Game',
            theme: THEME,
            catalogue: {
                collectibles: [{ id: 'set1' }],
                reference: [{ id: 'r1', title: 'Notes', entries: [] }],
                inventoryLayouts: [],
                missions: [
                    {
                        id: 'escort',
                        title: 'Escort the convoy',
                        group: 'main',
                        done: { flag: 'x' },
                        ask: 'How do I escort the convoy?',
                    },
                ],
            },
        },
        packViews: null,
        packLoad: { error: link.packError ?? null, pack: null, loading: false },
        assetProblems: [],
        pairingLink: { refused: null, dismiss: () => undefined, paired: false },
        live: {
            connStatus: link.conn,
            isGameRunning: link.running,
            unsupportedGame:
                link.unsupportedGame ??
                (link.unsupportedVersion ? 'soh.elf (buildId abc …)' : null),
            unsupportedVersion: link.unsupportedVersion ?? null,
            readingStopped: link.readingStopped ?? null,
            consent: link.consent ?? null,
            screensAway: 0,
            networkOn: null,
            pageIsStale: false,
            gameId: 'zelda-ish',
            guidesTick: 0,
            spotlight: null,
            activeTrail: null,
        },
        nav: {
            enabledPanels: shownTabsOf(link),
            offeredPanels: shownTabsOf({ ...link, chatTab: false }),
            activePanel: link.panel ?? 'map',
            openPanelOptions: null,
            setOpenPanelOptions: () => undefined,
        },
        shell: {
            viewedArea: null,
            setViewedArea: vi.fn(),
            followMemo: {
                now: { current: false },
                press: { current: null },
                level: { current: null },
                game: { current: null },
                resume: { current: false },
                layer: { current: null },
            },
            showGlobalSettings: link.settingsOpen ?? false,
            setShowGlobalSettings: vi.fn(),
            problemFocus: null,
            openProblem: vi.fn(),
            pluginFocus: null,
            openPlugin: vi.fn(),
            openGame: vi.fn(),
            collectSheet: link.sheetOpen ? 'set1' : null,
            missionsSubTab: 'main',
            setMissionsSubTab: vi.fn(),
        },
        collectibleLoad: { status: 'ready', bySet: { set1: [] } },
        loc: {
            placeTitle: 'Forest',
            locationTitle: 'Forest',
            contextLabel: '',
            activeObjectives: [],
            pinnableObjectiveIds: new Set(),
        },
        localAssets: { icons: new Set(['logo', 'dungeon']), imageExt: 'webp' },
        mapsOlderBy: link.olderBy ?? null,
        setActivePanel,
        openSettings: vi.fn(),
    } as unknown as AppModel;
}

const STREAMING: Link = { conn: 'live', running: true };
const NO_GAME: Link = { conn: 'live', running: false };

describe('the shell with no game live', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        document.documentElement.removeAttribute('style');
        document.head.innerHTML = '<meta name="theme-color" content="#stock">';
    });
    afterEach(() => vi.useRealTimers());

    function shell(link: Link) {
        model.current = modelFor(link);
        const r = render(<App />);
        const show = (next: Link) => {
            model.current = modelFor(next);
            r.rerender(<App />);
        };
        const root = r.container;
        return {
            r,
            show,
            tabs: () => [...root.querySelectorAll<HTMLElement>('.fm-panel-tabs button')],
            text: () => root.textContent ?? '',
        };
    }
    const bar = () => document.head.querySelector('meta')?.getAttribute('content');
    const colour = () => document.documentElement.style.getPropertyValue('--app-bg');

    it('SHELL-23: a streaming game shows its own theme, tabs and page; with none live the stock theme and the message alone show', () => {
        const s = shell(STREAMING);
        expect(colour()).toBe('#123456');
        expect(bar()).toBe('#123456');
        expect(s.r.container.querySelector('[data-testid="map-page"]')).not.toBeNull();
        expect(s.r.container.querySelector('.fm-logo')).not.toBeNull();
        expect(s.r.container.querySelector('[data-testid="spoiler-question"]')).toBeNull();
        expect(s.tabs().map(t => t.getAttribute('aria-label'))).toEqual(['Map', 'Items', 'IGN']);

        s.show(NO_GAME);
        expect(colour()).toBe('');
        expect(bar()).toBe('#stock');
        expect(s.r.container.querySelector('[data-testid="map-page"]')).toBeNull();
        expect(s.r.container.querySelector('.fm-logo')).toBeNull();
        expect(s.r.container.querySelector('img.fm-tab-icon')).toBeNull();
        expect(s.r.container.querySelector('[data-testid="guide-add"]')).toBeNull();
        /* the stock names and all five pages, though the last game offered two */
        expect(s.tabs().map(t => t.getAttribute('aria-label'))).toEqual([
            'Map',
            'Inventory',
            'Missions',
            'Ref',
            'Chat',
            'IGN',
        ]);
        /* the page says it, not the bar (SHELL-25, 57) */
        expect(s.text()).toContain('Ready when you are');
        expect(s.text()).not.toContain('No game streaming');
        expect(s.text()).not.toContain('How to set up Mabel');
        /* the gold strip's "Last played" is not on this page (SHELL-25, #1317) */
        expect(s.text()).not.toContain('Last played');
        expect(s.text()).not.toContain('Forest');
        expect(s.r.container.querySelector('[data-testid="spoiler-question"]')).toBeNull();
    });

    it('SHELL-60, SHELL-61: a first-time question holds the steps back; with none, or only a plugin update’s, they are drawn', () => {
        const steps = (consent?: ConsentState) =>
            shell({ ...NO_GAME, consent }).r.container.querySelector(
                'main.no-game-steps .no-game-questions',
            );
        expect(steps(consentState({ prompts: [prompt()] }))).toBeNull();
        expect(steps()).not.toBeNull();
        expect(steps(consentState({ prompts: [prompt({ kind: 'update' })] }))).not.toBeNull();
    });

    it.each([
        ['Never', { unsupportedGame: 'Not read: you chose Never for The Game with P.' }],
        ['a blocked game', { unsupportedGame: 'Not read: The Game is blocked in Settings.' }],
        [
            'a plugin whose read failed',
            {
                readingStopped: {
                    gameId: 'zelda-ish',
                    plugin: 'P',
                    game: 'G',
                    problemId: 4,
                    next: { kind: 'soon' },
                },
            },
        ],
    ] as const)(
        'FIRSTRUN-27: with a game running that is not read (%s) the body does not list the steps to start a game',
        (_why, link) => {
            const s = shell({ ...NO_GAME, ...link });
            expect(s.r.container.querySelector('main.no-game-steps .no-game-questions')).toBeNull();
            expect(s.text()).not.toContain("Start a game and it'll appear here");
            expect(
                shell(NO_GAME).r.container.querySelector('main.no-game-steps .no-game-questions'),
            ).not.toBeNull();
        },
    );

    it('SHELL-85: a game started without Mabel has the whole page under its line, and Show me how opens the steps there', () => {
        const unsupportedGame =
            'Launch The Game through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command%';
        const page = shell({ ...NO_GAME, unsupportedGame });
        expect(page.r.container.querySelector('.not-launched p')?.textContent).toBe(
            "The Game is running, but Mabel can't read it. Close it, then start it through Mabel.",
        );
        expect(page.text()).toContain('Ready when you are');
        expect(page.r.container.querySelector('.no-game-q-body')).toBeNull();
        page.r.click(page.r.button('Show me how'));
        expect(page.r.container.querySelector('.no-game-q-body')?.textContent).toContain(
            'From Steam',
        );
        /* a plugin that stopped reading, or a question about the game, still has its own words */
        const readingStopped = {
            gameId: 'g',
            plugin: 'P',
            game: 'G',
            problemId: 4,
            next: { kind: 'soon' as const },
        };
        for (const more of [{ readingStopped }, { consent: consentState({ prompts: [prompt()] }) }])
            expect(shell({ ...NO_GAME, unsupportedGame, ...more }).text()).not.toContain(
                'Ready when you are',
            );
    });

    it('SHELL-57: with no game live the Map is not an empty page: the body is the no-game page, and a streaming game or Settings has none', () => {
        const s = shell(NO_GAME);
        const body = s.r.container.querySelector('main.no-game-steps');
        expect(body?.textContent).toContain(
            "Ready when you areStart a game and it'll appear here.",
        );
        expect(body?.textContent).toContain('Is my game supported?');
        expect(body?.textContent).toContain('Still stuck?');
        /* the bar beside it names no last game and says nothing of starting one (SHELL-25) */
        expect(s.text()).not.toContain('Last played');
        expect(s.text()).not.toContain('No game streaming');
        const inSettings = shell({ ...NO_GAME, settingsOpen: true });
        expect(inSettings.r.container.querySelector('main.no-game-steps')).toBeNull();
        s.show(STREAMING);
        expect(s.r.container.querySelector('main.no-game-steps')).toBeNull();
    });

    it('SHELL-33: a found game in an unchecked version is said in the body, in place of the empty Map, and on Settings only as the line under the bar', () => {
        const unsupportedVersion = {
            game: 'Ship of Harkinian',
            works: ['9.1.2'],
            supportUrl: 'https://github.com/mabelguide/mabelguide-shipofharkinian/issues',
            buildId: 'abc',
        };
        const s = shell({ ...NO_GAME, unsupportedVersion });
        const body = s.r.container.querySelector('main.unsupported-version');
        expect(body?.textContent).toContain(
            "We found Ship of Harkinian, but this version isn't supported yet.",
        );
        expect(body?.textContent).toContain('Works with: 9.1.2');
        /* said once: the developer's line is not shown, and the sentence is not under the bar too */
        expect(s.text()).not.toContain('soh.elf (buildId');
        /* the one screen in the body: the steps wait while a known game's version is said (SHELL-57) */
        expect(s.r.container.querySelector('main.no-game-steps')).toBeNull();
        expect(s.r.container.querySelectorAll('.unsupported-game')).toHaveLength(0);
        expect(s.text()).not.toContain('Ready when you are');

        /* Settings in front: the body is Settings', so the sentence is the line under the bar */
        const inSettings = shell({ ...NO_GAME, unsupportedVersion, settingsOpen: true });
        expect(inSettings.r.container.querySelector('main.unsupported-version')).toBeNull();
        expect(inSettings.r.container.querySelector('.unsupported-game')?.textContent).toBe(
            "We found Ship of Harkinian, but this version isn't supported yet.",
        );
    });

    it("SHELL-33: while a game streams the notice isn't said, and its Map shows", () => {
        const unsupportedVersion = { game: 'G', works: [], supportUrl: null, buildId: null };
        const streaming = shell({ ...STREAMING, unsupportedVersion });
        expect(streaming.r.container.querySelector('.unsupported-version')).toBeNull();
        expect(streaming.r.container.querySelector('[data-testid="map-page"]')).not.toBeNull();
    });

    it.each([
        [
            { kind: 'soon' },
            'G is running',
            "Mabel can't read it yet, and is trying again. It'll appear here by itself.",
        ],
        [
            { kind: 'minutes', minutes: 4 },
            'G is running',
            "Mabel can't read it yet, and tries again in 4 minutes. It'll appear here by itself.",
        ],
        [
            { kind: 'over' },
            "Mabel can't read G",
            "Your game isn't affected. To try again, save and restart G.",
        ],
    ] as const)(
        'REPORTS-60: a game that runs and was never read (%o) has a page that says so, with Details, and no line under the tabs there or in Settings',
        (next, title, words) => {
            const readingStopped = {
                gameId: 'zelda-ish',
                plugin: 'P',
                game: 'G',
                problemId: 4,
                next,
            };
            const s = shell({ ...NO_GAME, readingStopped });
            const page = s.r.container.querySelector('main.no-game-page');
            expect(page?.querySelector('h2')?.textContent).toBe(title);
            expect(page?.querySelector('.no-game-sub')?.textContent).toBe(words);
            expect(s.r.container.querySelector('.reading-stopped')).toBeNull();
            s.r.click([...(page?.querySelectorAll('button') ?? [])][0]);
            expect((model.current as AppModel).shell.openProblem).toHaveBeenCalledWith(4);
            /* its first state brings the game's own page */
            s.show(STREAMING);
            expect(s.r.container.querySelector('main.no-game-page')).toBeNull();
            s.r.unmount();
            /* the card says it there (SETTINGS-897) */
            const inSettings = shell({ ...NO_GAME, readingStopped, settingsOpen: true });
            expect(inSettings.r.container.querySelector('.reading-stopped')).toBeNull();
        },
    );

    it('REPORTS-25: the stopped line sits under the tabs on every page, Settings too, and Details opens the problem', () => {
        const readingStopped = {
            gameId: 'zelda-ish',
            plugin: 'P',
            game: 'G',
            problemId: 4,
            next: { kind: 'soon' as const },
        };
        for (const settingsOpen of [false, true]) {
            const s = shell({ ...STREAMING, readingStopped, settingsOpen });
            const line = s.r.container.querySelector<HTMLElement>('.reading-stopped');
            const tabs = s.r.container.querySelector('.fm-panel-tabs');
            const page = s.r.container.querySelector(
                settingsOpen ? '[data-testid="settings-page"]' : '[data-testid="map-page"]',
            );
            expect(line?.textContent).toBe(
                "Mabel lost track of G. Your game isn't affected, and Mabel is trying again.Details",
            );
            /* after the tabs in the page's order, before the page itself */
            expect(tabs && line && tabs.compareDocumentPosition(line)).toBe(
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
            expect(page && line && line.compareDocumentPosition(page)).toBe(
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
            s.r.click([...(line?.querySelectorAll('button') ?? [])][0]);
            expect((model.current as AppModel).shell.openProblem).toHaveBeenCalledWith(4);
            s.r.unmount();
        }
    });

    it("SHELL-23: the last game's pack problems are not the message", () => {
        const s = shell({ ...NO_GAME, packError: 'bad pack' });
        expect(s.text()).not.toContain('bad pack');
        s.show({ ...STREAMING, packError: 'bad pack' });
        expect(s.text()).toContain('bad pack');
    });

    it('SHELL-24: every tab is disabled with no game live, Settings is not', () => {
        const s = shell(NO_GAME);
        expect(s.tabs().every(t => t.getAttribute('aria-disabled') === 'true')).toBe(true);
        expect(s.tabs().every(t => t.tabIndex === -1)).toBe(true);
        const cog = s.r.container.querySelector<HTMLElement>('.fm-topbar-cog');
        expect(cog?.hasAttribute('aria-disabled')).toBe(false);
        const open = (model.current as AppModel).openSettings;
        s.r.click(s.tabs()[2]);
        expect(open).not.toHaveBeenCalled();
        s.r.click(cog ?? undefined);
        expect(open).toHaveBeenCalled();
    });

    it('SHELL-27: Settings works as usual with no game live, Build maps included, over the stock theme', () => {
        const s = shell({ ...NO_GAME, settingsOpen: true });
        expect(s.r.container.querySelector('[data-testid="settings-page"]')).not.toBeNull();
        expect(s.r.button('Build maps')).toBeDefined();
        expect(colour()).toBe('');
        /* Settings is the body: the no-game page is not drawn under it */
        expect(s.text()).not.toContain('Ready when you are');
    });

    it('SHELL-27: a game that starts brings its theme and tabs back, and one that stops takes them away, with no reload', () => {
        const s = shell(NO_GAME);
        expect(colour()).toBe('');
        s.show(STREAMING);
        expect(colour()).toBe('#123456');
        expect(s.tabs().every(t => !t.hasAttribute('aria-disabled'))).toBe(true);
        expect(s.r.container.querySelector('[data-testid="map-page"]')).not.toBeNull();
        expect(s.text()).not.toContain('Ready when you are');
        s.show(NO_GAME);
        expect(colour()).toBe('');
        expect(s.text()).toContain('Ready when you are');
        expect(s.r.container.querySelector('[data-testid="map-page"]')).toBeNull();
    });

    it('SHELL-23: a checklist sheet shows while its game streams, never over Settings or the message with none live', () => {
        const sheet = (s: ReturnType<typeof shell>) =>
            s.r.container.querySelector('[data-testid="collect-sheet"]');
        expect(sheet(shell({ ...STREAMING, sheetOpen: true }))).not.toBeNull();
        for (const settingsOpen of [false, true]) {
            expect(sheet(shell({ ...NO_GAME, sheetOpen: true, settingsOpen }))).toBeNull();
        }
    });

    it("SHELL-26: a reconnect blip leaves the game on screen; a PC that stays unreachable doesn't", () => {
        const s = shell(STREAMING);
        s.show({ conn: 'offline', running: true });
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS - 1);
        });
        s.show({ conn: 'connecting', running: true });
        expect(colour()).toBe('#123456');
        expect(s.r.container.querySelector('[data-testid="map-page"]')).not.toBeNull();
        s.show(STREAMING);
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS * 2);
        });
        expect(colour()).toBe('#123456');

        s.show({ conn: 'offline', running: true });
        act(() => {
            vi.advanceTimersByTime(LINK_GRACE_MS);
        });
        expect(colour()).toBe('');
        expect(s.text()).toContain("Can't reach Mabel on your PC");
        expect(s.tabs().every(t => t.getAttribute('aria-disabled') === 'true')).toBe(true);
    });

    it('SHELL-25: before the first answer the screen claims nothing, in the stock theme', () => {
        const s = shell({ conn: 'connecting', running: false });
        expect(colour()).toBe('');
        expect(s.text()).not.toContain('Last played');
        expect(s.tabs().every(t => t.getAttribute('aria-disabled') === 'true')).toBe(true);
    });
});

/* PAIRING-59 (#259): the claim is the app's opening, whichever page it opens on */
describe('the first load claims from any page (PAIRING-59)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it.each([
        ['the home page (the Map)', STREAMING, 'map-page'],
        ['a page with no game live', NO_GAME, null],
        ['Settings', { ...STREAMING, settingsOpen: true }, 'settings-page'],
    ])('PAIRING-59: a first load of %s claims once', async (_name, link, testId) => {
        const calls = stubUnclaimedPc();
        model.current = modelFor(link);
        const r = render(<App />);
        await act(async () => {});
        /* the page is there when the row names one, and a row naming none shows none */
        const page =
            testId === null ? null : r.container.querySelector(`[data-testid="${testId}"]`);
        expect(page !== null).toBe(testId !== null);
        expect(calls.filter(c => c === 'POST /api/pairing/claim')).toHaveLength(1);
        /* a page change is not a new load: no second claim */
        model.current = modelFor({ ...link, settingsOpen: !link.settingsOpen });
        r.rerender(<App />);
        await act(async () => {});
        expect(calls.filter(c => c === 'POST /api/pairing/claim')).toHaveLength(1);
        r.unmount();
    });
});

/* FIRSTRUN-01 through the shell: what the App hands the empty page decides whether the button is there */
describe('the PC’s own page offers the Connect button (FIRSTRUN-01)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    function stubPc(asker: 'pc' | 'unpaired') {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                const body =
                    url === '/api/pairing'
                        ? asker === 'pc'
                            ? { asker: 'pc', devices: [], pending: [], main: 'pc' }
                            : { asker: 'unpaired', hasMain: true }
                        : url === '/api/connect-card'
                          ? { asked: false, problem: null }
                          : {
                                lan: false,
                                fixed: false,
                                link: null,
                                pcOs: 'windows',
                                here: asker === 'pc',
                                problem: null,
                            };
                return Promise.resolve(new Response(JSON.stringify(body)));
            }),
        );
    }

    it('FIRSTRUN-01: with no game the PC’s page shows the button, once the claim is answered', async () => {
        stubPc('pc');
        model.current = modelFor(NO_GAME);
        const r = render(<App />);
        await act(async () => {});
        const button = [...r.container.querySelectorAll('.no-game-steps button')].find(
            b => b.textContent === 'Connect a phone or tablet',
        );
        expect(button).toBeDefined();
        r.unmount();
    });

    it('FIRSTRUN-06: another device is shown no button', async () => {
        stubPc('unpaired');
        model.current = modelFor(NO_GAME);
        const r = render(<App />);
        await act(async () => {});
        expect(r.container.querySelector('.connect-card')).toBeNull();
        r.unmount();
    });
});

/* MAP-101 (#383): Inventory and Ref read the model's `mapsOlderBy` into their notice slot */
describe('CHAT-13: the app tells every page whether an AI is set up', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const keyed = {
        ...settingsForKind('anthropic', 'host'),
        apiKey: 'sk-x',
        tokensPerDay: 100000,
    };
    const asks = (c: HTMLElement) =>
        [...c.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Ask Guide');

    it('draws Missions\u2019 Ask Guide with an AI set up, and none with no AI', () => {
        model.current = modelFor({ ...STREAMING, panel: 'missions', llm: keyed, chatTab: true });
        const withAi = render(<App />);
        expect(asks(withAi.container)).toHaveLength(1);
        withAi.unmount();
        model.current = modelFor({ ...STREAMING, panel: 'missions' });
        const without = render(<App />);
        expect(without.container.textContent).toContain('Escort the convoy');
        expect(asks(without.container)).toHaveLength(0);
        without.unmount();
    });

    it('SETTINGS-868: draws none with an AI set up and the Chat tab hidden', () => {
        model.current = modelFor({ ...STREAMING, panel: 'missions', llm: keyed });
        const r = render(<App />);
        expect(r.container.textContent).toContain('Escort the convoy');
        expect(asks(r.container)).toHaveLength(0);
        r.unmount();
    });

    it('draws none for a key whose usage limit is missing, where Chat itself would stop', () => {
        model.current = modelFor({
            ...STREAMING,
            panel: 'missions',
            llm: { ...keyed, tokensPerDay: undefined },
        });
        const r = render(<App />);
        expect(asks(r.container)).toHaveLength(0);
        r.unmount();
    });
});

describe('the rebuild notice on Inventory and Ref (MAP-101)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it.each(['inventory', 'reference'] as const)(
        'MAP-101: %s says the maps are older once and its link opens the plugin',
        panel => {
            const m = modelFor({ ...STREAMING, panel, olderBy: 'plugin-a' });
            model.current = m;
            const r = render(<App />);
            const lines = [...r.container.querySelectorAll('p')].filter(p =>
                (p.textContent ?? '').includes('older version'),
            );
            expect(lines).toHaveLength(1);
            const link = [...r.container.querySelectorAll('button')].find(b =>
                (b.textContent ?? '').includes('Rebuild in the cog'),
            );
            r.click(link);
            expect(m.shell.openGame).toHaveBeenCalledExactlyOnceWith('zelda-ish');
            r.unmount();
        },
    );

    it.each(['inventory', 'reference'] as const)(
        'MAP-101: %s says nothing when the maps are current',
        panel => {
            model.current = modelFor({ ...STREAMING, panel, olderBy: null });
            const r = render(<App />);
            expect(r.container.textContent).not.toContain('older version');
            r.unmount();
        },
    );
});

describe('FIRSTRUN-16, 17: the first-run pop-ups through the shell, in order, and where they wait', () => {
    beforeEach(() => {
        document.head.innerHTML = '<meta name="theme-color" content="#stock">';
        spoiler.due = true;
        spoiler.mounts = 0;
    });
    afterEach(() => {
        spoiler.due = false;
        guideNow.open = null;
        guideNow.adding = false;
        vi.unstubAllGlobals();
    });
    /* the claim, the pairing read and the plugins each take a turn */
    const settle = async () => {
        for (let i = 0; i < 4; i++) await act(async () => new Promise(r => setTimeout(r, 0)));
    };
    /** the PC's answer on /api/pairing: its own page; or, for a first device (`firstDevice`), "no
     * primary device" until the claim, then a primary device */
    const pairingAnswer = (url: string, firstDevice: boolean) =>
        !firstDevice
            ? { asker: 'pc', devices: [], pending: [], main: 'pc' }
            : url === '/api/pairing/claim'
              ? { asker: 'primary', name: 'Phone', devices: [], pending: [] }
              : { asker: 'unpaired', hasMain: false };
    /** the PC; its plugins list is held until `release()` when `held` */
    function stubPc(
        over: {
            games?: boolean;
            held?: boolean;
            pairingHeld?: boolean;
            refuse?: boolean;
            fails?: boolean;
            /** the first device: the PC says "no primary device" until its claim, which is held */
            claimHeld?: boolean;
        } = {},
    ) {
        let release = () => {};
        const gate = new Promise<void>(resolve => (release = resolve));
        /* the whole pairing route, or only the claim for a first device */
        const held = (url: string) =>
            over.claimHeld
                ? url === '/api/pairing/claim'
                : over.pairingHeld === true && url.startsWith('/api/pairing');
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init?: RequestInit) => {
                if (init?.method === 'POST' && over.refuse)
                    return new Response(JSON.stringify({ error: 'no' }), { status: 500 });
                if (url === '/api/plugins' && over.fails)
                    return new Response('{}', { status: 500 });
                if (url === '/api/plugins' && over.held) await gate;
                if (held(url)) await gate;
                const body = url.startsWith('/api/pairing')
                    ? pairingAnswer(url, over.claimHeld === true)
                    : url === '/api/plugins'
                      ? questionData(
                            questionPlugin({
                                games:
                                    over.games === false ? [] : [questionGame({ id: 'zelda-ish' })],
                            }),
                        )
                      : url === '/api/connect-card'
                        ? { asked: false, problem: null }
                        : {
                              lan: false,
                              fixed: false,
                              link: null,
                              pcOs: 'windows',
                              here: true,
                              problem: null,
                          };
                return new Response(JSON.stringify(body));
            }),
        );
        return release;
    }
    const asking = consentState({
        prompts: [prompt({ game: { id: 'zelda-ish', name: 'The Game' } })],
    });
    function shell(link: Link, consent = asking) {
        const withConsent = (l: Link) => {
            const m = modelFor(l);
            return {
                ...m,
                pack: { ...m.pack, buildsAssets: true },
                live: { ...m.live, consent },
            } as AppModel;
        };
        model.current = withConsent(link);
        const r = render(<App />);
        return {
            r,
            show: (l: Link, c = consent) => {
                const m = modelFor(l);
                model.current = {
                    ...m,
                    pack: { ...m.pack, buildsAssets: true },
                    live: { ...m.live, consent: c },
                } as AppModel;
                r.rerender(<App />);
            },
        };
    }
    const dialogs = () =>
        [...document.body.querySelectorAll('[role="dialog"]')].map(
            d => d.getAttribute('aria-label') ?? d.querySelector('h2')?.textContent,
        );
    const spoilerUp = (r: { container: HTMLElement }) =>
        r.container.querySelector('[data-testid="spoiler-question"]') !== null;

    it('FIRSTRUN-17: read first, then build, then spoilers: one pop-up at a time, none of them between the other two', async () => {
        stubPc();
        const s = shell(STREAMING);
        await settle();
        expect(dialogs()).toEqual(['Read The Game?']);
        expect(spoilerUp(s.r)).toBe(false);
        s.show(STREAMING, consentState());
        await settle();
        expect(dialogs()).toEqual(['Build the maps for Ocarina of Time?']);
        expect(spoilerUp(s.r)).toBe(false);
    });

    it('FIRSTRUN-17: the spoiler question waits until the PC has said there is no build question, and nothing waits for it', async () => {
        const release = stubPc({ games: false, held: true });
        const s = shell(STREAMING, consentState());
        await settle();
        /* the PC has not yet said whether it asks to build */
        expect(dialogs()).toEqual([]);
        expect(spoilerUp(s.r)).toBe(false);
        release();
        await settle();
        expect(spoilerUp(s.r)).toBe(true);
        s.show(STREAMING, asking);
        await settle();
        expect(dialogs()).toEqual(['Read The Game?']);
        expect(spoilerUp(s.r)).toBe(false);
    });

    it('FIRSTRUN-19: a screen that may not answer is shown the read question as the banner’s line, never a pop-up it cannot close', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    new Response(
                        JSON.stringify(
                            url.startsWith('/api/pairing')
                                ? { asker: 'unpaired', hasMain: true }
                                : url === '/api/plugins'
                                  ? questionData(
                                        questionPlugin({
                                            games: [questionGame({ id: 'zelda-ish' })],
                                        }),
                                    )
                                  : { asked: false, problem: null },
                        ),
                    ),
                ),
            ),
        );
        const readOnly = consentState({
            prompts: [prompt({ game: { id: 'zelda-ish', name: 'The Game' }, canAnswer: false })],
        });
        const s = shell(STREAMING, readOnly);
        await settle();
        expect(dialogs()).toEqual([]);
        expect(s.r.text()).toContain('waits for your answer');
        s.show(STREAMING, consentState());
        await settle();
        expect(dialogs()).toEqual([]);
    });

    it('FIRSTRUN-22: after Allow, until the game’s first data, the page says it waits for the game, not that none streams', async () => {
        stubPc();
        const reading = consentState({
            reading: [
                { game: { id: 'zelda-ish', name: 'The Game' }, plugin: { id: 'soh', name: 'SoH' } },
            ],
        });
        const s = shell(NO_GAME, reading);
        await settle();
        expect(s.r.text()).toContain('Waiting for The Game…');
        expect(s.r.text()).not.toContain('Ready when you are');
        expect(s.r.text()).not.toContain('Is my game supported?');
        s.show(NO_GAME, consentState());
        await settle();
        expect(s.r.text()).toContain('Ready when you are');
        expect(s.r.text()).not.toContain('Waiting for');
        s.show(STREAMING, reading);
        await settle();
        expect(s.r.text()).not.toContain('Waiting for');
    });

    it('FIRSTRUN-20: the spoiler question waits on Settings, Chat and a guide too, and comes after the build question when the Map returns', async () => {
        stubPc();
        const settings = shell({ ...STREAMING, settingsOpen: true }, consentState());
        await settle();
        expect(spoilerUp(settings.r)).toBe(false);
        expect(dialogs()).toEqual([]);
        settings.show(STREAMING, consentState());
        await settle();
        expect(dialogs()).toEqual(['Build the maps for Ocarina of Time?']);
        expect(spoilerUp(settings.r)).toBe(false);
        settings.r.unmount();
        const chat = shell({ ...STREAMING, panel: 'chat' }, consentState());
        await settle();
        expect(spoilerUp(chat.r)).toBe(false);
        /* a page with something on it, as Settings has: never a tab bar over nothing */
        expect(chat.r.container.querySelector('[data-testid=chat-page]')).not.toBeNull();
        expect(spoiler.mounts).toBe(0);
    });

    it('FIRSTRUN-21: the spoiler question is never drawn, not for a frame, before the build question; with no build question it follows at once', async () => {
        stubPc();
        shell(STREAMING, consentState());
        await settle();
        expect(dialogs()).toEqual(['Build the maps for Ocarina of Time?']);
        expect(spoiler.mounts).toBe(0);
    });

    it('FIRSTRUN-21: once the PC has said who this page is, the spoiler question is drawn at once, long before its time is up', async () => {
        const release = stubPc({ games: false, pairingHeld: true });
        const s = shell(STREAMING, consentState());
        await settle();
        expect(spoilerUp(s.r)).toBe(false);
        release();
        await settle();
        expect(spoilerUp(s.r)).toBe(true);
    });

    it('FIRSTRUN-102: the first device is not drawn the spoiler question between the PC’s first answer and its own claim’s: the build question comes first', async () => {
        const release = stubPc({ claimHeld: true });
        const s = shell(STREAMING, consentState());
        await settle();
        /* the PC has said "no primary device", and the claim is on its way */
        expect(spoilerUp(s.r)).toBe(false);
        expect(spoiler.mounts).toBe(0);
        release();
        await settle();
        expect(dialogs()).toEqual(['Build the maps for Ocarina of Time?']);
        expect(spoiler.mounts).toBe(0);
    });

    it('FIRSTRUN-21: while the PC has not said who this page is, the spoiler question waits, and gives up waiting only after a stated time', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const release = stubPc({ games: false, pairingHeld: true });
        const s = shell(STREAMING, consentState());
        await act(async () => {});
        expect(spoilerUp(s.r)).toBe(false);
        expect(spoiler.mounts).toBe(0);
        act(() => {
            vi.advanceTimersByTime(SPOILER_WAIT_MS - 1);
        });
        expect(spoilerUp(s.r)).toBe(false);
        act(() => {
            vi.advanceTimersByTime(2);
        });
        /* a PC that never says: the question is asked all the same, never a blank page */
        expect(spoilerUp(s.r)).toBe(true);
        release();
        vi.useRealTimers();
    });

    it('FIRSTRUN-21: the time the spoiler question waits runs only while the Map is in front, so a player back from Settings is not asked before the PC has been waited for', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const release = stubPc({ games: false, pairingHeld: true });
        const s = shell({ ...STREAMING, panel: 'chat' }, consentState());
        await act(async () => {});
        act(() => {
            vi.advanceTimersByTime(SPOILER_WAIT_MS * 3);
        });
        expect(spoilerUp(s.r)).toBe(false);
        s.show(STREAMING, consentState());
        /* the same render it is back: still waiting, the time starts now */
        expect(spoilerUp(s.r)).toBe(false);
        act(() => {
            vi.advanceTimersByTime(SPOILER_WAIT_MS - 1);
        });
        expect(spoilerUp(s.r)).toBe(false);
        act(() => {
            vi.advanceTimersByTime(2);
        });
        expect(spoilerUp(s.r)).toBe(true);
        release();
        vi.useRealTimers();
    });

    it('FIRSTRUN-12, 21: a Not now the PC refused, then Close: the spoiler question is asked, never a blank page', async () => {
        stubPc({ refuse: true });
        const s = shell(STREAMING, consentState());
        await settle();
        expect(dialogs()).toEqual(['Build the maps for Ocarina of Time?']);
        await settle();
        const notNow = [...document.querySelectorAll('button')].find(
            b => b.textContent === 'Not now',
        );
        await act(async () => new Promise(r => setTimeout(r, 700)));
        act(() => notNow?.click());
        await settle();
        const close = [...document.querySelectorAll('button')].find(b => b.textContent === 'Close');
        expect(close).toBeDefined();
        act(() => close?.click());
        expect(dialogs()).toEqual([]);
        expect(spoilerUp(s.r)).toBe(true);
    });

    it('FIRSTRUN-12: a build question put away with Close comes back when the player has been to Settings and returns', async () => {
        stubPc({ refuse: true });
        const s = shell(STREAMING, consentState());
        await settle();
        const notNow = [...document.querySelectorAll('button')].find(
            b => b.textContent === 'Not now',
        );
        await act(async () => new Promise(r => setTimeout(r, 700)));
        act(() => notNow?.click());
        await settle();
        const close = [...document.querySelectorAll('button')].find(b => b.textContent === 'Close');
        act(() => close?.click());
        expect(dialogs()).toEqual([]);
        s.show({ ...STREAMING, settingsOpen: true }, consentState());
        await settle();
        s.show(STREAMING, consentState());
        await settle();
        expect(dialogs()).toEqual(['Build the maps for Ocarina of Time?']);
    });

    it('FIRSTRUN-21: a request for the plugins that fails is not the PC having said: the spoiler question waits out its time, and is then asked all the same', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        stubPc({ fails: true });
        const s = shell(STREAMING, consentState());
        /* the request fails and its error is stored before anything is read */
        for (let i = 0; i < 6; i++) await act(async () => {});
        expect(spoilerUp(s.r)).toBe(false);
        expect(spoiler.mounts).toBe(0);
        act(() => {
            vi.advanceTimersByTime(SPOILER_WAIT_MS + 1);
        });
        expect(spoilerUp(s.r)).toBe(true);
        vi.useRealTimers();
    });

    it('FIRSTRUN-17, 20: with a guide in front, or the add-a-guide pop-up up, none of the three is drawn; the read question returns when it is gone', async () => {
        stubPc();
        guideNow.open = 'g1';
        const inGuide = shell(STREAMING);
        await settle();
        expect(dialogs()).toEqual([]);
        expect(spoilerUp(inGuide.r)).toBe(false);
        inGuide.r.unmount();
        guideNow.open = null;
        guideNow.adding = true;
        const adding = shell(STREAMING);
        await settle();
        expect(dialogs()).toEqual([]);
        expect(spoilerUp(adding.r)).toBe(false);
        guideNow.adding = false;
        adding.show(STREAMING);
        await settle();
        expect(dialogs()).toEqual(['Read The Game?']);
    });

    it('GUIDES-22: the guides are handed the Chat message not sent yet, to keep over a load', async () => {
        stubPc();
        shell(STREAMING);
        await settle();
        expect(guideNow.draft).toBe('where do I');
    });

    it('GUIDES-20: a guide asked for comes in front of Settings; with none asked for Settings stays', async () => {
        stubPc();
        const closes = () => vi.mocked(model.current?.shell.setShowGlobalSettings);
        shell({ ...STREAMING, settingsOpen: true });
        await settle();
        expect(closes()).not.toHaveBeenCalled();
        guideNow.openId = 'g1';
        try {
            shell({ ...STREAMING, settingsOpen: true });
            await settle();
            expect(closes()).toHaveBeenCalledWith(false);
        } finally {
            guideNow.openId = null;
        }
    });

    it('FIRSTRUN-16: the read pop-up is up over the Map, not over Settings or Chat, where the banner’s line is the way on', async () => {
        stubPc();
        const over = shell(STREAMING);
        await settle();
        expect(dialogs()).toEqual(['Read The Game?']);
        over.r.unmount();
        const settings = shell({ ...STREAMING, settingsOpen: true });
        await settle();
        expect(dialogs()).toEqual([]);
        expect(settings.r.text()).toContain('waits for your answer');
        settings.r.unmount();
        const chat = shell({ ...STREAMING, panel: 'chat' });
        await settle();
        expect(dialogs()).toEqual([]);
        chat.r.unmount();
    });
});

describe("ITEMS-94: the app hands a name's ask to the Ref page (the real wiring)", () => {
    const NOTES = {
        bat: { name: 'Bat', hp: 2, seenWhen: { flag: 'bat' } },
        ghoul: { name: 'Ghoul', hp: 9, seenWhen: { flag: 'ghoul' } },
    };
    function refWith(enemyFocus: { key: string; seq: number } | null) {
        const base = modelFor({ conn: 'live', running: true, panel: 'reference' });
        const pack = base.pack as unknown as { catalogue: Record<string, unknown> };
        model.current = {
            ...base,
            pack: {
                ...pack,
                catalogue: {
                    ...pack.catalogue,
                    actorNotes: { file: 'e.json', reference: { id: 'foes', title: 'Foes' } },
                },
            },
            prefs: { ...base.prefs, refOpen: { 'undefined:foes': true } },
            gameState: state({ flags: { bat: true, ghoul: true } }),
            actorNotes: NOTES,
            actorNotesProblem: null,
            localAssets: { ...base.localAssets, actors: new Set<string>() },
            enemyFocus,
            showEnemy: vi.fn(),
        } as unknown as AppModel;
        return render(<App />);
    }
    const open = (r: ReturnType<typeof render>) =>
        [...r.container.querySelectorAll('.actor-entry.is-open .guide-entry-title')].map(
            e => e.textContent,
        );

    it('ITEMS-94: the enemy the model says was asked for is open on the Ref page', () => {
        expect(open(refWith({ key: 'ghoul', seq: 1 }))).toEqual(['Ghoul']);
    });

    it('ITEMS-94: with no ask, none is open', () => {
        expect(open(refWith(null))).toEqual([]);
    });
});

describe('PAIRING-72: the door in front of the app (the real wiring)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    function pcThatAnswers(view: () => unknown) {
        const calls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                calls.push(`${init?.method ?? 'GET'} ${url}`);
                return Promise.resolve(new Response(JSON.stringify(view())));
            }),
        );
        return calls;
    }
    const gets = (calls: string[]) => calls.filter(c => c === 'GET /api/pairing').length;

    it('PAIRING-72: an unpaired answer shows the unpaired page and no app: no bar, no tabs, no Settings, and no request but /api/pairing', async () => {
        model.current = modelFor(STREAMING);
        const calls = pcThatAnswers(() => ({ asker: 'unpaired', hasMain: true }));
        const r = render(<GatedApp />);
        await act(async () => {});
        expect(r.text()).toContain(UNPAIRED_HEADING);
        expect(r.container.querySelector('.fm-shell')).toBeNull();
        expect(r.container.querySelector('.fm-panel-tabs')).toBeNull();
        expect(r.text()).not.toContain('The Game');
        expect(calls).toEqual(['GET /api/pairing']);
    });

    it('PAIRING-70: a paired device on a page served the strict policy loads it again once, through the real shell', async () => {
        sessionStorage.clear();
        const meta = document.createElement('meta');
        meta.name = 'mabel-policy';
        meta.content = 'strict';
        document.head.append(meta);
        const reload = vi.fn();
        const real = window.location;
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...real, reload },
        });
        try {
            model.current = modelFor(STREAMING);
            pcThatAnswers(() => ({ asker: 'paired', name: 'iPad', hasMain: true }));
            render(<GatedApp />);
            await act(async () => {});
            expect(reload).toHaveBeenCalledTimes(1);
        } finally {
            Object.defineProperty(window, 'location', { configurable: true, value: real });
            meta.remove();
            sessionStorage.clear();
        }
    });

    it('PAIRING-72: a device removed under an open paired page: its socket closes, it asks /api/pairing, finds unpaired, and shows the page with none of the old state', async () => {
        let view: unknown = { asker: 'paired', name: 'iPad', hasMain: true };
        const calls = pcThatAnswers(() => view);
        model.current = modelFor(STREAMING);
        const r = render(<GatedApp />);
        await act(async () => {});
        expect(r.container.querySelector('.fm-shell')).not.toBeNull();
        expect(r.container.querySelector('[data-testid="map-page"]')).not.toBeNull();
        /* Remove: the PC forgets the device and closes its socket */
        view = { asker: 'unpaired', hasMain: true };
        const before = gets(calls);
        model.current = modelFor({ ...STREAMING, conn: 'offline' });
        r.rerender(<GatedApp />);
        await act(async () => {});
        expect(gets(calls)).toBeGreaterThan(before);
        expect(r.text()).toContain(UNPAIRED_HEADING);
        expect(r.container.querySelector('.fm-shell')).toBeNull();
        expect(r.container.querySelector('[data-testid="map-page"]')).toBeNull();
        expect(calls.filter(c => c.startsWith('POST /api/pairing'))).toEqual([]);
    });

    it('PAIRING-72: a factory reset under an open paired page shows the reset page and sends no claim', async () => {
        let view: unknown = { asker: 'paired', name: 'iPad', hasMain: true };
        const calls = pcThatAnswers(() => view);
        model.current = modelFor(STREAMING);
        const r = render(<GatedApp />);
        await act(async () => {});
        view = { asker: 'unpaired', hasMain: false };
        model.current = modelFor({ ...STREAMING, conn: 'offline' });
        r.rerender(<GatedApp />);
        await act(async () => {});
        expect(r.text()).toContain('Mabel was reset.');
        expect(r.container.querySelector('.fm-shell')).toBeNull();
        expect(calls.filter(c => c.startsWith('POST /api/pairing'))).toEqual([]);
    });
});

describe('SHELL-70: no offer to move to the .local name inside the app', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('SHELL-70: a device paired at an IP address is never offered the move, and the app asks for no names', async () => {
        localStorage.clear();
        const real = window.location;
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...real, protocol: 'https:', hostname: '192.168.1.20', port: '4310' },
        });
        const calls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                calls.push(url);
                return Promise.resolve(
                    new Response(
                        JSON.stringify(
                            url === '/api/hostnames'
                                ? { names: ['n64mini.local'] }
                                : { asker: 'paired', name: 'iPad', hasMain: true },
                        ),
                    ),
                );
            }),
        );
        try {
            model.current = modelFor(STREAMING);
            const r = render(<GatedApp />);
            await act(async () => {});
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5000);
            });
            expect(r.container.querySelector('.fm-panel-tabs')).not.toBeNull();
            expect(r.container.querySelector('.host-switch-toast')).toBeNull();
            expect(r.text()).not.toContain('.local');
            expect(calls).not.toContain('/api/hostnames');
            r.unmount();
        } finally {
            Object.defineProperty(window, 'location', { configurable: true, value: real });
            localStorage.clear();
        }
    });
});

describe('what is drawn for the page in front', () => {
    const version = { game: 'A game', works: [], supportUrl: null, buildId: null };
    const nothing = {
        page: null,
        unsupportedVersion: null,
        readingStopped: null,
        spoilerAnswerDue: false,
    };
    const stopped = {
        gameId: 'g',
        plugin: 'P',
        game: 'G',
        problemId: null,
        next: { kind: 'soon' as const },
    };
    it.each([
        [
            'no page, a version not supported',
            { unsupportedVersion: version },
            'unsupported-version',
        ],
        ['no page', {}, 'no-game'],
        ['no page, a game never read', { readingStopped: stopped }, 'not-read-yet'],
        ['the Map, its reading stopped', { page: 'map', readingStopped: stopped }, 'panel'],
        ['no page, spoilers unanswered', { spoilerAnswerDue: true }, 'no-game'],
        ['Settings', { page: 'settings' }, 'settings'],
        ['Settings, spoilers unanswered', { page: 'settings', spoilerAnswerDue: true }, 'settings'],
        ['a guide', { page: 'guide:g1' }, 'guide'],
        ['a guide, spoilers unanswered', { page: 'guide:g1', spoilerAnswerDue: true }, 'guide'],
        [
            'Chat, spoilers unanswered',
            { page: 'chat', spoilerAnswerDue: true },
            'chat-before-spoiler-answer',
        ],
        [
            'the Map, spoilers unanswered',
            { page: 'map', spoilerAnswerDue: true },
            'blank-before-spoiler-answer',
        ],
        ['the Map, a version not supported', { page: 'map', unsupportedVersion: version }, 'panel'],
        ['Chat', { page: 'chat' }, 'panel'],
    ] as const)('%s', (_name, now, kind) => {
        expect(appModule.screenFor({ ...nothing, ...now }).kind).toBe(kind);
    });

    it('carries the version to say and the panel to draw', () => {
        expect(appModule.screenFor({ ...nothing, unsupportedVersion: version })).toEqual({
            kind: 'unsupported-version',
            version,
        });
        expect(appModule.screenFor({ ...nothing, page: 'missions' })).toEqual({
            kind: 'panel',
            panel: 'missions',
        });
    });
});

describe('SETTINGS-790: the Connect card’s Add a device', () => {
    it('SETTINGS-790: opens Settings at Share with another device and makes the code there', () => {
        const calls: string[] = [];
        const open = vi.fn((page?: string) => void calls.push(`open ${page}`));
        addDeviceIn(open, () => void calls.push('add'))();
        expect(calls).toEqual(['open share', 'add']);
    });
});
