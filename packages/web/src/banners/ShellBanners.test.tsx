import { act } from 'react';
import type { PairingView } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuildAskedProvider } from '../panels/BuildQuestionSlot.js';
import { CardAskProvider } from '../panels/ConnectCard.js';
import { questionData, questionPlugin } from '../testing/buildQuestion.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import { readQuestionKey } from '../panels/readQuestionRules.js';
import type { ConsentState } from '../session/consent-messages.js';
import { render } from '../testing/render.js';
import { ShellBanners } from './ShellBanners.js';

const LAUNCH = "Launch Majora's Mask through Mabel to read it: set its launch options";
const OTHER = 'Launch Doom through Mabel to read it: set its launch options';

function shell(
    consent: ConsentState | null,
    unsupportedGame: string | null = null,
    over: Record<string, unknown> = {},
    where: {
        stream?: 'streaming' | 'not-streaming';
        mayChange?: boolean;
        hold?: boolean;
        readAway?: string;
    } = {},
) {
    const openPlugin = vi.fn();
    const m = {
        live: {
            consent,
            unsupportedGame,
            isGameRunning: false,
            connStatus: 'live',
            pageIsStale: false,
            readingStopped: null,
            gameId: null,
        },
        shell: { openPlugin, openProblem: vi.fn() },
        pairingLink: { refused: null, dismiss: vi.fn() },
        packLoad: { error: null, pack: null, loading: false },
        assetProblems: [],
        ...over,
    } as unknown as AppModel;
    return {
        openPlugin,
        r: render(
            <ShellBanners
                m={m}
                stream={where.stream ?? 'not-streaming'}
                lastPlayed={null}
                mayChange={where.mayChange ?? true}
                pairing={undefined}
                hold={where.hold ?? false}
                readAway={where.readAway ?? null}
                onReadAway={vi.fn()}
            />,
        ),
    };
}

describe('the shell banners with the first-time read prompt', () => {
    it('FIRSTRUN-18: a first-time prompt a screen may not answer shows under the bar, with the link to its card', () => {
        const { r, openPlugin } = shell(consentState({ prompts: [prompt({ canAnswer: false })] }));
        expect(r.text()).toContain(
            "Not read: Majora's Mask waits for your answer on what Ship of Harkinian may read.",
        );
        r.click(r.button('Settings → Ship of Harkinian'));
        expect(openPlugin).toHaveBeenCalledWith('soh');
    });

    it('FIRSTRUN-16, 18: for a screen that may answer it is the pop-up, and the banner line is not drawn beside it', () => {
        const { r } = shell(consentState({ prompts: [prompt()] }));
        expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
            "Read Majora's Mask?",
        );
        expect(r.text()).not.toContain('waits for your answer');
    });

    it('FIRSTRUN-16, 18: a question put away after a failing answer is the banner line and link again', () => {
        const asking = prompt();
        const { r } = shell(
            consentState({ prompts: [asking] }),
            null,
            {},
            {
                readAway: readQuestionKey(asking),
            },
        );
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
        expect(r.text()).toContain('waits for your answer');
    });

    it('FIRSTRUN-17, 18: where the pop-up waits (another page has the screen) the banner line and link stay', () => {
        const { r } = shell(consentState({ prompts: [prompt()] }), null, {}, { hold: true });
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
        expect(r.text()).toContain('waits for your answer');
    });

    it("SETTINGS-115: a paused game, with no state of its own, replaces its own launch line by name, not another game's", () => {
        const paused = consentState({ paused: [pausedEntry()] });
        expect(shell(paused, LAUNCH).r.text()).not.toContain('Launch');
        expect(shell(paused, OTHER).r.text()).toContain(OTHER);
    });
});

describe('the shell banners with no game live (SHELL-25, SHELL-60, SHELL-61)', () => {
    /* the bar no longer says it (SHELL-25): the page's body does, and App.test holds when it is drawn */
    const NO_GAME = 'No game streaming.';
    const said = (consent: ConsentState | null) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))),
        );
        const text = shell(consent).r.text();
        vi.unstubAllGlobals();
        return text;
    };

    it('SHELL-25: whatever is asked, the bar has no "No game streaming" line and no setup link', () => {
        for (const consent of [
            null,
            consentState({ prompts: [prompt()] }),
            consentState({ prompts: [prompt({ kind: 'update' })] }),
        ]) {
            const text = said(consent);
            expect(text).not.toContain(NO_GAME);
            expect(text).not.toContain('How to set up Mabel');
        }
    });
});

describe('the shell banners with the rebuild strip', () => {
    it('SHELL-53: the strip sits among the banners in the page flow, beside the others and not over them', () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))),
        );
        const { r } = shell(
            null,
            null,
            {
                gameId: 'cv',
                pack: { title: 'Castlevania', buildsAssets: true },
                mapsOlderBy: 'plug',
                mapsOlderVersion: '0.3.0',
                pairingLink: { refused: 'Not paired.', dismiss: vi.fn() },
            },
            { stream: 'streaming' },
        );
        const strip = r.container.querySelector('.rebuild-strip');
        expect(strip).not.toBeNull();
        expect(strip?.parentElement).toBe(
            r.container.querySelector('.pairing-refused')?.parentElement,
        );
        expect(strip?.closest('.maps-build-toast')).toBeNull();
        vi.unstubAllGlobals();
    });
});

