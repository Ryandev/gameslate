import { useId, useState, type ReactNode } from 'react';
import { DISCORD_URL, GAMES_LIST_URL } from '../settings/appConfig.js';
import { IconChat, IconChevronDown, IconExternal, IconGamepad, IconWrench } from '../icons.js';
import { CopyButton } from '../panels/CopyButton.js';
import { ProblemSheetFromPage } from '../panels/ProblemSheetFromPage.js';
import type { PcRead } from '../hooks/usePcOs.js';

/** Steam's launch options for a game Mabel reads (SHELL-71): the daemon's `STEAM_LAUNCH_OPTION`
 * and docs/install-linux-manual.md say the same, and tests/steam-launch-option.test.ts holds them. */
export const STEAM_LAUNCH_LINE = '~/.local/bin/mabel run -- %command%';

/* FIRSTRUN-31: where no Windows program is listed, what does work there; null elsewhere */
const emulatorStep = (read: PcRead | undefined): string | null =>
    read?.pcOs === 'windows' && read.windowsGames !== true
        ? 'Start a PlayStation game in RetroArch or DuckStation. The first time, Mabel asks to read it.'
        : null;

type QuestionId = 'supported' | 'setup' | 'stuck';
type System = 'windows' | 'linux';

/** A link that opens the browser: the only underlined text on the page, and it opens a new tab
 * on a tap, saying nothing of the player or their game (`rel` keeps this page from the other). */
function BrowserLink(props: { href: string; className?: string; children: string }) {
    /* the arrow stays with the last letters, so it never stands on a line of its own on a phone */
    const cut = Math.max(props.children.length - 4, 0);
    return (
        <a
            className={props.className ?? 'no-game-link'}
            href={props.href}
            target="_blank"
            rel="noopener noreferrer"
        >
            {props.children.slice(0, cut)}
            <span className="no-game-run">
                {props.children.slice(cut)}
                <IconExternal />
            </span>
        </a>
    );
}

/** One question that opens in place under itself (SHELL-57): a button with its state said to a
 * screen reader, the answer drawn only while it is open. */
function Question(props: {
    title: string;
    icon: ReactNode;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const bodyId = useId();
    return (
        <section className={`no-game-q${props.open ? ' is-open' : ''}`}>
            <h3 className="no-game-q-head">
                <button
                    type="button"
                    className="no-game-q-button"
                    aria-expanded={props.open}
                    aria-controls={props.open ? bodyId : undefined}
                    onClick={props.onToggle}
                >
                    <span className="no-game-q-icon">{props.icon}</span>
                    <span className="no-game-q-title">{props.title}</span>
                    <span className="no-game-q-chevron">
                        <IconChevronDown />
                    </span>
                </button>
            </h3>
            {props.open && (
                <div id={bodyId} className="no-game-q-body">
                    {props.children}
                </div>
            )}
        </section>
    );
}

function SupportedAnswer() {
    return (
        <>
            <p>
                New games are always being added. For the full list, please check the online games
                list:
            </p>
            <p>
                <BrowserLink href={GAMES_LIST_URL}>
                    {GAMES_LIST_URL.replace(/^https:\/\//, '')}
                </BrowserLink>
            </p>
        </>
    );
}

/** The line to paste into Steam, with a Copy button: the clipboard is written on the tap alone,
 * and nothing is sent. */
function LaunchLine() {
    return (
        <div className="no-game-launch" data-launch-line="">
            <code className="no-game-launch-line">{STEAM_LAUNCH_LINE}</code>
            <CopyButton text={STEAM_LAUNCH_LINE} className="no-game-copy" />
        </div>
    );
}

function LinuxSteps() {
    return (
        <>
            <h4 className="no-game-step-title">From Steam</h4>
            <p>Paste this into the game&apos;s launch options.</p>
            <LaunchLine />
            <p className="no-game-note">
                Using an emulator? Start the game itself, not the emulator&apos;s menu.
            </p>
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
function SetupAnswer(props: { pc: PcRead | undefined }) {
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

function StuckAnswer() {
    const [reporting, setReporting] = useState(false);
    return (
        <>
            <p>Tell us which game it is and how you start it.</p>
            <div className="no-game-actions">
                <BrowserLink href={DISCORD_URL} className="tool-btn no-game-action">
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

/** The three questions of the no-game page (SHELL-57): all closed at first, one open at a time. */
export function NoGameQuestions(props: { pc: PcRead | undefined }) {
    const [open, setOpen] = useState<QuestionId | null>(null);
    const ask = (id: QuestionId) => ({
        open: open === id,
        onToggle: () => setOpen(open === id ? null : id),
    });
    return (
        <div className="no-game-questions">
            <Question title="Is my game supported?" icon={<IconGamepad />} {...ask('supported')}>
                <SupportedAnswer />
            </Question>
            <Question
                title="How do I set up Mabel with my game?"
                icon={<IconWrench />}
                {...ask('setup')}
            >
                <SetupAnswer pc={props.pc} />
            </Question>
            <Question title="Still stuck?" icon={<IconChat size={16} />} {...ask('stuck')}>
                <StuckAnswer />
            </Question>
        </div>
    );
}
