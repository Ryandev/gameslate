import { useEffect, useRef, useState } from 'react';
import type { PairingView } from '@gameslate/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { IconCopy } from '../icons.js';
import { usePcOs, startsByItself, type PcRead } from '../hooks/usePcOs.js';
import { ConnectCard, useCardAsk } from '../panels/ConnectCard.js';

/* FIRSTRUN-31: where no Windows program is listed, what does work there; null elsewhere */
const emulatorStep = (read: PcRead | undefined): string | null =>
    read?.pcOs === 'windows' && read.windowsGames !== true
        ? 'Start a PlayStation game in RetroArch or DuckStation. The first time, GameSlate asks to read it.'
        : null;

/** A game is running that the PC does not read, so the steps to start one are not for it
 * (FIRSTRUN-27): the PC says so by the line under the bar, which is how it tells Never, a blocked
 * game and an unsupported one alike (`unsupportedGame`), or by a plugin's failed read
 * (`readingStopped`). A streaming game has a page and needs neither. */
export const gameRunsUnread = (live: AppModel['live']): boolean =>
    live.unsupportedGame !== null || live.readingStopped !== null;

/** Steam's launch options for a game GameSlate reads (SHELL-71): the daemon's `STEAM_LAUNCH_OPTION`
 * and docs/install-linux-manual.md say the same, and tests/steam-launch-option.test.ts holds them. */
export const STEAM_LAUNCH_LINE = '~/.local/bin/gameslate run -- %command%';

/** The line to paste into Steam, with a Copy button: the clipboard is written on the tap alone, and
 * nothing is sent. */
function LaunchLine() {
    const [copied, setCopied] = useState(false);
    const timer = useRef<number | undefined>(undefined);
    /* the "Copied" timer ends with the page */
    useEffect(() => () => window.clearTimeout(timer.current), []);
    return (
        <p className="no-game-steps-launch" data-launch-line="">
            In Steam, set the game&apos;s launch options to{' '}
            <code className="no-game-steps-launch-line">{STEAM_LAUNCH_LINE}</code>{' '}
            <button
                type="button"
                className="tool-btn no-game-steps-copy"
                onClick={() => {
                    /* an insecure origin (a phone at http://<ip>) has no clipboard at all */
                    const write = navigator.clipboard?.writeText(STEAM_LAUNCH_LINE);
                    /* Recovered: a refused write leaves the button as it was; the line is on the page to select */
                    write?.then(
                        () => {
                            setCopied(true);
                            timer.current = window.setTimeout(() => setCopied(false), 1800);
                        },
                        () => undefined,
                    );
                }}
            >
                <IconCopy />
                <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
        </p>
    );
}

/**
 * The page's body while no game is live (SHELL-57): the next steps, under the banner's message
 * (SHELL-25), so the Map is never an empty page under one line. The last game's title is the
 * pack's own text and is drawn as text.
 */
export function NoGameSteps(props: {
    lastPlayed: string | null;
    /** who this page is to the PC: the Connect card is its own (FIRSTRUN-01); none until it says */
    pairing?: PairingView | undefined;
    /** the screens that are not on the PC (`null` until the PC says) */
    away?: number | null;
    recheck?: () => void;
    /** the link to the PC is live: when it goes live the PC is asked what it is (SHELL-58) */
    live?: boolean;
    /** a game is running and waits for an answer: its own line says so, not these steps (SHELL-60) */
    asked?: boolean;
    /** the game allowed and read, whose first data is on its way: the banner says so (FIRSTRUN-22) */
    reading?: boolean;
    /** a game is running that is not being read (the player said Never, or it is blocked): the
     * banner says so, and the steps to start a game are not for it (FIRSTRUN-27) */
    running?: boolean;
}) {
    const { lastPlayed, live = true, asked = false } = props;
    /* the tray's ask (FIRSTRUN-04): the whole card, and why a turn-on was refused */
    const ask = useCardAsk();
    const pc = usePcOs(live);
    const found = startsByItself(pc);
    const emulator = emulatorStep(pc);
    const such = lastPlayed ? `, such as ${lastPlayed}` : '';
    if (asked || props.reading === true || props.running === true)
        return <main className="fm-main no-game-steps" />;
    return (
        <main className="fm-main no-game-steps">
            <h2 className="no-game-steps-title">Nothing to show yet</h2>
            <ol className="no-game-steps-list">
                <li>
                    {emulator ??
                        (found
                            ? `On your PC, start a game GameSlate supports${such}. The first time, it asks to read it.`
                            : `On your PC, start a game through GameSlate${such}.`)}
                </li>
                <li>Keep this page open: it switches to the game by itself.</li>
                <li>The Map then shows where you are, with the other pages beside it.</li>
            </ol>
            {/* SHELL-71: only where the PC says it is not Windows */}
            {pc?.pcOs === 'other' && <LaunchLine />}
            {/* FIRSTRUN-01: where a first-time player sees it, before any game */}
            <ConnectCard
                pairing={props.pairing}
                away={props.away ?? null}
                full={ask.asked}
                told={ask.problem}
                {...(props.recheck ? { recheck: props.recheck } : {})}
            />
        </main>
    );
}
