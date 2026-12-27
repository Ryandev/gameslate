import { describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import type { ConsentState } from '../session/consent-messages.js';
import { render } from '../testing/render.js';
import { ShellBanners } from './ShellBanners.js';

const LAUNCH = "Launch Majora's Mask through GameSlate to read it: set its launch options";
const OTHER = 'Launch Doom through GameSlate to read it: set its launch options';

function shell(
    consent: ConsentState | null,
    unsupportedGame: string | null = null,
    over: Record<string, unknown> = {},
    stream: 'streaming' | 'not-streaming' = 'not-streaming',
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
            <ShellBanners m={m} stream={stream} lastPlayed={null} mayChange pairing={undefined} />,
        ),
    };
}

describe('the shell banners with the first-time read prompt', () => {
    it('SETTINGS-107: a first-time prompt shows under the bar on any page, with the link to its card', () => {
        const { r, openPlugin } = shell(consentState({ prompts: [prompt()] }));
        expect(r.text()).toContain(
            "Not read: Majora's Mask waits for your answer on what Ship of Harkinian may read.",
        );
        r.click(r.button('Settings → Ship of Harkinian'));
        expect(openPlugin).toHaveBeenCalledWith('soh');
    });

    it("SETTINGS-115: a paused game, with no state of its own, replaces its own launch line by name, not another game's", () => {
        const paused = consentState({ paused: [pausedEntry()] });
        expect(shell(paused, LAUNCH).r.text()).not.toContain('Launch');
        expect(shell(paused, OTHER).r.text()).toContain(OTHER);
    });
});

describe('the shell banners with no game live (SHELL-60, SHELL-61)', () => {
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

    it('SHELL-60: a first-time question for a running game replaces the no-game line', () => {
        expect(said(consentState({ prompts: [prompt()] }))).not.toContain(NO_GAME);
    });

    it('SHELL-61: with nothing asked, or only a plugin update’s question, the no-game line is said', () => {
        expect(said(null)).toContain(NO_GAME);
        expect(said(consentState({ prompts: [prompt({ kind: 'update' })] }))).toContain(NO_GAME);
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
            'streaming',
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
