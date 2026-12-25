import { describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import type { ConsentState } from '../session/consent-messages.js';
import { render } from '../testing/render.js';
import { ShellBanners } from './ShellBanners.js';

const LAUNCH = "Launch Majora's Mask through GameSlate to read it: set its launch options";
const OTHER = 'Launch Doom through GameSlate to read it: set its launch options';

function shell(consent: ConsentState | null, unsupportedGame: string | null = null) {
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
    } as unknown as AppModel;
    return {
        openPlugin,
        r: render(<ShellBanners m={m} stream="not-streaming" lastPlayed={null} mayChange />),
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
