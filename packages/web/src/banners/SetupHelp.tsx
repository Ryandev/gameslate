/* What the no-game page and Settings → Help both answer with, so neither says it its own way: how to
 * set up a game (SHELL-58, 59, 71, 76) and where to ask when stuck (SHELL-78). */
import { useState } from 'react';
import { DISCORD_URL } from '../settings/appConfig.js';
import { IconExternal } from '../icons.js';
import { CopyButton } from '../panels/CopyButton.js';
import { ProblemSheetFromPage } from '../panels/ProblemSheetFromPage.js';
import type { PcRead } from '../hooks/usePcOs.js';
import { useSetupAsk } from './SetupAsk.js';

/** Steam's launch options for a game Mabel reads (SHELL-71): the daemon's `STEAM_LAUNCH_OPTION`
 * and docs/install-linux-manual.md say the same, and tests/steam-launch-option.test.ts holds them. */
export const STEAM_LAUNCH_LINE = '~/.local/bin/mabel run -- %command%';

/* FIRSTRUN-31: where no Windows program is listed, what does work there; null elsewhere */
const emulatorStep = (read: PcRead | undefined): string | null =>
    read?.pcOs === 'windows' && read.windowsGames !== true
        ? 'Start a PlayStation game in RetroArch or DuckStation. The first time, Mabel asks to read it.'
        : null;

/** What goes before a game's own command in a terminal (SHELL-84), for one that isn't in Steam. */
export const OUTSIDE_STEAM_LINE = '~/.local/bin/mabel run --';

type System = 'windows' | 'linux';

/** A link that opens the browser, in a new tab on a tap, saying nothing of the player or their game
 * (`rel` keeps this page from the other): underlined text, or drawn as a button. */
export function BrowserLink(props: { href: string; button?: boolean; children: string }) {
    const { children: words, button = false } = props;
    /* the arrow stays with the last letters of a text, so it never stands on a line of its own on a
     * phone; a button lays its parts out apart, so its words stay whole */
    const cut = button ? 0 : Math.max(words.length - 4, 0);
    return (
        <a
            className={button ? 'tool-btn no-game-action' : 'no-game-link'}
            href={props.href}
            target="_blank"
            rel="noopener noreferrer"
        >
            {words.slice(0, cut)}
            <span className="no-game-run">
                {words.slice(cut)}
                <IconExternal />
            </span>
        </a>
    );
}

/** A line to paste, with a Copy button: the clipboard is written on the tap alone, and nothing is
 * sent. `copied` is what is written, where it isn't only the line. */
function LaunchLine({ line, copied = line }: { line: string; copied?: string }) {
    return (
        <div className="no-game-launch" data-launch-line="">
            <code className="no-game-launch-line">{line}</code>
            <CopyButton text={copied} className="no-game-copy" />
        </div>
    );
}

function LinuxSteps() {
    /* the game that runs, started without Mabel in an emulator with a launcher of its own */
    const { hint } = useSetupAsk();
    return (
        <>
            {hint !== null && (
                <>
                    <h4 className="no-game-step-title">In an emulator</h4>
                    <p>
                        {hint.charAt(0).toUpperCase() + hint.slice(1)}. Start the game itself, not
                        the emulator&apos;s menu.
                    </p>
                </>
            )}
            <h4 className="no-game-step-title">From Steam</h4>
            <p>Paste this into the game&apos;s launch options.</p>
            <LaunchLine line={STEAM_LAUNCH_LINE} />
            <h4 className="no-game-step-title">Outside Steam</h4>
            <p>
                Paste this into a terminal, then type the game&apos;s own command after it and press
                Enter.
            </p>
            {/* the space the game's command follows */}
            <LaunchLine line={OUTSIDE_STEAM_LINE} copied={`${OUTSIDE_STEAM_LINE} `} />
            {hint === null && (
                <p className="no-game-note">
                    Using an emulator? Start the game itself, not the emulator&apos;s menu.
                </p>
            )}
        </>
    );
}

function WindowsSteps(props: { pc: PcRead | undefined }) {
    const emulator = emulatorStep(props.pc);
    if (emulator !== null) return <p>{emulator}</p>;
    return (
        <>
            <h4 className="no-game-step-title">Nothing to set up</h4>
            <p>
                Start the game as you always do, from Steam or anywhere else. The first time, Mabel
                asks to read it: press Allow.
            </p>
        </>
    );
}

/** The two buttons stay put with the same words; the one whose steps are shown is greyed and says
 * so (`aria-pressed`), still focusable and readable. It starts on the PC's own system (SHELL-59). */
export function SetupAnswer(props: { pc: PcRead | undefined }) {
    const [chosen, setChosen] = useState<System | null>(null);
    const shown: System = chosen ?? (props.pc?.pcOs === 'windows' ? 'windows' : 'linux');
    const choice = (system: System, label: string) => (
        <button
            type="button"
            className="tool-btn no-game-switch"
            aria-pressed={shown === system}
            onClick={() => setChosen(system)}
        >
            {label}
        </button>
    );
    return (
        <>
            <div className="no-game-switches">
                {choice('windows', 'Show Windows Steps')}
                {choice('linux', 'Show Linux Steps')}
            </div>
            {shown === 'windows' ? <WindowsSteps pc={props.pc} /> : <LinuxSteps />}
        </>
    );
}

/** Where to ask, and the way to report (SHELL-78). */
export function StuckAnswer() {
    const [reporting, setReporting] = useState(false);
    return (
        <>
            <p>Tell us which game it is and how you start it.</p>
            <div className="no-game-actions">
                <BrowserLink href={DISCORD_URL} button>
                    Ask on Discord
                </BrowserLink>
                <button
                    type="button"
                    className="tool-btn no-game-action"
                    onClick={() => setReporting(true)}
                >
                    Report a problem
                </button>
            </div>
            {reporting && <ProblemSheetFromPage onClose={() => setReporting(false)} />}
        </>
    );
}