/* the shell itself shows "Build the maps for <game>?" (FIRSTRUN-10): drop its slot from
 * ShellBanners and these fail, where the pieces' own tests would still pass */
describe('the shell banners with the build question', () => {
    afterEach(() => vi.unstubAllGlobals());
    const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
    const pcAnswering = (tray: boolean) =>
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    Response.json(
                        url === '/api/connect-card'
                            ? { asked: tray, problem: null }
                            : url === '/api/network'
                              ? { lan: false, port: 4310, secure: false }
                              : questionData(questionPlugin()),
                    ),
                ),
            ),
        );
    const game = {
        gameId: 'oot',
        gameState: {},
        pack: { buildsAssets: true },
        live: {
            consent: null,
            unsupportedGame: null,
            isGameRunning: true,
            connStatus: 'live',
            pageIsStale: false,
            readingStopped: null,
            screensAway: 0,
        },
        shell: { openPlugin: vi.fn(), openProblem: vi.fn() },
        pairingLink: { refused: null, dismiss: vi.fn() },
        packLoad: { error: null, pack: null, loading: false },
        assetProblems: [],
    } as unknown as AppModel;
    const pc: PairingView = { asker: 'pc', devices: [], pending: [], main: 'pc' };
    const banners = (
        over: { mayChange?: boolean; hold?: boolean; consent?: ConsentState } = {},
    ) => (
        <CardAskProvider>
            <BuildAskedProvider>
                <ShellBanners
                    m={
                        over.consent
                            ? { ...game, live: { ...game.live, consent: over.consent } }
                            : game
                    }
                    stream="streaming"
                    lastPlayed={null}
                    mayChange={over.mayChange ?? true}
                    pairing={pc}
                    hold={over.hold ?? false}
                    readAway={null}
                    onReadAway={vi.fn()}
                />
            </BuildAskedProvider>
        </CardAskProvider>
    );
    const asked = () => document.body.querySelector('.build-question h2')?.textContent;

    it('FIRSTRUN-10: a game being read with no maps is asked, by the shell, in a pop-up', async () => {
        pcAnswering(false);
        render(banners());
        await settle();
        expect(asked()).toBe('Build the maps for Ocarina of Time?');
    });

    it('FIRSTRUN-10: it waits while Settings, Chat, a guide or another pop-up has the page, and a page that may not answer gets no pop-up', async () => {
        pcAnswering(false);
        render(banners({ hold: true }));
        await settle();
        expect(asked()).toBeUndefined();
        render(banners({ mayChange: false }));
        await settle();
        expect(asked()).toBeUndefined();
    });

    it('FIRSTRUN-10: never two pop-ups at once: the tray’s Connect card is not opened beneath the question', async () => {
        pcAnswering(true);
        const r = render(banners());
        await settle();
        expect(asked()).toBe('Build the maps for Ocarina of Time?');
        expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(1);
        expect(r.container.querySelector('.connect-modal')).toBeNull();
    });

    it('FIRSTRUN-17: never two at once, read first: another game’s read question is up alone, and the build question follows its answer', async () => {
        pcAnswering(false);
        const r = render(banners({ consent: consentState({ prompts: [prompt()] }) }));
        await settle();
        const dialogs = () => [...document.body.querySelectorAll('[role="dialog"]')];
        expect(dialogs().map(d => d.getAttribute('aria-label'))).toEqual(["Read Majora's Mask?"]);
        expect(asked()).toBeUndefined();
        r.rerender(banners({ consent: consentState() }));
        await settle();
        expect(asked()).toBe('Build the maps for Ocarina of Time?');
        expect(dialogs()).toHaveLength(1);
    });

    it('FIRSTRUN-17: the tray’s Connect card waits beneath the read question too', async () => {
        pcAnswering(true);
        const r = render(banners({ consent: consentState({ prompts: [prompt()] }) }));
        await settle();
        expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(1);
        expect(r.container.querySelector('[data-connect-card]')).toBeNull();
    });

    it('FIRSTRUN-16, 17: while the read question is unanswered the build question stays down; the read question returns when the pop-up that held it closes', async () => {
        pcAnswering(false);
        const consent = consentState({ prompts: [prompt()] });
        const r = render(banners({ consent }));
        await settle();
        expect(asked()).toBeUndefined();
        r.rerender(banners({ consent, hold: true }));
        await settle();
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
        r.rerender(banners({ consent }));
        await settle();
        const dialogs = [...document.body.querySelectorAll('[role="dialog"]')];
        expect(dialogs.map(d => d.getAttribute('aria-label'))).toEqual(["Read Majora's Mask?"]);
    });
});
